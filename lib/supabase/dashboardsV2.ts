import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";
import {
  EMPTY_FILTER_TREE,
  normalizeFilterTree,
  type DashboardFilterTree,
} from "@/lib/dashboards/filters";

type AnyRow = Record<string, unknown>;

export type DashboardTemplateId =
  | "simple"
  | "project_management"
  | "sprint"
  | "time_reporting"
  | "team_workload"
  | "executive_ai"
  | "custom";

export type DashboardTemplateSpec = {
  id: DashboardTemplateId;
  title: string;
  category: string;
  description: string;
  accent: string;
  cards: Array<{
    kind: string;
    title: string;
    layout: { x: number; y: number; w: number; h: number };
    config?: Record<string, unknown>;
  }>;
};

export const DASHBOARD_TEMPLATES: DashboardTemplateSpec[] = [
  {
    id: "simple",
    title: "Simple Dashboard",
    category: "Featured",
    description: "Clean overview of open tasks, status distribution, and priority mix.",
    accent: "#5F55EE",
    cards: [
      { kind: "calculation", title: "Open Tasks", layout: { x: 0, y: 0, w: 4, h: 3 } },
      { kind: "calc_completed", title: "Completed Tasks", layout: { x: 4, y: 0, w: 4, h: 3 } },
      { kind: "calc_overdue", title: "Overdue Tasks", layout: { x: 8, y: 0, w: 4, h: 3 } },
      { kind: "status", title: "Tasks by Status", layout: { x: 0, y: 3, w: 6, h: 5 } },
      { kind: "priority", title: "Tasks by Priority", layout: { x: 6, y: 3, w: 6, h: 5 } },
    ],
  },
  {
    id: "project_management",
    title: "Project Management",
    category: "Operations",
    description: "Completion battery, status breakdown, cumulative flow, and live task list.",
    accent: "#0EA5E9",
    cards: [
      { kind: "battery", title: "Project Progress", layout: { x: 0, y: 0, w: 4, h: 4 } },
      { kind: "pie_status", title: "Status Breakdown", layout: { x: 4, y: 0, w: 4, h: 4 } },
      { kind: "ai_project_update", title: "AI Project Update", layout: { x: 8, y: 0, w: 4, h: 4 } },
      { kind: "area_cumulative", title: "Cumulative Flow", layout: { x: 0, y: 4, w: 6, h: 5 } },
      { kind: "task_list", title: "Active Project Tasks", layout: { x: 6, y: 4, w: 6, h: 5 } },
    ],
  },
  {
    id: "sprint",
    title: "Sprint Dashboard",
    category: "Agile",
    description: "Velocity, Burndown, Burnup, and Workload by Status for agile delivery.",
    accent: "#10B981",
    cards: [
      { kind: "sprint_velocity", title: "Sprint Velocity", layout: { x: 0, y: 0, w: 6, h: 5 } },
      { kind: "sprint_burndown", title: "Sprint Burndown", layout: { x: 6, y: 0, w: 6, h: 5 } },
      { kind: "sprint_burnup", title: "Sprint Burnup", layout: { x: 0, y: 5, w: 6, h: 5 } },
      { kind: "status", title: "Workload by Status", layout: { x: 6, y: 5, w: 6, h: 5 } },
    ],
  },
  {
    id: "time_reporting",
    title: "Time Reporting",
    category: "Time",
    description: "Billable revenue, member hours tracked, and estimated vs. tracked time.",
    accent: "#F59E0B",
    cards: [
      { kind: "calc_billable", title: "Billable Revenue", layout: { x: 0, y: 0, w: 4, h: 3 } },
      { kind: "calculation", title: "Active Tasks", layout: { x: 4, y: 0, w: 4, h: 3 } },
      { kind: "calc_completed", title: "Delivered", layout: { x: 8, y: 0, w: 4, h: 3 } },
      { kind: "time_reporting", title: "Time Tracked by Member", layout: { x: 0, y: 3, w: 6, h: 5 } },
      { kind: "time_est_vs_tracked", title: "Time Estimated vs. Tracked", layout: { x: 6, y: 3, w: 6, h: 5 } },
    ],
  },
  {
    id: "team_workload",
    title: "Team Workload",
    category: "Team",
    description: "Assignee distribution, team standup summary, and recent activity feed.",
    accent: "#EC4899",
    cards: [
      { kind: "assignee", title: "Tasks by Assignee", layout: { x: 0, y: 0, w: 6, h: 5 } },
      { kind: "ai_team_standup", title: "AI Team StandUp", layout: { x: 6, y: 0, w: 6, h: 5 } },
      { kind: "priority", title: "Priority Distribution", layout: { x: 0, y: 5, w: 6, h: 5 } },
      { kind: "recent_activity", title: "Recent Team Activity", layout: { x: 6, y: 5, w: 6, h: 5 } },
    ],
  },
  {
    id: "executive_ai",
    title: "Executive AI Overview",
    category: "AI",
    description: "ClickUp Brain Executive Summary, StandUp, Portfolio health, and KPIs.",
    accent: "#8B5CF6",
    cards: [
      { kind: "ai_summary", title: "AI Executive Summary", layout: { x: 0, y: 0, w: 6, h: 4 } },
      { kind: "ai_standup", title: "AI StandUp", layout: { x: 6, y: 0, w: 6, h: 4 } },
      { kind: "portfolio", title: "Workspace Portfolio", layout: { x: 0, y: 4, w: 6, h: 5 } },
      { kind: "line_created", title: "Created vs. Done Trend", layout: { x: 6, y: 4, w: 6, h: 5 } },
    ],
  },
  {
    id: "custom",
    title: "Create Custom Dashboard",
    category: "Blank",
    description: "Start from an empty canvas and add any of the 30+ ClickUp cards.",
    accent: "#64748B",
    cards: [],
  },
];

export type DashboardRecordV2 = {
  id: string;
  workspaceId: string;
  createdBy: string;
  title: string;
  isPrivate: boolean;
  isFavorite: boolean;
  spaceId: string | null;
  lastViewedAt: string;
  autoRefreshMinutes: number;
  filters: DashboardFilterTree;
  publicShareToken: string | null;
  publicShareEnabled: boolean;
  emailSchedule: { enabled?: boolean; cadence?: "daily" | "weekly" | "monthly"; recipients?: string };
  createdAt: string;
  updatedAt: string;
};

export type DashboardFilterTemplate = {
  id: string;
  workspaceId: string;
  name: string;
  filters: DashboardFilterTree;
  createdAt: string;
};

function mapDashboard(row: AnyRow): DashboardRecordV2 {
  const emailSchedule =
    row.email_schedule && typeof row.email_schedule === "object"
      ? (row.email_schedule as DashboardRecordV2["emailSchedule"])
      : {};
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    createdBy: String(row.created_by),
    title: String(row.title ?? "Dashboard"),
    isPrivate: Boolean(row.is_private),
    isFavorite: Boolean(row.is_favorite),
    spaceId: row.space_id ? String(row.space_id) : null,
    lastViewedAt: String(row.last_viewed_at ?? row.updated_at ?? row.created_at ?? ""),
    autoRefreshMinutes: Number(row.auto_refresh_minutes ?? 0),
    filters: normalizeFilterTree(row.filters),
    publicShareToken: row.public_share_token ? String(row.public_share_token) : null,
    publicShareEnabled: Boolean(row.public_share_enabled),
    emailSchedule,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

export async function listDashboardsV2(workspaceId: string): Promise<DashboardRecordV2[]> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboards")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => mapDashboard(row as AnyRow));
}

export async function getDashboardV2(dashboardId: string): Promise<DashboardRecordV2 | null> {
  if (!dashboardId) return null;
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboards")
    .select("*")
    .eq("id", dashboardId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? mapDashboard(data as AnyRow) : null;
}

export async function createDashboardFromTemplate(
  workspaceId: string,
  templateId: DashboardTemplateId,
  customTitle?: string,
  isPrivate = false
): Promise<string> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const tpl = DASHBOARD_TEMPLATES.find((t) => t.id === templateId) ?? DASHBOARD_TEMPLATES[0];
  const title = (customTitle ?? "").trim() || (templateId === "custom" ? "New Dashboard" : tpl.title);

  const { data, error } = await supabase
    .from("dashboards")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      title,
      is_private: isPrivate,
      filters: EMPTY_FILTER_TREE,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create dashboard.");
  const dashboardId = String(data.id);

  if (tpl.cards.length > 0) {
    const widgetRows = tpl.cards.map((c, idx) => ({
      dashboard_id: dashboardId,
      kind: c.kind,
      title: c.title,
      position: idx,
      layout: c.layout,
      config: c.config ?? {},
    }));
    await supabase.from("dashboard_widgets").insert(widgetRows);
  }
  return dashboardId;
}

export async function duplicateDashboardV2(sourceId: string): Promise<string> {
  const source = await getDashboardV2(sourceId);
  if (!source) throw new Error("Source dashboard not found.");
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data: created, error } = await supabase
    .from("dashboards")
    .insert({
      workspace_id: source.workspaceId,
      created_by: userId,
      title: `${source.title} (Copy)`,
      is_private: source.isPrivate,
      space_id: source.spaceId,
      auto_refresh_minutes: source.autoRefreshMinutes,
      filters: source.filters,
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message || "Could not duplicate dashboard.");
  const newId = String(created.id);

  const { data: widgets } = await supabase
    .from("dashboard_widgets")
    .select("kind, title, position, layout, config")
    .eq("dashboard_id", sourceId)
    .order("position", { ascending: true });

  if (widgets && widgets.length > 0) {
    await supabase.from("dashboard_widgets").insert(
      widgets.map((w) => ({
        dashboard_id: newId,
        kind: w.kind,
        title: w.title,
        position: w.position,
        layout: w.layout,
        config: w.config,
      }))
    );
  }
  return newId;
}

export async function updateDashboardSettings(
  dashboardId: string,
  patch: Partial<{
    title: string;
    isPrivate: boolean;
    isFavorite: boolean;
    spaceId: string | null;
    lastViewedAt: string;
    autoRefreshMinutes: number;
    filters: DashboardFilterTree;
    emailSchedule: DashboardRecordV2["emailSchedule"];
  }>
): Promise<void> {
  const supabase = createClient();
  const body: AnyRow = {};
  if (patch.title !== undefined) body.title = patch.title.trim() || "Dashboard";
  if (patch.isPrivate !== undefined) body.is_private = patch.isPrivate;
  if (patch.isFavorite !== undefined) body.is_favorite = patch.isFavorite;
  if (patch.spaceId !== undefined) body.space_id = patch.spaceId;
  if (patch.lastViewedAt !== undefined) body.last_viewed_at = patch.lastViewedAt;
  if (patch.autoRefreshMinutes !== undefined) body.auto_refresh_minutes = patch.autoRefreshMinutes;
  if (patch.filters !== undefined) body.filters = patch.filters;
  if (patch.emailSchedule !== undefined) body.email_schedule = patch.emailSchedule;
  const { error } = await supabase.from("dashboards").update(body).eq("id", dashboardId);
  if (error) throw new Error(error.message);
}

export async function toggleDashboardPublicShare(
  dashboardId: string,
  enabled: boolean
): Promise<{ publicShareToken: string; publicShareEnabled: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("toggle_dashboard_public_share", {
    p_dashboard_id: dashboardId,
    p_enabled: enabled,
  });
  if (error) throw new Error(error.message);
  const obj = (data ?? {}) as AnyRow;
  return {
    publicShareToken: String(obj.public_share_token ?? ""),
    publicShareEnabled: Boolean(obj.public_share_enabled),
  };
}

export async function listFilterTemplates(workspaceId: string): Promise<DashboardFilterTemplate[]> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_filter_templates")
    .select("id, workspace_id, name, filters, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    name: String(row.name ?? "Template"),
    filters: normalizeFilterTree(row.filters),
    createdAt: String(row.created_at ?? ""),
  }));
}

export async function saveFilterTemplate(
  workspaceId: string,
  name: string,
  filters: DashboardFilterTree
): Promise<void> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("dashboard_filter_templates").insert({
    workspace_id: workspaceId,
    created_by: userId,
    name: name.trim().slice(0, 120) || "Saved Filter",
    filters,
  });
  if (error) throw new Error(error.message);
}

export async function deleteFilterTemplate(id: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("dashboard_filter_templates").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
