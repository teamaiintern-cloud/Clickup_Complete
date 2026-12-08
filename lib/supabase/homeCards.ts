import { createClient } from "@/lib/supabase/client";
import { requireCurrentUserId } from "@/lib/supabase/auth";
import { dueDayKey } from "@/lib/views/viewState";

export type HomeTask = {
  id: string;
  taskName: string;
  status: string;
  dueDate: string | null;
  listId: string;
  creatorId: string;
};

export type MyWorkBuckets = {
  todo: HomeTask[];
  today: HomeTask[];
  overdue: HomeTask[];
  upcoming: HomeTask[];
  unscheduled: HomeTask[];
};

const EMPTY: MyWorkBuckets = {
  todo: [],
  today: [],
  overdue: [],
  upcoming: [],
  unscheduled: [],
};

type AnyRow = Record<string, unknown>;

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

function mapTask(row: AnyRow): HomeTask {
  return {
    id: String(row.id),
    taskName: String(row.task_name),
    status: String(row.status),
    dueDate: row.due_date ? String(row.due_date) : null,
    listId: String(row.list_id),
    creatorId: row.creator_id ? String(row.creator_id) : "",
  };
}

const TASK_SELECT =
  "id, task_name, status, due_date, list_id, creator_id, lists!tasks_list_id_fkey!inner(space_id, spaces!inner(workspace_id))";

async function fetchAssignedTaskIds(userId: string): Promise<string[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_assignees")
    .select("task_id")
    .eq("user_id", userId);
  assertOk(error, "Could not load assignments.");
  return Array.from(new Set((data ?? []).map((row) => String(row.task_id))));
}

async function fetchTasksByIds(workspaceId: string, ids: string[]): Promise<HomeTask[]> {
  if (ids.length === 0) return [];
  const supabase = createClient();
  const results: HomeTask[] = [];
  // Chunk to stay safely below PostgREST URL limits.
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await supabase
      .from("tasks")
      .select(TASK_SELECT)
      .eq("lists.spaces.workspace_id", workspaceId)
      .in("id", chunk)
      .is("archived_at", null)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });
    assertOk(error, "Could not load assigned tasks.");
    results.push(...(data ?? []).map((row) => mapTask(row as AnyRow)));
  }
  return results;
}

export async function listMyWork(workspaceId: string): Promise<MyWorkBuckets> {
  if (!workspaceId) return EMPTY;
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const [assignedIds, createdResult] = await Promise.all([
    fetchAssignedTaskIds(userId),
    supabase
      .from("tasks")
      .select(TASK_SELECT)
      .eq("lists.spaces.workspace_id", workspaceId)
      .eq("creator_id", userId)
      .is("archived_at", null)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(200),
  ]);
  assertOk(createdResult.error, "Could not load home tasks.");

  const assignedTasks = await fetchTasksByIds(workspaceId, assignedIds);
  const byId = new Map<string, HomeTask>();
  for (const t of assignedTasks) byId.set(t.id, t);
  for (const row of createdResult.data ?? []) {
    const mapped = mapTask(row as AnyRow);
    byId.set(mapped.id, mapped);
  }

  const today = new Date().toISOString().slice(0, 10);
  const buckets: MyWorkBuckets = {
    todo: [],
    today: [],
    overdue: [],
    upcoming: [],
    unscheduled: [],
  };
  for (const task of byId.values()) {
    if (task.status === "completed") continue;
    buckets.todo.push(task);
    const day = task.dueDate ? dueDayKey(new Date(task.dueDate)) : null;
    if (!day) buckets.unscheduled.push(task);
    else if (day === today) buckets.today.push(task);
    else if (day < today) buckets.overdue.push(task);
    else buckets.upcoming.push(task);
  }
  return buckets;
}

export async function listAssignedToMe(workspaceId: string): Promise<HomeTask[]> {
  if (!workspaceId) return [];
  const userId = await requireCurrentUserId();
  const assignedIds = await fetchAssignedTaskIds(userId);
  return fetchTasksByIds(workspaceId, assignedIds);
}
