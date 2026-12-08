"use client";

import "react-grid-layout/css/styles.css";
import { useState } from "react";
import Link from "next/link";
import { GridLayout, useContainerWidth, type Layout } from "react-grid-layout";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Check,
  CopyPlus,
  Download,
  Filter,
  GripVertical,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Settings,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { DashboardMetrics, DashboardWidgetV2 } from "@/lib/supabase/phase5";
import {
  countActiveFilters,
  evaluateFilterTree,
  normalizeFilterTree,
  type DashboardFilterTree,
  type FilterableTask,
} from "@/lib/dashboards/filters";

const CHART_COLORS = ["#5F55EE", "#10B981", "#F59E0B", "#EC4899", "#0EA5E9", "#EF4444", "#8B5CF6"];

export type DrilldownFilter = {
  widgetId: string;
  widgetTitle: string;
  kind: string;
  segmentType?: "status" | "priority" | "assignee" | "open" | "completed" | "overdue" | "all";
  segmentValue?: string;
  cardFilterTree?: DashboardFilterTree;
};

export const DASHBOARD_CARD_CATEGORIES = [
  "Featured",
  "Custom",
  "AI Cards",
  "Sprints",
  "Time Tracking",
  "Statuses",
  "Assignees & Priorities",
  "Tables & Lists",
] as const;

export const DASHBOARD_CARD_CATALOG = [
  // Featured
  { kind: "task_list", title: "Task List", category: "Featured", desc: "Live configurable task table card", defaultW: 6, defaultH: 5 },
  { kind: "calculation", title: "Open Tasks KPI", category: "Featured", desc: "Single numeric calculation rollup", defaultW: 4, defaultH: 3 },
  { kind: "status", title: "Tasks by Status (Bar)", category: "Featured", desc: "Bar chart grouped by status", defaultW: 6, defaultH: 5 },
  { kind: "pie_status", title: "Status Breakdown (Pie)", category: "Featured", desc: "Donut chart of workspace statuses", defaultW: 6, defaultH: 5 },
  { kind: "battery", title: "Battery Chart", category: "Featured", desc: "Completion progress bar with segments", defaultW: 6, defaultH: 4 },
  { kind: "ai_summary", title: "AI Executive Summary", category: "Featured", desc: "ClickUp Brain live executive overview", defaultW: 6, defaultH: 4 },

  // Custom
  { kind: "line_created", title: "Line Chart (Created vs Done)", category: "Custom", desc: "Daily task velocity trend line", defaultW: 6, defaultH: 5 },
  { kind: "calc_completed", title: "Completed Tasks KPI", category: "Custom", desc: "Count of completed tasks", defaultW: 4, defaultH: 3 },
  { kind: "calc_overdue", title: "Overdue Tasks KPI", category: "Custom", desc: "Past-due open tasks counter", defaultW: 4, defaultH: 3 },
  { kind: "portfolio", title: "Portfolio Card", category: "Custom", desc: "Health rollup across spaces & lists", defaultW: 6, defaultH: 5 },
  { kind: "markdown", title: "Text Block", category: "Custom", desc: "Rich notes, goals, and callouts", defaultW: 6, defaultH: 4 },
  { kind: "embed", title: "Embed URL", category: "Custom", desc: "Embed external HTTPS apps & reports", defaultW: 6, defaultH: 5 },

  // AI Cards
  { kind: "ai_standup", title: "AI StandUp", category: "AI Cards", desc: "Automated personal progress digest", defaultW: 6, defaultH: 4 },
  { kind: "ai_project_update", title: "AI Project Update", category: "AI Cards", desc: "Project milestones & risk summary", defaultW: 6, defaultH: 4 },
  { kind: "ai_team_standup", title: "AI Team StandUp", category: "AI Cards", desc: "Team-wide daily highlights & blockers", defaultW: 6, defaultH: 4 },

  // Sprints
  { kind: "sprint_velocity", title: "Sprint Velocity", category: "Sprints", desc: "Committed vs completed sprint points", defaultW: 6, defaultH: 5 },
  { kind: "sprint_burndown", title: "Sprint Burndown", category: "Sprints", desc: "Remaining work across sprint days", defaultW: 6, defaultH: 5 },
  { kind: "sprint_burnup", title: "Sprint Burnup", category: "Sprints", desc: "Cumulative completed scope", defaultW: 6, defaultH: 5 },
  { kind: "area_cumulative", title: "Cumulative Flow", category: "Sprints", desc: "Stacked flow of work over time", defaultW: 6, defaultH: 5 },

  // Time Tracking
  { kind: "time_reporting", title: "Time Reporting", category: "Time Tracking", desc: "Tracked minutes by workspace member", defaultW: 6, defaultH: 5 },
  { kind: "timesheet_card", title: "Timesheet Summary", category: "Time Tracking", desc: "Weekly hours & billable breakdown", defaultW: 6, defaultH: 5 },
  { kind: "calc_billable", title: "Billable Report KPI", category: "Time Tracking", desc: "Total billable revenue tracked", defaultW: 4, defaultH: 3 },
  { kind: "time_est_vs_tracked", title: "Time Estimated vs Tracked", category: "Time Tracking", desc: "Compare estimates against actuals", defaultW: 6, defaultH: 5 },

  // Statuses
  { kind: "status_over_time", title: "Status Over Time", category: "Statuses", desc: "Status volume trend across days", defaultW: 6, defaultH: 5 },
  { kind: "time_in_status", title: "Time in Status", category: "Statuses", desc: "Average duration spent per status", defaultW: 6, defaultH: 5 },

  // Assignees & Priorities
  { kind: "assignee", title: "Tasks by Assignee", category: "Assignees & Priorities", desc: "Task load per teammate", defaultW: 6, defaultH: 5 },
  { kind: "workload", title: "Workload by Status", category: "Assignees & Priorities", desc: "Capacity & status distribution", defaultW: 6, defaultH: 5 },
  { kind: "priority", title: "Priority Breakdown (Bar)", category: "Assignees & Priorities", desc: "Tasks grouped by priority flag", defaultW: 6, defaultH: 5 },
  { kind: "pie_priority", title: "Priority Mix (Pie)", category: "Assignees & Priorities", desc: "Proportional priority share", defaultW: 6, defaultH: 5 },
  { kind: "priority_over_time", title: "Priority Over Time", category: "Assignees & Priorities", desc: "Urgent/High trend over time", defaultW: 6, defaultH: 5 },
  { kind: "recent_activity", title: "Activity Feed", category: "Tables & Lists", desc: "Live stream of workspace events", defaultW: 6, defaultH: 5 },
] as const;

function statusLabel(s: string) {
  if (s === "todo") return "To do";
  if (s === "in_progress") return "In progress";
  if (s === "completed") return "Completed";
  return s || "None";
}

function isSafeEmbedUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

function computeLocalCardMetrics(tasks: FilterableTask[], baseMetrics: DashboardMetrics): DashboardMetrics {
  const now = Date.now();
  const statusMap = new Map<string, number>();
  const priorityMap = new Map<string, number>();
  let open = 0;
  let completed = 0;
  let overdue = 0;

  for (const t of tasks) {
    const st = t.status || "todo";
    const pr = t.priority || "none";
    statusMap.set(st, (statusMap.get(st) ?? 0) + 1);
    priorityMap.set(pr, (priorityMap.get(pr) ?? 0) + 1);
    if (st === "completed") completed++;
    else {
      open++;
      if (t.dueDate && Date.parse(t.dueDate) < now) overdue++;
    }
  }

  return {
    ...baseMetrics,
    total: tasks.length,
    open,
    completed,
    overdue,
    by_status: Array.from(statusMap.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count),
    by_priority: Array.from(priorityMap.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export default function DashboardGrid({
  editMode,
  widgets,
  metrics,
  tasks,
  activity,
  activeDrilldown,
  onSelectDrilldown,
  onPersistLayout,
  onRenameWidget,
  onUpdateWidgetConfig,
  onDuplicateWidget,
  onDeleteWidget,
  onOpenCardFilter,
}: {
  editMode: boolean;
  widgets: DashboardWidgetV2[];
  metrics: DashboardMetrics;
  tasks: FilterableTask[];
  activity: Array<{ id: string; action: string; createdAt: string }>;
  activeDrilldown: DrilldownFilter | null;
  onSelectDrilldown: (filter: DrilldownFilter) => void;
  onPersistLayout: (widgetId: string, layout: { x: number; y: number; w: number; h: number }) => void;
  onRenameWidget: (widgetId: string, title: string) => void;
  onUpdateWidgetConfig: (widgetId: string, config: Record<string, unknown>) => void;
  onDuplicateWidget: (widget: DashboardWidgetV2) => void;
  onDeleteWidget: (widgetId: string) => void;
  onOpenCardFilter: (widget: DashboardWidgetV2) => void;
}) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1080 });
  const [settingsWidget, setSettingsWidget] = useState<DashboardWidgetV2 | null>(null);
  const [settingsTitle, setSettingsTitle] = useState("");
  const [settingsShowLegend, setSettingsShowLegend] = useState(true);
  const [settingsIncludeClosed, setSettingsIncludeClosed] = useState(true);
  const [expandedWidgetId, setExpandedWidgetId] = useState<string | null>(null);
  const [menuWidgetId, setMenuWidgetId] = useState<string | null>(null);

  const gridLayout: Layout = widgets.map((w) => ({
    i: w.id,
    x: w.layout.x,
    y: w.layout.y,
    w: Math.max(3, Math.min(12, w.layout.w)),
    h: Math.max(3, Math.min(12, w.layout.h)),
    minW: 3,
    minH: 3,
    static: !editMode,
  }));

  const commitMovedItems = (nextLayout: Layout) => {
    if (!editMode) return;
    for (const item of nextLayout) {
      const existing = widgets.find((w) => w.id === item.i);
      if (!existing) continue;
      if (
        existing.layout.x !== item.x ||
        existing.layout.y !== item.y ||
        existing.layout.w !== item.w ||
        existing.layout.h !== item.h
      ) {
        onPersistLayout(existing.id, { x: item.x, y: item.y, w: item.w, h: item.h });
      }
    }
  };

  const exportWidgetCsv = (widget: DashboardWidgetV2, cardTasks: FilterableTask[]) => {
    const lines = [
      "name,status,priority,due_date",
      ...cardTasks.map((t) =>
        [t.name, t.status, t.priority, t.dueDate ?? ""]
          .map((v) => `"${String(v).replaceAll('"', '""')}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${widget.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const expandedWidget = expandedWidgetId ? widgets.find((w) => w.id === expandedWidgetId) ?? null : null;

  return (
    <div
      ref={containerRef as unknown as React.RefObject<HTMLDivElement>}
      className="w-full min-h-[260px]"
      data-testid="dashboard-grid-container"
    >
      {mounted ? (
        <GridLayout
          width={Math.max(320, width)}
          layout={gridLayout}
          gridConfig={{ cols: 12, rowHeight: 54, margin: [12, 12], containerPadding: [0, 0] }}
          dragConfig={{ enabled: editMode, handle: ".cu-widget-drag" }}
          resizeConfig={{ enabled: editMode, handles: ["se", "e", "s"] }}
          onDragStop={(layout) => commitMovedItems(layout)}
          onResizeStop={(layout) => commitMovedItems(layout)}
        >
          {widgets.map((widget) => {
            const isSelected = activeDrilldown?.widgetId === widget.id;
            const isWide = widget.layout.w >= 8;
            const cardFilters = normalizeFilterTree(widget.config.filters);
            const cardFilterCount = countActiveFilters(cardFilters);
            const includeClosed = widget.config.includeClosed !== false;
            const cardTasks = tasks.filter((t) => {
              if (!includeClosed && t.status === "completed") return false;
              return evaluateFilterTree(cardFilters, t);
            });
            const cardMetrics = computeLocalCardMetrics(cardTasks, metrics);

            return (
              <div key={widget.id} className="h-full w-full">
                <article
                  data-testid="dashboard-card"
                  data-widget-id={widget.id}
                  data-card-title={widget.title}
                  data-grid-w={widget.layout.w}
                  data-grid-h={widget.layout.h}
                  className={`group flex h-full w-full flex-col overflow-hidden rounded-xl border bg-cu-surface shadow-cu-1 transition-colors ${
                    isSelected ? "border-cu-accent ring-1 ring-cu-accent" : "border-cu-border"
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2 border-b border-cu-border px-3 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {editMode ? (
                        <span
                          className="cu-widget-drag cursor-grab text-cu-text-muted hover:text-cu-text active:cursor-grabbing"
                          title="Drag card"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className="truncate text-left text-xs font-semibold text-cu-text hover:text-cu-accent-text"
                        onClick={() =>
                          onSelectDrilldown({
                            widgetId: widget.id,
                            widgetTitle: widget.title,
                            kind: widget.kind,
                            cardFilterTree: cardFilters,
                            segmentType:
                              widget.kind === "calculation"
                                ? "open"
                                : widget.kind === "calc_completed"
                                  ? "completed"
                                  : widget.kind === "calc_overdue"
                                    ? "overdue"
                                    : "all",
                          })
                        }
                      >
                        {widget.title}
                      </button>
                      {cardFilterCount > 0 ? (
                        <span className="rounded-full bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                          {cardFilterCount} filter{cardFilterCount > 1 ? "s" : ""}
                        </span>
                      ) : null}
                    </div>

                    <div className="relative flex shrink-0 items-center gap-0.5">
                      {editMode ? (
                        <>
                          <button
                            type="button"
                            data-testid={`card-filter-${widget.id}`}
                            title="Card-level filters"
                            aria-label="Card filters"
                            onClick={() => onOpenCardFilter(widget)}
                            className={`rounded p-1 hover:bg-cu-hover ${
                              cardFilterCount > 0 ? "text-cu-accent-text" : "text-cu-text-muted hover:text-cu-text"
                            }`}
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Card settings"
                            aria-label="Card settings"
                            onClick={() => {
                              setSettingsWidget(widget);
                              setSettingsTitle(widget.title);
                              setSettingsShowLegend(widget.config.showLegend !== false);
                              setSettingsIncludeClosed(widget.config.includeClosed !== false);
                            }}
                            className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                          >
                            <Settings className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            data-testid={`resize-card-${widget.id}`}
                            title={isWide ? "Shrink card width" : "Expand card width"}
                            aria-label={isWide ? "Shrink card" : "Expand card"}
                            className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                            onClick={() =>
                              onPersistLayout(widget.id, {
                                ...widget.layout,
                                w: isWide ? 6 : 12,
                              })
                            }
                          >
                            {isWide ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            title="More card actions"
                            aria-label="More card actions"
                            onClick={() => setMenuWidgetId(menuWidgetId === widget.id ? null : widget.id)}
                            className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                          >
                            <MoreHorizontal className="h-3 w-3" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          title="Expand card full-screen"
                          onClick={() => setExpandedWidgetId(widget.id)}
                          className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                        >
                          <Maximize2 className="h-3 w-3" />
                        </button>
                      )}

                      {menuWidgetId === widget.id ? (
                        <div className="absolute right-0 top-7 z-40 w-44 rounded-lg border border-cu-border bg-cu-elevated p-1 text-xs shadow-cu-4">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuWidgetId(null);
                              setExpandedWidgetId(widget.id);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                          >
                            <Maximize2 className="h-3.5 w-3.5" /> Expand Full-Screen
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuWidgetId(null);
                              onDuplicateWidget(widget);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                          >
                            <CopyPlus className="h-3.5 w-3.5" /> Duplicate Card
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuWidgetId(null);
                              exportWidgetCsv(widget, cardTasks);
                            }}
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                          >
                            <Download className="h-3.5 w-3.5" /> Export Data (CSV)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuWidgetId(null);
                              onDeleteWidget(widget.id);
                            }}
                            className="mt-1 flex w-full items-center gap-2 rounded border-t border-cu-border px-2 py-1.5 text-left text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete Card
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="flex-1 min-h-0 overflow-auto p-3">
                    <WidgetContent
                      widget={widget}
                      metrics={cardMetrics}
                      tasks={cardTasks}
                      activity={activity}
                      cardFilters={cardFilters}
                      onDrill={onSelectDrilldown}
                      onUpdateConfig={(cfg) => onUpdateWidgetConfig(widget.id, cfg)}
                    />
                  </div>
                </article>
              </div>
            );
          })}
        </GridLayout>
      ) : null}

      {/* Card Settings Modal */}
      {settingsWidget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setSettingsWidget(null)}
        >
          <form
            className="w-full max-w-sm space-y-3 rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (settingsTitle.trim() && settingsTitle.trim() !== settingsWidget.title) {
                onRenameWidget(settingsWidget.id, settingsTitle.trim());
              }
              onUpdateWidgetConfig(settingsWidget.id, {
                ...settingsWidget.config,
                showLegend: settingsShowLegend,
                includeClosed: settingsIncludeClosed,
              });
              setSettingsWidget(null);
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cu-text">Card Settings</h3>
              <button type="button" onClick={() => setSettingsWidget(null)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Card Title</label>
              <input
                value={settingsTitle}
                onChange={(e) => setSettingsTitle(e.target.value)}
                className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text"
              />
            </div>
            <label className="flex items-center justify-between py-1 text-cu-text">
              <span>Show chart legend</span>
              <input
                type="checkbox"
                checked={settingsShowLegend}
                onChange={(e) => setSettingsShowLegend(e.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between py-1 text-cu-text">
              <span>Include closed tasks</span>
              <input
                type="checkbox"
                checked={settingsIncludeClosed}
                onChange={(e) => setSettingsIncludeClosed(e.target.checked)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSettingsWidget(null)} className="h-8 rounded-md border border-cu-border px-3">
                Cancel
              </button>
              <button type="submit" className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3.5 font-semibold text-white">
                <Check className="h-3.5 w-3.5" /> Save Settings
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Expanded Full-Screen Card Modal */}
      {expandedWidget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6"
          onClick={() => setExpandedWidgetId(null)}
        >
          <div
            className="flex h-[80vh] w-full max-w-4xl flex-col rounded-2xl border border-cu-border bg-cu-elevated shadow-cu-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-cu-border px-4 py-3">
              <h3 className="text-sm font-semibold text-cu-text">{expandedWidget.title}</h3>
              <button type="button" onClick={() => setExpandedWidgetId(null)} className="rounded p-1 text-cu-text-muted hover:bg-cu-hover">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 p-5">
              <WidgetContent
                widget={expandedWidget}
                metrics={computeLocalCardMetrics(tasks, metrics)}
                tasks={tasks}
                activity={activity}
                cardFilters={normalizeFilterTree(expandedWidget.config.filters)}
                onDrill={onSelectDrilldown}
                onUpdateConfig={(cfg) => onUpdateWidgetConfig(expandedWidget.id, cfg)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EmptyChartState({ message }: { message: string }) {
  return (
    <div className="flex h-full min-h-[120px] items-center justify-center rounded-lg border border-dashed border-cu-border bg-cu-page/60 p-4 text-center text-xs text-cu-text-muted">
      {message}
    </div>
  );
}

function WidgetContent({
  widget,
  metrics,
  tasks,
  activity,
  cardFilters,
  onDrill,
  onUpdateConfig,
}: {
  widget: DashboardWidgetV2;
  metrics: DashboardMetrics;
  tasks: FilterableTask[];
  activity: Array<{ id: string; action: string; createdAt: string }>;
  cardFilters: DashboardFilterTree;
  onDrill: (f: DrilldownFilter) => void;
  onUpdateConfig: (cfg: Record<string, unknown>) => void;
}) {
  const { kind } = widget;
  const showLegend = widget.config.showLegend !== false;

  if (kind === "calculation") {
    return (
      <button
        type="button"
        className="flex h-full w-full flex-col justify-center text-left"
        onClick={() => onDrill({ widgetId: widget.id, widgetTitle: widget.title, kind, cardFilterTree: cardFilters, segmentType: "open" })}
      >
        <div className="text-3xl font-bold text-cu-text">{metrics.open}</div>
        <div className="mt-1 text-xs text-cu-text-muted">Open tasks out of {metrics.total}</div>
      </button>
    );
  }

  if (kind === "calc_completed") {
    return (
      <button
        type="button"
        className="flex h-full w-full flex-col justify-center text-left"
        onClick={() => onDrill({ widgetId: widget.id, widgetTitle: widget.title, kind, cardFilterTree: cardFilters, segmentType: "completed" })}
      >
        <div className="text-3xl font-bold text-emerald-500">{metrics.completed}</div>
        <div className="mt-1 text-xs text-cu-text-muted">Completed tasks</div>
      </button>
    );
  }

  if (kind === "calc_overdue") {
    return (
      <button
        type="button"
        className="flex h-full w-full flex-col justify-center text-left"
        onClick={() => onDrill({ widgetId: widget.id, widgetTitle: widget.title, kind, cardFilterTree: cardFilters, segmentType: "overdue" })}
      >
        <div className="text-3xl font-bold text-red-500">{metrics.overdue}</div>
        <div className="mt-1 text-xs text-cu-text-muted">Past due date</div>
      </button>
    );
  }

  if (kind === "calc_billable") {
    return (
      <div className="flex h-full w-full flex-col justify-center">
        <div className="text-3xl font-bold text-cu-accent-text">${metrics.billable_amount.toFixed(2)}</div>
        <div className="mt-1 text-xs text-cu-text-muted">{(metrics.time_tracked_minutes / 60).toFixed(1)}h tracked total</div>
      </div>
    );
  }

  if (kind === "battery") {
    const pct = metrics.total > 0 ? Math.round((metrics.completed / metrics.total) * 100) : 0;
    return (
      <div className="flex h-full flex-col justify-center gap-3">
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-bold text-cu-text">{pct}%</span>
          <span className="text-xs text-cu-text-muted">{metrics.completed} / {metrics.total} completed</span>
        </div>
        <div className="flex h-6 w-full overflow-hidden rounded-lg border border-cu-border bg-cu-hover">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {metrics.by_status.map((seg) => (
            <button
              key={seg.key}
              type="button"
              data-testid={`drill-status-${seg.key}`}
              className="rounded-full bg-cu-hover px-2 py-0.5 text-cu-text-secondary hover:bg-cu-accent hover:text-white"
              onClick={() =>
                onDrill({
                  widgetId: widget.id,
                  widgetTitle: `${widget.title}: ${statusLabel(seg.key)}`,
                  kind,
                  cardFilterTree: cardFilters,
                  segmentType: "status",
                  segmentValue: seg.key,
                })
              }
            >
              {statusLabel(seg.key)} ({seg.count})
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "status" || kind === "bar" || kind === "time_in_status") {
    const data = metrics.by_status.map((item) => ({ ...item, label: statusLabel(item.key) }));
    if (data.length === 0) return <EmptyChartState message="No tasks match current filters." />;
    return (
      <div className="flex h-full flex-col gap-2">
        <div className="min-h-[120px] flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
              <Bar
                dataKey="count"
                radius={[4, 4, 0, 0]}
                onClick={(entry) => {
                  const key = String((entry as { key?: string })?.key ?? "");
                  if (key) {
                    onDrill({
                      widgetId: widget.id,
                      widgetTitle: `${widget.title} (${statusLabel(key)})`,
                      kind,
                      cardFilterTree: cardFilters,
                      segmentType: "status",
                      segmentValue: key,
                    });
                  }
                }}
              >
                {data.map((_, idx) => (
                  <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} className="cursor-pointer" />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {data.map((seg) => (
            <button
              key={seg.key}
              type="button"
              data-testid={`drill-status-${seg.key}`}
              className="rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary hover:border-cu-accent hover:text-cu-accent-text"
              onClick={() =>
                onDrill({
                  widgetId: widget.id,
                  widgetTitle: `${widget.title} — ${seg.label}`,
                  kind,
                  cardFilterTree: cardFilters,
                  segmentType: "status",
                  segmentValue: seg.key,
                })
              }
            >
              {seg.label}: {seg.count}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "priority") {
    if (metrics.by_priority.length === 0) return <EmptyChartState message="No prioritized tasks yet." />;
    return (
      <div className="flex h-full flex-col gap-2">
        <div className="min-h-[120px] flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics.by_priority}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
              <XAxis dataKey="key" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
              <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
              <Bar dataKey="count" fill="#F59E0B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {metrics.by_priority.map((seg) => (
            <button
              key={seg.key}
              type="button"
              data-testid={`drill-priority-${seg.key}`}
              className="rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] capitalize text-cu-text-secondary hover:border-cu-accent"
              onClick={() =>
                onDrill({
                  widgetId: widget.id,
                  widgetTitle: `${widget.title} — ${seg.key}`,
                  kind,
                  cardFilterTree: cardFilters,
                  segmentType: "priority",
                  segmentValue: seg.key,
                })
              }
            >
              {seg.key}: {seg.count}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "assignee" || kind === "workload") {
    if (metrics.by_assignee.length === 0) {
      return <EmptyChartState message="No assigned tasks match current filters. Assign tasks to teammates to populate Workload." />;
    }
    return (
      <div className="h-full min-h-[140px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={metrics.by_assignee} layout="vertical">
            <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <YAxis type="category" dataKey="name" width={88} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
            <Bar dataKey="count" fill="#5F55EE" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (kind === "pie" || kind === "pie_status" || kind === "pie_priority") {
    const raw = kind === "pie_priority" ? metrics.by_priority : metrics.by_status;
    if (raw.length === 0) return <EmptyChartState message="No tasks match current filters." />;
    const data = raw.map((item) => ({ name: statusLabel(item.key), key: item.key, value: item.count }));
    return (
      <div className="h-full min-h-[150px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" outerRadius={58} innerRadius={28} paddingAngle={2}>
              {data.map((_, idx) => (
                <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
              ))}
            </Pie>
            {showLegend ? <Legend wrapperStyle={{ fontSize: 11 }} /> : null}
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (
    kind === "line" ||
    kind === "line_created" ||
    kind === "sprint_burndown" ||
    kind === "burndown" ||
    kind === "status_over_time" ||
    kind === "priority_over_time"
  ) {
    const data =
      metrics.created_series.length > 0
        ? metrics.created_series
        : [{ day: "Today", created: metrics.total, completed: metrics.completed }];
    return (
      <div className="h-full min-h-[150px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
            {showLegend ? <Legend wrapperStyle={{ fontSize: 11 }} /> : null}
            <Line type="monotone" dataKey="created" stroke="#5F55EE" strokeWidth={2} />
            <Line type="monotone" dataKey="completed" stroke="#10B981" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (kind === "area_cumulative" || kind === "sprint_burnup") {
    const data =
      metrics.created_series.length > 0
        ? metrics.created_series
        : [{ day: "Today", created: metrics.total, completed: metrics.completed }];
    return (
      <div className="h-full min-h-[150px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
            <Area type="monotone" dataKey="created" stroke="#5F55EE" fill="#5F55EE33" />
            <Area type="monotone" dataKey="completed" stroke="#10B981" fill="#10B98133" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (kind === "sprint_velocity" || kind === "velocity") {
    if (metrics.sprint_velocity.length === 0) return <EmptyChartState message="Create sprints and estimate points to populate Velocity." />;
    return (
      <div className="h-full min-h-[150px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={metrics.sprint_velocity}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
            {showLegend ? <Legend wrapperStyle={{ fontSize: 11 }} /> : null}
            <Bar dataKey="committed" fill="#94A3B8" radius={[4, 4, 0, 0]} />
            <Bar dataKey="completed" fill="#5F55EE" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (kind === "time_reporting" || kind === "tracked_time" || kind === "timesheet_card" || kind === "time_est_vs_tracked") {
    if (metrics.time_by_user.length === 0) return <EmptyChartState message="Log time in Timesheets to see member time reporting." />;
    return (
      <div className="h-full min-h-[150px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={metrics.time_by_user}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--cu-border)" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <YAxis tick={{ fontSize: 10, fill: "var(--cu-text-muted)" }} />
            <Tooltip contentStyle={{ background: "var(--cu-elevated)", border: "1px solid var(--cu-border)", fontSize: 12 }} />
            <Bar dataKey="minutes" name="Minutes" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (kind === "portfolio") {
    const byList = new Map<string, { total: number; done: number }>();
    for (const t of tasks) {
      const k = t.listName || "Default List";
      const cur = byList.get(k) ?? { total: 0, done: 0 };
      cur.total++;
      if (t.status === "completed") cur.done++;
      byList.set(k, cur);
    }
    const entries = Array.from(byList.entries());
    if (entries.length === 0) return <EmptyChartState message="No lists or tasks in portfolio." />;
    return (
      <ul className="divide-y divide-cu-border text-xs">
        {entries.map(([listName, stat]) => {
          const pct = Math.round((stat.done / Math.max(1, stat.total)) * 100);
          return (
            <li key={listName} className="flex items-center justify-between gap-3 py-2">
              <span className="truncate font-medium text-cu-text">{listName}</span>
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 rounded-full bg-cu-hover">
                  <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-10 text-right text-[11px] text-cu-text-muted">{pct}%</span>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  if (kind === "task_list") {
    if (tasks.length === 0) return <EmptyChartState message="No tasks match current filters." />;
    return (
      <ul className="divide-y divide-cu-border text-xs">
        {tasks.slice(0, 10).map((t) => (
          <li key={t.id} className="flex items-center justify-between py-1.5">
            <Link href={`/t/${t.id}`} className="truncate font-medium text-cu-text hover:text-cu-accent-text hover:underline">
              {t.name}
            </Link>
            <span className="ml-2 shrink-0 rounded bg-cu-hover px-1.5 py-0.5 text-[10px] capitalize text-cu-text-muted">
              {statusLabel(t.status)}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (kind === "recent_activity") {
    if (activity.length === 0) return <EmptyChartState message="No recent workspace activity." />;
    return (
      <ul className="divide-y divide-cu-border text-xs">
        {activity.slice(0, 8).map((item) => (
          <li key={item.id} className="flex items-center justify-between py-1.5 text-cu-text-secondary">
            <span className="truncate">{item.action}</span>
            <span className="ml-2 shrink-0 text-[10px] text-cu-text-muted">{new Date(item.createdAt).toLocaleDateString()}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (kind === "markdown") {
    const text = String(widget.config.markdown ?? "");
    return (
      <textarea
        className="h-full w-full resize-none rounded-md border border-cu-border bg-cu-page p-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
        defaultValue={text}
        placeholder="Write dashboard notes or executive highlights…"
        onBlur={(e) => onUpdateConfig({ ...widget.config, markdown: e.target.value })}
      />
    );
  }

  if (kind === "embed") {
    const url = String(widget.config.embedUrl ?? "");
    return (
      <div className="flex h-full flex-col gap-2">
        <input
          className="h-7 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
          defaultValue={url}
          placeholder="https://example.com"
          onBlur={(e) => onUpdateConfig({ ...widget.config, embedUrl: e.target.value.trim() })}
        />
        {url && isSafeEmbedUrl(url) ? (
          <iframe src={url} title={widget.title} sandbox="allow-scripts allow-same-origin" className="flex-1 w-full rounded border border-cu-border" />
        ) : (
          <div className="flex flex-1 items-center justify-center rounded border border-dashed border-cu-border text-xs text-cu-text-muted">
            Paste a valid HTTPS URL to embed
          </div>
        )}
      </div>
    );
  }

  if (kind === "ai_summary" || kind === "ai_standup" || kind === "ai_project_update" || kind === "ai_team_standup") {
    const pct = metrics.total > 0 ? Math.round((metrics.completed / metrics.total) * 100) : 0;
    const heading =
      kind === "ai_standup"
        ? "AI Personal StandUp"
        : kind === "ai_project_update"
          ? "AI Project Update"
          : kind === "ai_team_standup"
            ? "AI Team StandUp"
            : "AI Executive Summary";
    return (
      <div className="flex h-full flex-col justify-between rounded-lg border border-cu-accent/20 bg-cu-page p-3 text-xs text-cu-text-secondary">
        <div className="flex items-center gap-1.5 font-semibold text-cu-accent-text">
          <Sparkles className="h-3.5 w-3.5" /> {heading}
        </div>
        <p className="mt-1.5 leading-relaxed">
          Completion is at <strong className="text-cu-text">{pct}%</strong> ({metrics.completed} done,{" "}
          {metrics.open} open, {metrics.overdue} overdue). Team tracked{" "}
          <strong className="text-cu-text">{(metrics.time_tracked_minutes / 60).toFixed(1)}h</strong> (${metrics.billable_amount.toFixed(2)} billable).
        </p>
      </div>
    );
  }

  return <EmptyChartState message={`Card ready (${kind})`} />;
}
