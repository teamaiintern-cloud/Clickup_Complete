"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckSquare,
  Flame,
  GripVertical,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import {
  ContainerTasksViews,
  type ContainerTaskItem,
  type ContainerViewMode,
} from "../../_components/Views/ContainerTasksViews";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import {
  ensurePersonalList,
  listPersonalPriorities,
  removePersonalPriority,
  savePersonalPriorityOrder,
} from "@/lib/supabase/productivity";

type MyTasksTab = "assigned" | "today" | "priorities" | "personal-list";

export default function MyTasksPage() {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { userId } = useCurrentAuthUser();

  const [tab, setTab] = useState<MyTasksTab>("assigned");
  const [viewMode, setViewMode] = useState<ContainerViewMode>("list");
  const [selectedPriorityTaskId, setSelectedPriorityTaskId] = useState("");
  const [error, setError] = useState("");

  // 1. Assigned to Me + Workspace tasks
  const assignedQuery = useQuery({
    queryKey: ["myTasksAssigned", workspaceId, userId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: assignments, error: aErr } = await supabase
        .from("task_assignees")
        .select("task_id")
        .eq("user_id", userId);
      if (aErr) throw new Error(aErr.message);
      const assignedIds = (assignments ?? []).map((r) => String(r.task_id));
      if (assignedIds.length === 0) return [] as ContainerTaskItem[];

      const { data: rows, error: tErr } = await supabase
        .from("tasks")
        .select(
          "id, custom_id, list_id, task_name, status, priority, due_date, task_type, lists!tasks_list_id_fkey!inner(name, is_personal, spaces!inner(name, workspace_id))"
        )
        .in("id", assignedIds)
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("due_date", { ascending: true, nullsFirst: false });
      if (tErr) throw new Error(tErr.message);

      return (rows ?? []).map((row) => {
        const listObj = Array.isArray(row.lists) ? row.lists[0] : row.lists;
        const spaceObj = listObj && "spaces" in listObj
          ? (Array.isArray(listObj.spaces) ? listObj.spaces[0] : listObj.spaces)
          : null;
        return {
          id: String(row.id),
          customId: row.custom_id ? String(row.custom_id) : null,
          listId: String(row.list_id),
          listName: listObj?.name ? String(listObj.name) : "List",
          spaceName: spaceObj?.name ? String(spaceObj.name) : undefined,
          taskName: String(row.task_name),
          status: String(row.status),
          priority: String(row.priority ?? ""),
          dueDate: row.due_date ? String(row.due_date) : null,
          taskType: row.task_type ? String(row.task_type) : "task",
        } satisfies ContainerTaskItem;
      });
    },
    enabled: Boolean(workspaceId && userId),
  });

  // 2. Personal Priorities
  const prioritiesQuery = useQuery({
    queryKey: ["personalPriorities", workspaceId],
    queryFn: () => listPersonalPriorities(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const readableTasksQuery = useQuery({
    queryKey: ["myTasksReadablePool", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase
        .from("tasks")
        .select("id, task_name, lists!tasks_list_id_fkey!inner(spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(80);
      if (err) throw new Error(err.message);
      return (data ?? []).map((t) => ({ id: String(t.id), taskName: String(t.task_name) }));
    },
    enabled: Boolean(workspaceId),
  });

  // 3. Strictly private Personal List (owner-only RLS via ensure_personal_list RPC)
  const personalListQuery = useQuery({
    queryKey: ["personalList", workspaceId],
    queryFn: () => ensurePersonalList(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const personalTasksQuery = useQuery({
    queryKey: ["personalListTasks", personalListQuery.data],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase
        .from("tasks")
        .select("id, custom_id, list_id, task_name, status, priority, due_date, task_type")
        .eq("list_id", personalListQuery.data)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("created_at", { ascending: false });
      if (err) throw new Error(err.message);
      return (data ?? []).map(
        (t): ContainerTaskItem => ({
          id: String(t.id),
          customId: t.custom_id ? String(t.custom_id) : null,
          listId: String(t.list_id),
          listName: "Personal List",
          taskName: String(t.task_name),
          status: String(t.status),
          priority: String(t.priority ?? ""),
          dueDate: t.due_date ? String(t.due_date) : null,
          taskType: t.task_type ? String(t.task_type) : "task",
        })
      );
    },
    enabled: Boolean(personalListQuery.data),
  });

  const assignedTasks = assignedQuery.data ?? [];
  const personalTasks = personalTasksQuery.data ?? [];
  const priorities = prioritiesQuery.data ?? [];

  // Combine assigned + personal tasks for Today & Overdue
  const { overdueTasks, todayTasks, todayAndOverdueCombined } = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const byId = new Map<string, ContainerTaskItem>();
    for (const t of [...assignedTasks, ...personalTasks]) {
      byId.set(t.id, t);
    }
    const all = Array.from(byId.values()).filter((t) => {
      const s = t.status.toLowerCase();
      return s !== "completed" && s !== "done" && s !== "closed" && Boolean(t.dueDate);
    });
    const overdue = all.filter((t) => (t.dueDate ?? "").slice(0, 10) < todayKey);
    const today = all.filter((t) => (t.dueDate ?? "").slice(0, 10) === todayKey);
    return {
      overdueTasks: overdue,
      todayTasks: today,
      todayAndOverdueCombined: [...overdue, ...today],
    };
  }, [assignedTasks, personalTasks]);

  const priorityIdSet = useMemo(() => new Set(priorities.map((p) => p.taskId)), [priorities]);
  const availablePriorityChoices = useMemo(
    () => (readableTasksQuery.data ?? []).filter((t) => !priorityIdSet.has(t.id)),
    [readableTasksQuery.data, priorityIdSet]
  );

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["myTasksAssigned", workspaceId, userId] }),
      queryClient.invalidateQueries({ queryKey: ["personalListTasks", personalListQuery.data] }),
      queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] }),
    ]);
  };

  const handleAddPriority = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = selectedPriorityTaskId || availablePriorityChoices[0]?.id;
    if (!targetId) return;
    setError("");
    try {
      const next = Array.from(new Set([...priorities.map((p) => p.taskId), targetId]));
      await savePersonalPriorityOrder(workspaceId, next);
      setSelectedPriorityTaskId("");
      await queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add priority.");
    }
  };

  const handleRemovePriority = async (taskId: string) => {
    setError("");
    try {
      await removePersonalPriority(workspaceId, taskId);
      await queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove priority.");
    }
  };

  const tabs = [
    { id: "assigned" as const, label: "Assigned to Me", icon: CheckSquare, count: assignedTasks.length },
    { id: "today" as const, label: "Today & Overdue", icon: CalendarClock, count: todayAndOverdueCombined.length },
    { id: "priorities" as const, label: "Personal Priorities", icon: Flame, count: priorities.length },
    { id: "personal-list" as const, label: "Personal List", icon: Lock, count: personalTasks.length },
  ];

  return (
    <div className="flex flex-1 flex-col min-w-0 bg-cu-page text-cu-text">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "My Tasks" },
          ]}
        />
        <span className="shrink-0 rounded-md bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
          4-Way Hub
        </span>
      </WidgetHeader>

      {/* Unified 40px My Tasks Split Bar */}
      <div
        data-testid="unified-view-bar"
        className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-4 overflow-x-auto"
      >
        <div className="flex items-center gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`my-tasks-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                  active ? "text-cu-accent-text" : "text-cu-text-secondary hover:text-cu-text"
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{item.label}</span>
                <span className="rounded-full bg-cu-surface px-1.5 py-0.5 text-[10px] font-semibold text-cu-text-muted">
                  {item.count}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-1 right-1 h-0.5 rounded-full bg-cu-accent" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
        {error && (
          <p className="text-xs text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        {tab === "assigned" && (
          <section className="space-y-3" data-testid="my-tasks-assigned-panel">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-base font-semibold text-cu-text">Assigned to Me</h1>
                <p className="text-xs text-cu-text-muted">
                  All active tasks assigned to you across this workspace.
                </p>
              </div>
            </div>
            <ContainerTasksViews
              tasks={assignedTasks}
              view={viewMode}
              onChangeView={setViewMode}
              onTasksChanged={() => void refreshAll()}
              emptyLabel="No tasks are assigned to you right now."
            />
          </section>
        )}

        {tab === "today" && (
          <section className="space-y-4" data-testid="my-tasks-today-panel">
            <div>
              <h1 className="text-base font-semibold text-cu-text">Today & Overdue</h1>
              <p className="text-xs text-cu-text-muted">
                {overdueTasks.length} overdue · {todayTasks.length} due today
              </p>
            </div>
            <ContainerTasksViews
              tasks={todayAndOverdueCombined}
              view={viewMode}
              onChangeView={setViewMode}
              onTasksChanged={() => void refreshAll()}
              emptyLabel="You are all caught up — no overdue or due-today tasks."
            />
          </section>
        )}

        {tab === "priorities" && (
          <section className="space-y-4" data-testid="my-tasks-priorities-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-base font-semibold text-cu-text">Personal Priorities</h1>
                <p className="text-xs text-cu-text-muted">
                  Drag to order your top focus items. Only visible to you.
                </p>
              </div>
              <form onSubmit={handleAddPriority} className="flex items-center gap-1.5">
                <select
                  data-testid="my-tasks-priority-select"
                  aria-label="Choose task to prioritize"
                  value={selectedPriorityTaskId || availablePriorityChoices[0]?.id || ""}
                  onChange={(e) => setSelectedPriorityTaskId(e.target.value)}
                  className="h-8 max-w-[220px] rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                >
                  {availablePriorityChoices.length === 0 ? (
                    <option value="">All workspace tasks added</option>
                  ) : (
                    availablePriorityChoices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.taskName}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="submit"
                  data-testid="my-tasks-priority-add"
                  disabled={availablePriorityChoices.length === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Priority</span>
                </button>
              </form>
            </div>

            {priorities.length === 0 ? (
              <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-4 py-8 text-center text-xs text-cu-text-muted">
                Pin tasks here to build your personal priority lineup.
              </div>
            ) : (
              <div className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-page">
                {priorities.map((item, idx) => (
                  <div
                    key={item.taskId}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", String(idx))}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = Number(e.dataTransfer.getData("text/plain"));
                      if (Number.isNaN(from) || from === idx) return;
                      const ids = priorities.map((p) => p.taskId);
                      const [moved] = ids.splice(from, 1);
                      ids.splice(idx, 0, moved);
                      void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                      );
                    }}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs hover:bg-cu-hover/60"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-cu-text-muted" />
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-[10px] font-bold text-cu-accent-text">
                        {idx + 1}
                      </span>
                      <Link
                        href={`/t/${item.taskId}`}
                        className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                      >
                        {item.taskName}
                      </Link>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${item.taskName} from priorities`}
                      onClick={() => void handleRemovePriority(item.taskId)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-muted hover:bg-cu-surface hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === "personal-list" && (
          <section className="space-y-3" data-testid="my-tasks-personal-list-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cu-border bg-cu-surface p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Lock className="h-4 w-4" />
                </span>
                <div>
                  <h1 className="text-sm font-semibold text-cu-text">Private Personal List</h1>
                  <p className="text-[11px] text-cu-text-muted">
                    Strictly isolated by row-level security — only you can view or edit these tasks.
                  </p>
                </div>
              </div>
              {personalListQuery.isError && (
                <span className="text-xs text-red-500">
                  {personalListQuery.error instanceof Error
                    ? personalListQuery.error.message
                    : "Could not initialize Personal List."}
                </span>
              )}
            </div>

            <ContainerTasksViews
              tasks={personalTasks}
              view={viewMode}
              onChangeView={setViewMode}
              defaultListId={personalListQuery.data}
              onTasksChanged={() => void refreshAll()}
              emptyLabel="Your private Personal List is empty. Add a task above."
            />
          </section>
        )}
      </div>
    </div>
  );
}
