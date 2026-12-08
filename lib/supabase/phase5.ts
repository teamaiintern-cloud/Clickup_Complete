import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanText(value: string | null | undefined, maxLen = 200): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

function cleanUuid(value: string | null | undefined): string | null {
  const s = String(value ?? "").trim();
  return UUID_RE.test(s) ? s : null;
}

export async function listWorkspaceSpaces(workspaceId: string): Promise<Array<{ id: string; name: string }>> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("spaces")
    .select("id, name")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => ({ id: String(s.id), name: String(s.name ?? "Space") }));
}

export async function toggleAutomationV2(automationId: string, enabled: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("automations").update({ enabled }).eq("id", automationId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Teams Hub
// ---------------------------------------------------------------
export type TeamRecord = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  color: string;
  aiStandup: string;
  aiStandupAt: string | null;
  createdBy: string;
  createdAt: string;
  memberIds: string[];
};

export async function listTeamsWithMembers(workspaceId: string): Promise<TeamRecord[]> {
  const supabase = createClient();
  const { data: teams, error } = await supabase
    .from("teams")
    .select("id, workspace_id, name, description, color, ai_standup, ai_standup_at, created_by, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const ids = (teams ?? []).map((t) => String(t.id));
  const membersByTeam = new Map<string, string[]>();
  if (ids.length > 0) {
    const { data: rows } = await supabase
      .from("team_members")
      .select("team_id, user_id")
      .in("team_id", ids);
    for (const r of rows ?? []) {
      const tid = String(r.team_id);
      const list = membersByTeam.get(tid) ?? [];
      list.push(String(r.user_id));
      membersByTeam.set(tid, list);
    }
  }

  return (teams ?? []).map((t) => ({
    id: String(t.id),
    workspaceId: String(t.workspace_id),
    name: String(t.name ?? ""),
    description: String(t.description ?? ""),
    color: String(t.color ?? "#5F55EE"),
    aiStandup: String(t.ai_standup ?? ""),
    aiStandupAt: t.ai_standup_at ? String(t.ai_standup_at) : null,
    createdBy: String(t.created_by ?? ""),
    createdAt: String(t.created_at ?? ""),
    memberIds: membersByTeam.get(String(t.id)) ?? [],
  }));
}

export async function createTeamWithDetails(
  workspaceId: string,
  name: string,
  description = "",
  color = "#5F55EE"
): Promise<string> {
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const cleaned = cleanText(name, 120);
  if (!cleaned) throw new Error("Team name is required.");
  const { data, error } = await supabase
    .from("teams")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      name: cleaned,
      description: cleanText(description, 500),
      color: cleanText(color, 20) || "#5F55EE",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create team.");
  await supabase.from("team_members").insert({ team_id: data.id, user_id: userId }).select();
  return String(data.id);
}

export async function updateTeam(
  teamId: string,
  patch: Partial<{ name: string; description: string; color: string; aiStandup: string; aiStandupAt: string | null }>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = cleanText(patch.name, 120);
  if (patch.description !== undefined) body.description = cleanText(patch.description, 500);
  if (patch.color !== undefined) body.color = cleanText(patch.color, 20);
  if (patch.aiStandup !== undefined) body.ai_standup = patch.aiStandup.slice(0, 4000);
  if (patch.aiStandupAt !== undefined) body.ai_standup_at = patch.aiStandupAt;
  const { error } = await supabase.from("teams").update(body).eq("id", teamId);
  if (error) throw new Error(error.message);
}

export async function deleteTeam(teamId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("teams").delete().eq("id", teamId);
  if (error) throw new Error(error.message);
}

export async function addTeamMember(teamId: string, userId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("team_members")
    .upsert({ team_id: teamId, user_id: userId }, { onConflict: "team_id,user_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("team_members").delete().eq("team_id", teamId).eq("user_id", userId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Weekly Timesheets Approval Workflow
// ---------------------------------------------------------------
export type WeeklyTimesheet = {
  id: string;
  workspaceId: string;
  userId: string;
  weekStart: string; // YYYY-MM-DD
  status: "draft" | "submitted" | "approved" | "rejected";
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  hourlyRate: number;
  budgetMinutes: number;
};

export async function listWeeklyTimesheets(workspaceId: string, weekStart?: string): Promise<WeeklyTimesheet[]> {
  const supabase = createClient();
  let q = supabase
    .from("timesheets")
    .select("id, workspace_id, user_id, week_start, status, submitted_at, reviewed_by, reviewed_at, review_note, hourly_rate, budget_minutes")
    .eq("workspace_id", workspaceId)
    .order("week_start", { ascending: false });
  if (weekStart) q = q.eq("week_start", weekStart);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    userId: String(r.user_id),
    weekStart: String(r.week_start),
    status: r.status as WeeklyTimesheet["status"],
    submittedAt: r.submitted_at ? String(r.submitted_at) : null,
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    reviewNote: String(r.review_note ?? ""),
    hourlyRate: Number(r.hourly_rate ?? 0),
    budgetMinutes: Number(r.budget_minutes ?? 2400),
  }));
}

export async function upsertMyWeeklyTimesheet(
  workspaceId: string,
  weekStart: string,
  patch: Partial<{ status: "draft" | "submitted"; hourlyRate: number; budgetMinutes: number }>
): Promise<WeeklyTimesheet> {
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const { data: existing } = await supabase
    .from("timesheets")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("week_start", weekStart)
    .maybeSingle();

  if (existing?.id) {
    const body: Record<string, unknown> = {};
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.hourlyRate !== undefined) body.hourly_rate = patch.hourlyRate;
    if (patch.budgetMinutes !== undefined) body.budget_minutes = patch.budgetMinutes;
    const { data, error } = await supabase
      .from("timesheets")
      .update(body)
      .eq("id", existing.id)
      .select("id, workspace_id, user_id, week_start, status, submitted_at, reviewed_by, reviewed_at, review_note, hourly_rate, budget_minutes")
      .single();
    if (error || !data) throw new Error(error?.message || "Could not update weekly timesheet.");
    return {
      id: String(data.id),
      workspaceId: String(data.workspace_id),
      userId: String(data.user_id),
      weekStart: String(data.week_start),
      status: data.status as WeeklyTimesheet["status"],
      submittedAt: data.submitted_at ? String(data.submitted_at) : null,
      reviewedBy: data.reviewed_by ? String(data.reviewed_by) : null,
      reviewedAt: data.reviewed_at ? String(data.reviewed_at) : null,
      reviewNote: String(data.review_note ?? ""),
      hourlyRate: Number(data.hourly_rate ?? 0),
      budgetMinutes: Number(data.budget_minutes ?? 2400),
    };
  }

  const { data, error } = await supabase
    .from("timesheets")
    .insert({
      workspace_id: workspaceId,
      user_id: userId,
      week_start: weekStart,
      status: patch.status ?? "draft",
      hourly_rate: patch.hourlyRate ?? 0,
      budget_minutes: patch.budgetMinutes ?? 2400,
    })
    .select("id, workspace_id, user_id, week_start, status, submitted_at, reviewed_by, reviewed_at, review_note, hourly_rate, budget_minutes")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create weekly timesheet.");
  return {
    id: String(data.id),
    workspaceId: String(data.workspace_id),
    userId: String(data.user_id),
    weekStart: String(data.week_start),
    status: data.status as WeeklyTimesheet["status"],
    submittedAt: data.submitted_at ? String(data.submitted_at) : null,
    reviewedBy: data.reviewed_by ? String(data.reviewed_by) : null,
    reviewedAt: data.reviewed_at ? String(data.reviewed_at) : null,
    reviewNote: String(data.review_note ?? ""),
    hourlyRate: Number(data.hourly_rate ?? 0),
    budgetMinutes: Number(data.budget_minutes ?? 2400),
  };
}

export async function reviewWeeklyTimesheet(
  timesheetId: string,
  status: "approved" | "rejected" | "draft",
  reviewNote = ""
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("timesheets")
    .update({ status, review_note: cleanText(reviewNote, 500) })
    .eq("id", timesheetId);
  if (error) throw new Error(error.message);
}

export async function updateTimeEntryNotes(entryId: string, notes: string, billable: boolean, hourlyRate = 0): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("time_entries")
    .update({ notes: cleanText(notes, 2000), billable, hourly_rate: Math.max(0, hourlyRate) })
    .eq("id", entryId);
  if (error) throw new Error(error.message);
}

export async function deleteTimeEntry(entryId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("time_entries").delete().eq("id", entryId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Sprints v2
// ---------------------------------------------------------------
export type SprintV2 = {
  id: string;
  folderId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: "planned" | "active" | "completed";
  velocityPoints: number;
  goal: string;
};

export async function listSprintsV2(folderIds: string[]): Promise<SprintV2[]> {
  if (folderIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprints")
    .select("id, folder_id, name, starts_on, ends_on, status, velocity_points, goal")
    .in("folder_id", folderIds)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => ({
    id: String(s.id),
    folderId: String(s.folder_id),
    name: String(s.name ?? ""),
    startsOn: String(s.starts_on ?? ""),
    endsOn: String(s.ends_on ?? ""),
    status: (s.status as SprintV2["status"]) || "planned",
    velocityPoints: Number(s.velocity_points ?? 0),
    goal: String(s.goal ?? ""),
  }));
}

export async function updateSprint(
  sprintId: string,
  patch: Partial<{ name: string; status: "planned" | "active" | "completed"; goal: string; startsOn: string; endsOn: string }>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = cleanText(patch.name, 160);
  if (patch.status !== undefined) body.status = patch.status;
  if (patch.goal !== undefined) body.goal = cleanText(patch.goal, 400);
  if (patch.startsOn !== undefined) body.starts_on = patch.startsOn || null;
  if (patch.endsOn !== undefined) body.ends_on = patch.endsOn || null;
  const { error } = await supabase.from("sprints").update(body).eq("id", sprintId);
  if (error) throw new Error(error.message);
}

export async function updateSprintTaskPoints(
  sprintId: string,
  taskId: string,
  points: number,
  assigneePoints?: Record<string, number>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = { points: Math.max(0, Math.min(1000, Math.round(points))) };
  if (assigneePoints !== undefined) body.assignee_points = assigneePoints;
  const { error } = await supabase
    .from("sprint_tasks")
    .update(body)
    .eq("sprint_id", sprintId)
    .eq("task_id", taskId);
  if (error) throw new Error(error.message);
}

export async function removeTaskFromSprint(sprintId: string, taskId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("sprint_tasks").delete().eq("sprint_id", sprintId).eq("task_id", taskId);
  if (error) throw new Error(error.message);
}

export async function rolloverSprintRpc(
  fromSprintId: string,
  toSprintId: string | null
): Promise<{ moved_count: number; completed_points: number }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("rollover_sprint_tasks", {
    p_from_sprint_id: fromSprintId,
    p_to_sprint_id: toSprintId,
  });
  if (error) throw new Error(error.message);
  return {
    moved_count: Number((data as Record<string, unknown>)?.moved_count ?? 0),
    completed_points: Number((data as Record<string, unknown>)?.completed_points ?? 0),
  };
}

// ---------------------------------------------------------------
// Goals v2 (Auto-Rollup & Check-ins)
// ---------------------------------------------------------------
export type GoalCheckIn = {
  id: string;
  author: string;
  status: "on_track" | "at_risk" | "off_track";
  note: string;
  createdAt: string;
};

export type GoalV2 = {
  id: string;
  workspaceId: string;
  folderId: string | null;
  ownerId: string | null;
  name: string;
  description: string;
  color: string;
  deadline: string | null;
  checkIns: GoalCheckIn[];
};

export type GoalTargetV2 = {
  id: string;
  goalId: string;
  kind: "number" | "currency" | "boolean" | "task" | "milestone" | "list" | "folder" | "space";
  label: string;
  targetValue: number;
  currentValue: number;
  taskId: string | null;
  sourceListId: string | null;
  sourceFolderId: string | null;
  sourceSpaceId: string | null;
  autoRollup: boolean;
};

export async function listGoalsV2(workspaceId: string): Promise<GoalV2[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goals")
    .select("id, workspace_id, folder_id, owner_id, name, description, color, deadline, check_ins")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((g) => ({
    id: String(g.id),
    workspaceId: String(g.workspace_id),
    folderId: g.folder_id ? String(g.folder_id) : null,
    ownerId: g.owner_id ? String(g.owner_id) : null,
    name: String(g.name ?? ""),
    description: String(g.description ?? ""),
    color: String(g.color ?? "#5F55EE"),
    deadline: g.deadline ? String(g.deadline) : null,
    checkIns: Array.isArray(g.check_ins) ? (g.check_ins as GoalCheckIn[]) : [],
  }));
}

export async function listGoalTargetsV2(goalIds: string[]): Promise<GoalTargetV2[]> {
  if (goalIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goal_targets")
    .select("id, goal_id, kind, label, target_value, current_value, task_id, source_list_id, source_folder_id, source_space_id, auto_rollup")
    .in("goal_id", goalIds)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((t) => ({
    id: String(t.id),
    goalId: String(t.goal_id),
    kind: t.kind as GoalTargetV2["kind"],
    label: String(t.label ?? ""),
    targetValue: Number(t.target_value ?? 1),
    currentValue: Number(t.current_value ?? 0),
    taskId: t.task_id ? String(t.task_id) : null,
    sourceListId: t.source_list_id ? String(t.source_list_id) : null,
    sourceFolderId: t.source_folder_id ? String(t.source_folder_id) : null,
    sourceSpaceId: t.source_space_id ? String(t.source_space_id) : null,
    autoRollup: Boolean(t.auto_rollup),
  }));
}

export async function addGoalTargetV2(input: {
  goalId: string;
  kind: GoalTargetV2["kind"];
  label: string;
  targetValue: number;
  taskId?: string | null;
  sourceListId?: string | null;
  sourceFolderId?: string | null;
  sourceSpaceId?: string | null;
}): Promise<void> {
  const supabase = createClient();
  const autoRollup = Boolean(input.sourceListId || input.sourceFolderId || input.sourceSpaceId);
  const { error } = await supabase.from("goal_targets").insert({
    goal_id: input.goalId,
    kind: input.kind,
    label: cleanText(input.label, 200) || input.kind,
    target_value: Math.max(1, input.targetValue || 1),
    task_id: cleanUuid(input.taskId ?? ""),
    source_list_id: cleanUuid(input.sourceListId ?? ""),
    source_folder_id: cleanUuid(input.sourceFolderId ?? ""),
    source_space_id: cleanUuid(input.sourceSpaceId ?? ""),
    auto_rollup: autoRollup,
  });
  if (error) throw new Error(error.message);
  if (autoRollup) {
    await supabase.rpc("compute_goal_rollup", { p_goal_id: input.goalId });
  }
}

export async function updateGoal(
  goalId: string,
  patch: Partial<{ name: string; description: string; folderId: string | null; deadline: string | null; checkIns: GoalCheckIn[] }>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = cleanText(patch.name, 200);
  if (patch.description !== undefined) body.description = cleanText(patch.description, 1000);
  if (patch.folderId !== undefined) body.folder_id = patch.folderId;
  if (patch.deadline !== undefined) body.deadline = patch.deadline;
  if (patch.checkIns !== undefined) body.check_ins = patch.checkIns;
  const { error } = await supabase.from("goals").update(body).eq("id", goalId);
  if (error) throw new Error(error.message);
}

export async function deleteGoal(goalId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("goals").delete().eq("id", goalId);
  if (error) throw new Error(error.message);
}

export async function deleteGoalTarget(targetId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("goal_targets").delete().eq("id", targetId);
  if (error) throw new Error(error.message);
}

export async function computeGoalRollupRpc(goalId: string): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("compute_goal_rollup", { p_goal_id: goalId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

// ---------------------------------------------------------------
// Dashboards v2 (Aggregate Metrics & Layout Persistence)
// ---------------------------------------------------------------
export type DashboardMetrics = {
  total: number;
  open: number;
  completed: number;
  overdue: number;
  by_status: Array<{ key: string; count: number }>;
  by_priority: Array<{ key: string; count: number }>;
  by_assignee: Array<{ user_id: string; name: string; count: number }>;
  created_series: Array<{ day: string; created: number; completed: number }>;
  time_tracked_minutes: number;
  billable_amount: number;
  time_by_user: Array<{ user_id: string; name: string; minutes: number }>;
  sprint_velocity: Array<{ name: string; committed: number; completed: number }>;
};

export type DashboardWidgetV2 = {
  id: string;
  dashboardId: string;
  kind: string;
  title: string;
  position: number;
  config: Record<string, unknown>;
  layout: { x: number; y: number; w: number; h: number };
};

export async function fetchDashboardMetrics(
  workspaceId: string,
  filterStatus = "",
  filterAssignee: string | null = null
): Promise<DashboardMetrics> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("dashboard_metrics", {
    p_workspace_id: workspaceId,
    p_filter_status: filterStatus || "",
    p_filter_assignee: filterAssignee || null,
  });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Partial<DashboardMetrics>;
  return {
    total: Number(d.total ?? 0),
    open: Number(d.open ?? 0),
    completed: Number(d.completed ?? 0),
    overdue: Number(d.overdue ?? 0),
    by_status: Array.isArray(d.by_status) ? d.by_status : [],
    by_priority: Array.isArray(d.by_priority) ? d.by_priority : [],
    by_assignee: Array.isArray(d.by_assignee) ? d.by_assignee : [],
    created_series: Array.isArray(d.created_series) ? d.created_series : [],
    time_tracked_minutes: Number(d.time_tracked_minutes ?? 0),
    billable_amount: Number(d.billable_amount ?? 0),
    time_by_user: Array.isArray(d.time_by_user) ? d.time_by_user : [],
    sprint_velocity: Array.isArray(d.sprint_velocity) ? d.sprint_velocity : [],
  };
}

export async function listDashboardWidgetsV2(dashboardId: string): Promise<DashboardWidgetV2[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_widgets")
    .select("id, dashboard_id, kind, title, position, config, layout")
    .eq("dashboard_id", dashboardId)
    .order("position", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((w, idx) => {
    const rawLayout = (w.layout && typeof w.layout === "object" ? w.layout : {}) as Record<string, unknown>;
    return {
      id: String(w.id),
      dashboardId: String(w.dashboard_id),
      kind: String(w.kind),
      title: String(w.title ?? w.kind),
      position: Number(w.position ?? idx),
      config: (w.config && typeof w.config === "object" ? w.config : {}) as Record<string, unknown>,
      layout: {
        x: Number.isFinite(Number(rawLayout.x)) ? Number(rawLayout.x) : (idx % 2) * 6,
        y: Number.isFinite(Number(rawLayout.y)) ? Number(rawLayout.y) : Math.floor(idx / 2) * 4,
        w: Number.isFinite(Number(rawLayout.w)) ? Number(rawLayout.w) : 6,
        h: Number.isFinite(Number(rawLayout.h)) ? Number(rawLayout.h) : 4,
      },
    };
  });
}

export async function addDashboardWidgetV2(
  dashboardId: string,
  kind: string,
  title: string,
  layout: { x: number; y: number; w: number; h: number },
  config: Record<string, unknown> = {}
): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_widgets")
    .insert({ dashboard_id: dashboardId, kind, title: cleanText(title, 120) || kind, layout, config })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not add widget.");
  return String(data.id);
}

export async function updateDashboardWidgetV2(
  widgetId: string,
  patch: Partial<{ title: string; layout: { x: number; y: number; w: number; h: number }; config: Record<string, unknown> }>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = cleanText(patch.title, 120);
  if (patch.layout !== undefined) body.layout = patch.layout;
  if (patch.config !== undefined) body.config = patch.config;
  const { error } = await supabase.from("dashboard_widgets").update(body).eq("id", widgetId);
  if (error) throw new Error(error.message);
}

export async function deleteDashboardWidgetV2(widgetId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("dashboard_widgets").delete().eq("id", widgetId);
  if (error) throw new Error(error.message);
}

export async function updateDashboardMeta(
  dashboardId: string,
  patch: Partial<{ title: string; isPrivate: boolean }>
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = cleanText(patch.title, 160);
  if (patch.isPrivate !== undefined) body.is_private = patch.isPrivate;
  const { error } = await supabase.from("dashboards").update(body).eq("id", dashboardId);
  if (error) throw new Error(error.message);
}

export async function deleteDashboard(dashboardId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("dashboards").delete().eq("id", dashboardId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Automations v2
// ---------------------------------------------------------------
export type AutomationConditionRule = {
  field: "status" | "priority" | "list_id" | "task_name";
  operator: "eq" | "neq" | "contains";
  value: string;
};

export type AutomationConditionsV2 = {
  combinator: "AND" | "OR";
  rules: AutomationConditionRule[];
};

export type AutomationActionV2 =
  | { type: "assign"; user_id: string }
  | { type: "set_status"; status: string }
  | { type: "set_priority"; priority: string }
  | { type: "comment"; body: string }
  | { type: "add_tag"; tag: string }
  | { type: "inbox"; user_id: string; title: string };

export type AutomationV2 = {
  id: string;
  workspaceId: string;
  name: string;
  enabled: boolean;
  triggerKind: "task_created" | "status_changed" | "priority_changed" | "assignee_changed";
  conditions: AutomationConditionsV2;
  actions: AutomationActionV2[];
  createdAt: string;
};

export type AutomationRunV2 = {
  id: string;
  automationId: string;
  taskId: string | null;
  status: string;
  detail: string;
  actionsExecuted: string[];
  createdAt: string;
};

export type AutomationTemplateV2 = {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  triggerKind: AutomationV2["triggerKind"];
  conditions: AutomationConditionsV2;
  actions: AutomationActionV2[];
};

function normalizeConditions(raw: unknown): AutomationConditionsV2 {
  if (!raw || typeof raw !== "object") return { combinator: "AND", rules: [] };
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.rules)) {
    return {
      combinator: obj.combinator === "OR" ? "OR" : "AND",
      rules: obj.rules as AutomationConditionRule[],
    };
  }
  const rules: AutomationConditionRule[] = [];
  if (typeof obj.status === "string" && obj.status) rules.push({ field: "status", operator: "eq", value: obj.status });
  if (typeof obj.priority === "string" && obj.priority) rules.push({ field: "priority", operator: "eq", value: obj.priority });
  if (typeof obj.list_id === "string" && obj.list_id) rules.push({ field: "list_id", operator: "eq", value: obj.list_id });
  return { combinator: "AND", rules };
}

export async function listAutomationsV2(workspaceId: string): Promise<AutomationV2[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("automations")
    .select("id, workspace_id, name, enabled, trigger_kind, conditions, actions, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((a) => ({
    id: String(a.id),
    workspaceId: String(a.workspace_id),
    name: String(a.name ?? ""),
    enabled: Boolean(a.enabled),
    triggerKind: a.trigger_kind as AutomationV2["triggerKind"],
    conditions: normalizeConditions(a.conditions),
    actions: Array.isArray(a.actions) ? (a.actions as AutomationActionV2[]) : [],
    createdAt: String(a.created_at ?? ""),
  }));
}

export async function saveAutomationV2(input: {
  id?: string;
  workspaceId: string;
  name: string;
  enabled?: boolean;
  triggerKind: AutomationV2["triggerKind"];
  conditions: AutomationConditionsV2;
  actions: AutomationActionV2[];
}): Promise<string> {
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const cleanedName = cleanText(input.name, 160);
  if (!cleanedName) throw new Error("Automation name is required.");
  if (input.id) {
    const { error } = await supabase
      .from("automations")
      .update({
        name: cleanedName,
        enabled: input.enabled ?? true,
        trigger_kind: input.triggerKind,
        conditions: input.conditions,
        actions: input.actions,
      })
      .eq("id", input.id);
    if (error) throw new Error(error.message);
    return input.id;
  }
  const { data, error } = await supabase
    .from("automations")
    .insert({
      workspace_id: input.workspaceId,
      created_by: userId,
      name: cleanedName,
      enabled: input.enabled ?? true,
      trigger_kind: input.triggerKind,
      conditions: input.conditions,
      actions: input.actions,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create automation.");
  return String(data.id);
}

export async function deleteAutomationV2(automationId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("automations").delete().eq("id", automationId);
  if (error) throw new Error(error.message);
}

export async function listAutomationRunsV2(automationIds: string[]): Promise<AutomationRunV2[]> {
  if (automationIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("automation_runs")
    .select("id, automation_id, task_id, status, detail, actions_executed, created_at")
    .in("automation_id", automationIds)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: String(r.id),
    automationId: String(r.automation_id),
    taskId: r.task_id ? String(r.task_id) : null,
    status: String(r.status ?? "succeeded"),
    detail: String(r.detail ?? ""),
    actionsExecuted: Array.isArray(r.actions_executed) ? (r.actions_executed as string[]) : [],
    createdAt: String(r.created_at ?? ""),
  }));
}

export async function listAutomationTemplatesV2(): Promise<AutomationTemplateV2[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("automation_templates")
    .select("id, slug, name, category, description, trigger_kind, conditions, actions")
    .order("category", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((t) => ({
    id: String(t.id),
    slug: String(t.slug ?? ""),
    name: String(t.name ?? ""),
    category: String(t.category ?? "Workflow"),
    description: String(t.description ?? ""),
    triggerKind: t.trigger_kind as AutomationV2["triggerKind"],
    conditions: normalizeConditions(t.conditions),
    actions: Array.isArray(t.actions) ? (t.actions as AutomationActionV2[]) : [],
  }));
}

// ---------------------------------------------------------------
// AI Inbox Suggest/Approve + Undo Audit Log
// ---------------------------------------------------------------
export type AiActionProposal = {
  id: string;
  workspaceId: string;
  userId: string;
  mode: "suggest" | "apply";
  status: "pending" | "approved" | "rejected" | "undone";
  actionType: "update_task_status" | "update_task_priority" | "update_task_details" | "create_task" | "triage_inbox";
  targetTable: string;
  targetId: string | null;
  summary: string;
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  provider: string;
  createdAt: string;
  appliedAt: string | null;
  undoneAt: string | null;
};

export async function listAiProposals(workspaceId: string): Promise<AiActionProposal[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({
    id: String(p.id),
    workspaceId: String(p.workspace_id),
    userId: String(p.user_id),
    mode: p.mode as AiActionProposal["mode"],
    status: p.status as AiActionProposal["status"],
    actionType: p.action_type as AiActionProposal["actionType"],
    targetTable: String(p.target_table ?? "tasks"),
    targetId: p.target_id ? String(p.target_id) : null,
    summary: String(p.summary ?? ""),
    beforeState: (p.before_state && typeof p.before_state === "object" ? p.before_state : {}) as Record<string, unknown>,
    afterState: (p.after_state && typeof p.after_state === "object" ? p.after_state : {}) as Record<string, unknown>,
    provider: String(p.provider ?? "local"),
    createdAt: String(p.created_at ?? ""),
    appliedAt: p.applied_at ? String(p.applied_at) : null,
    undoneAt: p.undone_at ? String(p.undone_at) : null,
  }));
}

export async function createAiProposal(input: {
  workspaceId: string;
  mode?: "suggest" | "apply";
  actionType: AiActionProposal["actionType"];
  targetId?: string | null;
  summary: string;
  beforeState?: Record<string, unknown>;
  afterState: Record<string, unknown>;
  provider?: string;
}): Promise<AiActionProposal> {
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .insert({
      workspace_id: input.workspaceId,
      user_id: userId,
      mode: input.mode ?? "suggest",
      status: "pending",
      action_type: input.actionType,
      target_table: "tasks",
      target_id: cleanUuid(input.targetId ?? ""),
      summary: cleanText(input.summary, 480) || "AI suggested change",
      before_state: input.beforeState ?? {},
      after_state: input.afterState,
      provider: input.provider ?? "local",
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create AI proposal.");
  if (input.mode === "apply") {
    await approveAiProposalRpc(String(data.id));
  }
  return {
    id: String(data.id),
    workspaceId: String(data.workspace_id),
    userId: String(data.user_id),
    mode: data.mode as AiActionProposal["mode"],
    status: data.status as AiActionProposal["status"],
    actionType: data.action_type as AiActionProposal["actionType"],
    targetTable: String(data.target_table ?? "tasks"),
    targetId: data.target_id ? String(data.target_id) : null,
    summary: String(data.summary ?? ""),
    beforeState: (data.before_state ?? {}) as Record<string, unknown>,
    afterState: (data.after_state ?? {}) as Record<string, unknown>,
    provider: String(data.provider ?? "local"),
    createdAt: String(data.created_at ?? ""),
    appliedAt: data.applied_at ? String(data.applied_at) : null,
    undoneAt: data.undone_at ? String(data.undone_at) : null,
  };
}

export async function approveAiProposalRpc(proposalId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("approve_ai_proposal", { p_proposal_id: proposalId });
  if (error) throw new Error(error.message);
}

export async function rejectAiProposal(proposalId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("ai_action_proposals")
    .update({ status: "rejected" })
    .eq("id", proposalId);
  if (error) throw new Error(error.message);
}

export async function undoAiProposalRpc(proposalId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("undo_ai_proposal", { p_proposal_id: proposalId });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Enterprise RBAC: Custom Roles Matrix & Guest Permissions
// ---------------------------------------------------------------
export const PERMISSION_KEYS = [
  { key: "manage_workspace", label: "Manage workspace settings" },
  { key: "manage_members", label: "Invite & remove members" },
  { key: "manage_roles", label: "Create & edit custom roles" },
  { key: "create_tasks", label: "Create & edit tasks" },
  { key: "delete_tasks", label: "Delete tasks permanently" },
  { key: "approve_timesheets", label: "Approve team timesheets" },
  { key: "manage_automations", label: "Create & edit automations" },
  { key: "view_audit_log", label: "View workspace audit log" },
  { key: "export_data", label: "Export workspace data (CSV/JSON)" },
] as const;

export type CustomRoleV2 = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  permissions: Record<string, boolean>;
};

export type GuestPermissionRecord = {
  id: string;
  workspaceId: string;
  userId: string;
  entityType: "space" | "folder" | "list" | "task" | "doc";
  entityId: string;
  permissionLevel: "view" | "comment" | "edit" | "full";
  createdAt: string;
};

export async function listCustomRolesV2(workspaceId: string): Promise<CustomRoleV2[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("custom_roles")
    .select("id, workspace_id, name, description, permissions")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    name: String(r.name ?? ""),
    description: String(r.description ?? ""),
    permissions: (r.permissions && typeof r.permissions === "object" ? r.permissions : {}) as Record<string, boolean>,
  }));
}

export async function updateCustomRolePermissions(
  roleId: string,
  permissions: Record<string, boolean>,
  description?: string
): Promise<void> {
  const supabase = createClient();
  const body: Record<string, unknown> = { permissions };
  if (description !== undefined) body.description = cleanText(description, 280);
  const { error } = await supabase.from("custom_roles").update(body).eq("id", roleId);
  if (error) throw new Error(error.message);
}

export async function deleteCustomRole(roleId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("custom_roles").delete().eq("id", roleId);
  if (error) throw new Error(error.message);
}

export async function listGuestPermissions(workspaceId: string): Promise<GuestPermissionRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("guest_permissions")
    .select("id, workspace_id, user_id, entity_type, entity_id, permission_level, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((g) => ({
    id: String(g.id),
    workspaceId: String(g.workspace_id),
    userId: String(g.user_id),
    entityType: g.entity_type as GuestPermissionRecord["entityType"],
    entityId: String(g.entity_id),
    permissionLevel: g.permission_level as GuestPermissionRecord["permissionLevel"],
    createdAt: String(g.created_at ?? ""),
  }));
}

export async function upsertGuestPermission(input: {
  workspaceId: string;
  userId: string;
  entityType: GuestPermissionRecord["entityType"];
  entityId: string;
  permissionLevel: GuestPermissionRecord["permissionLevel"];
}): Promise<void> {
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const { error } = await supabase.from("guest_permissions").upsert(
    {
      workspace_id: input.workspaceId,
      user_id: input.userId,
      entity_type: input.entityType,
      entity_id: input.entityId,
      permission_level: input.permissionLevel,
      granted_by: userId,
    },
    { onConflict: "workspace_id,user_id,entity_type,entity_id" }
  );
  if (error) throw new Error(error.message);
}

export async function deleteGuestPermission(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("guest_permissions").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// Trash Restore & Permanent Delete
// ---------------------------------------------------------------
export async function restoreTrashedTask(taskId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("tasks").update({ deleted_at: null }).eq("id", taskId);
  if (error) throw new Error(error.message);
}

export async function permanentlyDeleteTask(taskId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------
// User Preferences Persistence
// ---------------------------------------------------------------
export type UserPreferences = {
  language?: string;
  timezone?: string;
  weekStart?: string;
  timeFormat?: string;
  dateFormat?: string;
  toggles?: Record<string, boolean>;
};

export async function getUserPreferences(workspaceId: string): Promise<UserPreferences> {
  if (!workspaceId) return {};
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const { data } = await supabase
    .from("user_workspace_settings")
    .select("preferences")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.preferences && typeof data.preferences === "object" ? data.preferences : {}) as UserPreferences;
}

export async function saveUserPreferences(workspaceId: string, prefs: UserPreferences): Promise<void> {
  if (!workspaceId) return;
  const supabase = createClient();
  const userId = await requireCurrentUserId();
  const existing = await getUserPreferences(workspaceId);
  const merged = { ...existing, ...prefs, toggles: { ...(existing.toggles ?? {}), ...(prefs.toggles ?? {}) } };
  const { error } = await supabase.from("user_workspace_settings").upsert(
    { workspace_id: workspaceId, user_id: userId, preferences: merged },
    { onConflict: "workspace_id,user_id" }
  );
  if (error) throw new Error(error.message);
}
