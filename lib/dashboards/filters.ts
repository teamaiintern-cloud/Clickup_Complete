export type DashboardFilterField =
  | "status"
  | "priority"
  | "assignee"
  | "created_by"
  | "tag"
  | "location"
  | "due_date"
  | "start_date"
  | "date_created"
  | "date_updated"
  | "date_closed"
  | "date_done"
  | "time_estimate"
  | "time_tracked"
  | "sprint_points"
  | "dependency"
  | "milestone"
  | "follower"
  | "recurring"
  | "archived"
  | "is_closed";

export type DashboardFilterOperator = "eq" | "neq" | "contains" | "is_set" | "is_empty" | "gt" | "lt";

export type DashboardFilterRule = {
  id: string;
  field: DashboardFilterField;
  operator: DashboardFilterOperator;
  value: string;
};

export type DashboardFilterGroup = {
  id: string;
  combinator: "AND" | "OR";
  rules: DashboardFilterRule[];
};

export type DashboardFilterTree = {
  combinator: "AND" | "OR";
  groups: DashboardFilterGroup[];
};

export const EMPTY_FILTER_TREE: DashboardFilterTree = {
  combinator: "AND",
  groups: [],
};

export const DASHBOARD_FILTER_FIELDS: Array<{
  field: DashboardFilterField;
  label: string;
  kind: "select" | "text" | "number" | "boolean" | "date";
}> = [
  { field: "status", label: "Status", kind: "select" },
  { field: "priority", label: "Priority", kind: "select" },
  { field: "assignee", label: "Assignee", kind: "select" },
  { field: "created_by", label: "Created by", kind: "select" },
  { field: "tag", label: "Tags", kind: "text" },
  { field: "location", label: "Location (List/Space)", kind: "text" },
  { field: "due_date", label: "Due date", kind: "date" },
  { field: "start_date", label: "Start date", kind: "date" },
  { field: "date_created", label: "Date created", kind: "date" },
  { field: "date_updated", label: "Date updated", kind: "date" },
  { field: "date_closed", label: "Date closed", kind: "date" },
  { field: "date_done", label: "Date done", kind: "date" },
  { field: "time_estimate", label: "Time estimate (min)", kind: "number" },
  { field: "time_tracked", label: "Time tracked (min)", kind: "number" },
  { field: "sprint_points", label: "Sprint points", kind: "number" },
  { field: "dependency", label: "Dependency", kind: "boolean" },
  { field: "milestone", label: "Milestone", kind: "boolean" },
  { field: "follower", label: "Follower", kind: "text" },
  { field: "recurring", label: "Recurring", kind: "boolean" },
  { field: "archived", label: "Archived", kind: "boolean" },
  { field: "is_closed", label: "Status is closed", kind: "boolean" },
];

export type FilterableTask = {
  id: string;
  name: string;
  status: string;
  priority: string;
  listId?: string;
  listName?: string;
  spaceName?: string;
  dueDate?: string;
  startDate?: string;
  createdAt?: string;
  updatedAt?: string;
  creatorId?: string;
  assigneeIds?: string[];
  tags?: string[];
  taskType?: string;
  timeEstimateMinutes?: number;
  timeTrackedMinutes?: number;
  sprintPoints?: number;
  hasDependencies?: boolean;
  isRecurring?: boolean;
  archived?: boolean;
};

export function countActiveFilters(tree: DashboardFilterTree | null | undefined): number {
  if (!tree || !Array.isArray(tree.groups)) return 0;
  return tree.groups.reduce((sum, g) => sum + (Array.isArray(g.rules) ? g.rules.length : 0), 0);
}

export function normalizeFilterTree(raw: unknown): DashboardFilterTree {
  if (!raw || typeof raw !== "object") return { combinator: "AND", groups: [] };
  const obj = raw as Record<string, unknown>;
  const combinator = obj.combinator === "OR" ? "OR" : "AND";
  const groups = Array.isArray(obj.groups)
    ? (obj.groups as DashboardFilterGroup[]).map((g, gi) => ({
        id: typeof g?.id === "string" ? g.id : `grp-${gi}`,
        combinator: g?.combinator === "OR" ? ("OR" as const) : ("AND" as const),
        rules: Array.isArray(g?.rules)
          ? g.rules.map((r, ri) => ({
              id: typeof r?.id === "string" ? r.id : `rule-${gi}-${ri}`,
              field: (r?.field as DashboardFilterField) || "status",
              operator: (r?.operator as DashboardFilterOperator) || "eq",
              value: String(r?.value ?? ""),
            }))
          : [],
      }))
    : [];
  return { combinator, groups };
}

function evalRule(rule: DashboardFilterRule, task: FilterableTask): boolean {
  const val = rule.value.trim().toLowerCase();
  const op = rule.operator;

  const strMatch = (actual: string) => {
    const norm = actual.toLowerCase();
    if (op === "is_set") return norm.length > 0;
    if (op === "is_empty") return norm.length === 0;
    if (op === "neq") return norm !== val;
    if (op === "contains") return norm.includes(val);
    return norm === val;
  };

  const numMatch = (actual: number) => {
    const target = Number(val) || 0;
    if (op === "gt") return actual > target;
    if (op === "lt") return actual < target;
    if (op === "neq") return actual !== target;
    if (op === "is_set") return actual > 0;
    if (op === "is_empty") return actual <= 0;
    return actual === target;
  };

  const boolMatch = (actual: boolean) => {
    const want = val === "true" || val === "yes" || val === "1" || val === "";
    return op === "neq" ? actual !== want : actual === want;
  };

  switch (rule.field) {
    case "status":
      return strMatch(task.status || "todo");
    case "priority":
      return strMatch(task.priority || "none");
    case "assignee": {
      const ids = task.assigneeIds ?? [];
      if (op === "is_empty") return ids.length === 0;
      if (op === "is_set") return ids.length > 0;
      if (op === "neq") return !ids.some((id) => id.toLowerCase() === val);
      return ids.some((id) => id.toLowerCase() === val);
    }
    case "created_by":
      return strMatch(task.creatorId || "");
    case "tag": {
      const tags = task.tags ?? [];
      if (op === "is_empty") return tags.length === 0;
      if (op === "is_set") return tags.length > 0;
      if (op === "neq") return !tags.some((t) => t.toLowerCase().includes(val));
      return tags.some((t) => t.toLowerCase().includes(val));
    }
    case "location":
      return strMatch(`${task.spaceName ?? ""} ${task.listName ?? ""} ${task.listId ?? ""}`);
    case "due_date":
      return strMatch((task.dueDate ?? "").slice(0, 10));
    case "start_date":
      return strMatch((task.startDate ?? "").slice(0, 10));
    case "date_created":
      return strMatch((task.createdAt ?? "").slice(0, 10));
    case "date_updated":
    case "date_closed":
    case "date_done":
      return strMatch((task.updatedAt ?? "").slice(0, 10));
    case "time_estimate":
      return numMatch(task.timeEstimateMinutes ?? 0);
    case "time_tracked":
      return numMatch(task.timeTrackedMinutes ?? 0);
    case "sprint_points":
      return numMatch(task.sprintPoints ?? 0);
    case "dependency":
      return boolMatch(Boolean(task.hasDependencies));
    case "milestone":
      return boolMatch(task.taskType === "milestone");
    case "recurring":
      return boolMatch(Boolean(task.isRecurring));
    case "archived":
      return boolMatch(Boolean(task.archived));
    case "is_closed":
      return boolMatch(task.status === "completed");
    case "follower":
      return strMatch((task.assigneeIds ?? []).join(","));
    default:
      return true;
  }
}

export function evaluateFilterTree(
  tree: DashboardFilterTree | null | undefined,
  task: FilterableTask
): boolean {
  if (!tree || !Array.isArray(tree.groups) || tree.groups.length === 0) return true;
  const nonEmptyGroups = tree.groups.filter((g) => g.rules.length > 0);
  if (nonEmptyGroups.length === 0) return true;

  const evalGroup = (g: DashboardFilterGroup) =>
    g.combinator === "OR"
      ? g.rules.some((r) => evalRule(r, task))
      : g.rules.every((r) => evalRule(r, task));

  return tree.combinator === "OR"
    ? nonEmptyGroups.some(evalGroup)
    : nonEmptyGroups.every(evalGroup);
}
