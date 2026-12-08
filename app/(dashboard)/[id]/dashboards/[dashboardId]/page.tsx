"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarClock,
  Copy,
  CopyPlus,
  Edit3,
  Eye,
  FileDown,
  Filter,
  Globe,
  Lock,
  Maximize,
  Minimize,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { getMembershipsForWorkspace, listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  grantDashboardAccess,
  listActivity,
  listDashboardAccess,
  listWorkspaceTasks,
} from "@/lib/supabase/suite";
import {
  addDashboardWidgetV2,
  deleteDashboard,
  deleteDashboardWidgetV2,
  fetchDashboardMetrics,
  listDashboardWidgetsV2,
  updateDashboardWidgetV2,
  type DashboardWidgetV2,
} from "@/lib/supabase/phase5";
import {
  duplicateDashboardV2,
  getDashboardV2,
  listFilterTemplates,
  saveFilterTemplate,
  toggleDashboardPublicShare,
  updateDashboardSettings,
} from "@/lib/supabase/dashboardsV2";
import {
  countActiveFilters,
  evaluateFilterTree,
  normalizeFilterTree,
  type DashboardFilterTree,
  type FilterableTask,
} from "@/lib/dashboards/filters";
import { canvasToVisualPdf } from "@/lib/pdf/visualPdf";
import DashboardFilterBuilder from "../../../_components/Dashboards/DashboardFilterBuilder";
import {
  DASHBOARD_CARD_CATALOG,
  DASHBOARD_CARD_CATEGORIES,
  type DrilldownFilter,
} from "../../../_components/Dashboards/DashboardGrid";

const DashboardGrid = dynamic(
  () => import("../../../_components/Dashboards/DashboardGrid"),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 rounded-xl border border-cu-border bg-cu-surface p-6 text-xs text-cu-text-muted">
        Loading freeform dashboard grid…
      </div>
    ),
  }
);

function statusLabel(status: string) {
  if (status === "todo") return "To do";
  if (status === "in_progress") return "In progress";
  if (status === "completed") return "Completed";
  return status || "None";
}

export default function DashboardDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const dashboardId = typeof params?.dashboardId === "string" ? params.dashboardId : "";
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [editMode, setEditMode] = useState(true);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [fullScreen, setFullScreen] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(() => new Date());

  // Modals & Popovers
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [addCardCategory, setAddCardCategory] = useState<string>("Featured");
  const [addCardSearch, setAddCardSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [cardFilterTarget, setCardFilterTarget] = useState<DashboardWidgetV2 | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [grantUserId, setGrantUserId] = useState("");
  const [drilldown, setDrilldown] = useState<DrilldownFilter | null>(null);

  // Schedule email state
  const [schedCadence, setSchedCadence] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [schedRecipients, setSchedRecipients] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["dashboardV2", dashboardId],
    queryFn: () => getDashboardV2(dashboardId),
    enabled: Boolean(dashboardId),
  });
  const widgets = useQuery({
    queryKey: ["widgetsV2", dashboardId],
    queryFn: () => listDashboardWidgetsV2(dashboardId),
    enabled: Boolean(dashboardId),
  });
  const metrics = useQuery({
    queryKey: ["dashboardMetrics", workspaceId],
    queryFn: () => fetchDashboardMetrics(workspaceId, "", null),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["workspaceMembers", workspaceId],
    queryFn: () => getMembershipsForWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const profiles = useQuery({
    queryKey: ["profiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const access = useQuery({
    queryKey: ["dashboardAccess", dashboardId],
    queryFn: () => listDashboardAccess(dashboardId),
    enabled: Boolean(dashboardId && shareOpen),
  });
  const activity = useQuery({
    queryKey: ["pulse", workspaceId],
    queryFn: () => listActivity(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const filterTemplates = useQuery({
    queryKey: ["dashFilterTemplates", workspaceId],
    queryFn: () => listFilterTemplates(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const dashboard = dashboardQuery.data ?? null;
  const myMembership = (members.data ?? []).find((m) => m.userId === userId);
  const myRole = String(myMembership?.role ?? "").toUpperCase();
  const isGuest = !myMembership || myRole === "GUEST";
  const effectiveEditMode = editMode && !isGuest;

  useEffect(() => {
    if (dashboard) {
      setTitleDraft(dashboard.title);
      if (dashboard.emailSchedule?.cadence) setSchedCadence(dashboard.emailSchedule.cadence);
      if (dashboard.emailSchedule?.recipients) setSchedRecipients(dashboard.emailSchedule.recipients);
    }
  }, [dashboard?.id, dashboard?.title]);

  useEffect(() => {
    if (dashboard && !isGuest) {
      void updateDashboardSettings(dashboard.id, { lastViewedAt: new Date().toISOString() }).catch(() => undefined);
    }
  }, [dashboard?.id, isGuest]);

  // Auto-Refresh interval
  useEffect(() => {
    const mins = dashboard?.autoRefreshMinutes ?? 0;
    if (mins <= 0) return;
    const id = window.setInterval(() => {
      void handleManualRefresh();
    }, mins * 60 * 1000);
    return () => window.clearInterval(id);
  }, [dashboard?.autoRefreshMinutes, workspaceId, dashboardId]);

  const globalFilterTree: DashboardFilterTree = dashboard?.filters ?? { combinator: "AND", groups: [] };
  const globalFilterCount = countActiveFilters(globalFilterTree);

  const filterableTasks = useMemo<FilterableTask[]>(
    () =>
      (tasks.data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        status: t.status,
        priority: t.priority,
        listId: t.listId,
        listName: t.listName,
        dueDate: t.dueDate,
        taskType: t.taskType,
      })),
    [tasks.data]
  );

  const globallyFilteredTasks = useMemo(
    () => filterableTasks.filter((t) => evaluateFilterTree(globalFilterTree, t)),
    [filterableTasks, globalFilterTree]
  );

  const drilledTasks = useMemo(() => {
    if (!drilldown) return [];
    const now = Date.now();
    return globallyFilteredTasks.filter((t) => {
      if (drilldown.cardFilterTree && !evaluateFilterTree(drilldown.cardFilterTree, t)) return false;
      if (drilldown.segmentType === "open") return t.status !== "completed";
      if (drilldown.segmentType === "completed") return t.status === "completed";
      if (drilldown.segmentType === "overdue") {
        return t.status !== "completed" && Boolean(t.dueDate) && Date.parse(t.dueDate!) < now;
      }
      if (drilldown.segmentType === "status" && drilldown.segmentValue) {
        return (t.status || "todo") === drilldown.segmentValue;
      }
      if (drilldown.segmentType === "priority" && drilldown.segmentValue) {
        return (t.priority || "none") === drilldown.segmentValue;
      }
      return true;
    });
  }, [drilldown, globallyFilteredTasks]);

  const handleManualRefresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["dashboardMetrics", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] }),
    ]);
    setLastRefreshedAt(new Date());
  };

  const addCardByKind = async (kind: string, title: string, defaultW: number, defaultH: number) => {
    if (isGuest) return;
    setError("");
    try {
      const existing = widgets.data ?? [];
      // Place cleanly side-by-side in 12-col grid (fixes stacked half-empty layout!)
      let nextX = 0;
      let nextY = 0;
      if (existing.length > 0) {
        const last = existing[existing.length - 1];
        if (last.layout.x + last.layout.w + defaultW <= 12) {
          nextX = last.layout.x + last.layout.w;
          nextY = last.layout.y;
        } else {
          nextX = 0;
          nextY = existing.reduce((maxY, w) => Math.max(maxY, w.layout.y + w.layout.h), 0);
        }
      }
      await addDashboardWidgetV2(dashboardId, kind, title, {
        x: nextX,
        y: nextY,
        w: defaultW,
        h: defaultH,
      });
      await queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] });
      setAddCardOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add card.");
    }
  };

  const handleExportVisualPdf = async () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1100;
      canvas.height = 760;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#1F2024";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(dashboard?.title || "ClickUp Dashboard", 40, 52);
      ctx.font = "13px sans-serif";
      ctx.fillStyle = "#646464";
      ctx.fillText(
        `Generated ${new Date().toLocaleString()} · ${globallyFilteredTasks.length} filtered tasks · ${(widgets.data ?? []).length} cards`,
        40,
        78
      );
      (widgets.data ?? []).slice(0, 8).forEach((w, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 40 + col * 520;
        const y = 110 + row * 150;
        ctx.strokeStyle = "#E2E8F0";
        ctx.strokeRect(x, y, 490, 130);
        ctx.fillStyle = "#1F2024";
        ctx.font = "bold 14px sans-serif";
        ctx.fillText(w.title, x + 16, y + 28);
        ctx.fillStyle = "#5F55EE";
        ctx.font = "12px sans-serif";
        ctx.fillText(`Card: ${w.kind} · Grid ${w.layout.w}x${w.layout.h}`, x + 16, y + 54);
      });
      const bytes = await canvasToVisualPdf(canvas, dashboard?.title || "Dashboard");
      const safeBytes = new Uint8Array(bytes.byteLength);
      safeBytes.set(bytes);
      const blob = new Blob([safeBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(dashboard?.title || "dashboard").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Dashboard PDF exported");
    } catch {
      setError("Could not export Dashboard PDF.");
    }
  };

  const resetLayout = async () => {
    const list = widgets.data ?? [];
    for (let i = 0; i < list.length; i++) {
      await updateDashboardWidgetV2(list[i].id, {
        layout: { x: (i % 2) * 6, y: Math.floor(i / 2) * 5, w: 6, h: 5 },
      });
    }
    await queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] });
    toast.success("Grid layout reset");
  };

  const catalogFiltered = useMemo(() => {
    const q = addCardSearch.trim().toLowerCase();
    return DASHBOARD_CARD_CATALOG.filter((c) => {
      if (q) return c.title.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q) || c.category.toLowerCase().includes(q);
      return c.category === addCardCategory;
    });
  }, [addCardCategory, addCardSearch]);

  const publicUrl =
    dashboard?.publicShareToken && typeof window !== "undefined"
      ? `${window.location.origin}/share/dashboard/${dashboard.publicShareToken}`
      : "";

  return (
    <div
      className={`flex min-h-0 flex-1 flex-col bg-cu-page text-cu-text ${
        fullScreen ? "fixed inset-0 z-50" : ""
      }`}
    >
      {/* Zero-Clipping ClickUp 4.0 Dashboard Studio Header */}
      <header className="flex min-h-[44px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            href={`/${workspaceId}/dashboards`}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Dashboards</span>
          </Link>
          <span className="text-cu-text-muted">/</span>

          {editingTitle && !isGuest ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setEditingTitle(false);
                if (titleDraft.trim() && dashboard && titleDraft.trim() !== dashboard.title) {
                  void updateDashboardSettings(dashboardId, { title: titleDraft.trim() }).then(() =>
                    queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
                  );
                }
              }}
            >
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  setEditingTitle(false);
                  if (titleDraft.trim() && dashboard && titleDraft.trim() !== dashboard.title) {
                    void updateDashboardSettings(dashboardId, { title: titleDraft.trim() }).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
                    );
                  }
                }}
                className="h-7 w-44 rounded border border-cu-accent bg-cu-page px-2 text-xs font-semibold text-cu-text focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => !isGuest && setEditingTitle(true)}
              className="max-w-[180px] truncate rounded px-1.5 py-0.5 text-sm font-semibold text-cu-text hover:bg-cu-hover"
              title="Click to rename dashboard"
            >
              {titleDraft || dashboard?.title || "Dashboard"}
            </button>
          )}

          {dashboard ? (
            <button
              type="button"
              disabled={isGuest}
              onClick={() =>
                void updateDashboardSettings(dashboardId, { isFavorite: !dashboard.isFavorite }).then(() => {
                  void queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] });
                  void queryClient.invalidateQueries({ queryKey: ["dashboardsV2", workspaceId] });
                })
              }
              className={`rounded p-1 hover:bg-cu-hover ${dashboard.isFavorite ? "text-amber-500" : "text-cu-text-muted"}`}
              aria-label="Favorite dashboard"
            >
              <Star className={`h-3.5 w-3.5 ${dashboard.isFavorite ? "fill-amber-400" : ""}`} />
            </button>
          ) : null}

          {dashboard?.isPrivate ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-cu-hover px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
              <Lock className="h-2.5 w-2.5" /> Private
            </span>
          ) : null}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Edit Mode / View Mode Pill */}
          {!isGuest ? (
            <div className="flex items-center rounded-md border border-cu-border bg-cu-page p-0.5 text-xs">
              <button
                type="button"
                data-testid="dash-mode-view"
                onClick={() => setEditMode(false)}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 font-medium ${
                  !effectiveEditMode ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                <Eye className="h-3 w-3" /> View
              </button>
              <button
                type="button"
                data-testid="dash-mode-edit"
                onClick={() => setEditMode(true)}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 font-medium ${
                  effectiveEditMode ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                <Edit3 className="h-3 w-3" /> Edit
              </button>
            </div>
          ) : (
            <span className="rounded-md bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              View Only
            </span>
          )}

          {/* Nested AND/OR Dashboard Filters */}
          <button
            type="button"
            data-testid="dash-filters-btn"
            onClick={() => setFilterOpen(true)}
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium ${
              globalFilterCount > 0
                ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                : "border-cu-border bg-cu-page text-cu-text hover:bg-cu-hover"
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filters</span>
            {globalFilterCount > 0 ? (
              <span data-testid="dash-filters-badge" className="rounded-full bg-cu-accent px-1.5 text-[10px] font-bold text-white">
                {globalFilterCount}
              </span>
            ) : null}
          </button>

          {/* Refresh & Auto-Refresh */}
          <div className="flex items-center rounded-md border border-cu-border bg-cu-page">
            <button
              type="button"
              title={`Refresh now (Updated ${lastRefreshedAt.toLocaleTimeString()})`}
              onClick={() => void handleManualRefresh()}
              className="inline-flex h-7 w-7 items-center justify-center text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <select
              aria-label="Auto-refresh interval"
              disabled={isGuest}
              value={dashboard?.autoRefreshMinutes ?? 0}
              onChange={(e) => {
                const mins = Number(e.target.value);
                void updateDashboardSettings(dashboardId, { autoRefreshMinutes: mins }).then(() =>
                  queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
                );
              }}
              className="h-7 border-l border-cu-border bg-transparent px-1.5 text-[11px] text-cu-text-secondary focus:outline-none"
            >
              <option value={0}>Auto: Off</option>
              <option value={5}>5m</option>
              <option value={15}>15m</option>
              <option value={30}>30m</option>
              <option value={60}>1h</option>
            </select>
          </div>

          {/* Full Screen / TV Mode */}
          <button
            type="button"
            title={fullScreen ? "Exit TV Mode" : "Full Screen / TV Mode"}
            onClick={() => setFullScreen((v) => !v)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            {fullScreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
          </button>

          {/* + Add Card */}
          {effectiveEditMode ? (
            <button
              type="button"
              data-testid="add-card"
              onClick={() => setAddCardOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" /> Add card
            </button>
          ) : null}

          {/* Share */}
          {!isGuest ? (
            <div className="relative">
              <button
                type="button"
                data-testid="dash-share-btn"
                onClick={() => setShareOpen((v) => !v)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Share</span>
              </button>
              {shareOpen && dashboard ? (
                <div className="absolute right-0 top-full z-50 mt-1.5 w-80 max-w-[92vw] rounded-xl border border-cu-border bg-cu-elevated p-3.5 text-xs shadow-cu-5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="font-semibold text-cu-text">Share Dashboard</span>
                    <button type="button" onClick={() => setShareOpen(false)} className="text-cu-text-muted">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mb-3 rounded-lg border border-cu-border bg-cu-page p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-medium text-cu-text">
                        <Globe className="h-3.5 w-3.5 text-cu-accent-text" /> Public read-only link
                      </span>
                      <input
                        type="checkbox"
                        checked={dashboard.publicShareEnabled}
                        onChange={(e) => {
                          void toggleDashboardPublicShare(dashboardId, e.target.checked).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
                          );
                        }}
                      />
                    </div>
                    {dashboard.publicShareEnabled && publicUrl ? (
                      <div className="mt-2 flex items-center gap-1">
                        <input readOnly value={publicUrl} className="h-7 flex-1 truncate rounded border border-cu-border bg-cu-surface px-2 text-[11px]" />
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(publicUrl);
                            toast.success("Public dashboard link copied");
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded bg-cu-accent px-2 text-[11px] text-white"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <label className="mb-2 flex items-center justify-between rounded-lg border border-cu-border bg-cu-page px-2.5 py-2">
                    <span className="font-medium text-cu-text">Private Dashboard</span>
                    <input
                      type="checkbox"
                      checked={dashboard.isPrivate}
                      onChange={(e) =>
                        void updateDashboardSettings(dashboardId, { isPrivate: e.target.checked }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
                        )
                      }
                    />
                  </label>
                  {dashboard.isPrivate ? (
                    <form
                      className="flex gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!grantUserId) return;
                        void grantDashboardAccess(dashboardId, grantUserId).then(() => {
                          toast.success("Member granted access");
                          setGrantUserId("");
                          return queryClient.invalidateQueries({ queryKey: ["dashboardAccess", dashboardId] });
                        });
                      }}
                    >
                      <select
                        value={grantUserId}
                        onChange={(e) => setGrantUserId(e.target.value)}
                        className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                      >
                        <option value="">Share with member…</option>
                        {(profiles.data ?? [])
                          .filter((m) => m.id !== dashboard.createdBy && !(access.data ?? []).includes(m.id))
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.signUpFullName || m.signUpEmail}
                            </option>
                          ))}
                      </select>
                      <button type="submit" className="h-8 rounded-md bg-cu-accent px-3 font-semibold text-white">
                        Share
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* (...) Dashboard Settings Menu */}
          {!isGuest ? (
            <div className="relative">
              <button
                type="button"
                aria-label="Dashboard settings"
                onClick={() => setSettingsMenuOpen((v) => !v)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {settingsMenuOpen ? (
                <div className="absolute right-0 top-full z-50 mt-1 w-52 rounded-xl border border-cu-border bg-cu-elevated p-1 text-xs shadow-cu-5">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      void duplicateDashboardV2(dashboardId).then((copyId) => {
                        toast.success("Dashboard duplicated");
                        router.push(`/${workspaceId}/dashboards/${copyId}`);
                      });
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
                  >
                    <CopyPlus className="h-3.5 w-3.5" /> Duplicate Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      void handleExportVisualPdf();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
                  >
                    <FileDown className="h-3.5 w-3.5" /> Export Visual PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      setScheduleOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
                  >
                    <CalendarClock className="h-3.5 w-3.5" /> Schedule Email Report
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      void resetLayout();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset Grid Layout
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      void deleteDashboard(dashboardId).then(() => router.push(`/${workspaceId}/dashboards`));
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded border-t border-cu-border px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Dashboard
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      {error ? (
        <div role="alert" className="border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {/* Main Freeform Canvas */}
      <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-cu-text-muted">
          <span>
            Showing <strong className="text-cu-text">{globallyFilteredTasks.length}</strong> of {filterableTasks.length} workspace task(s)
            {globalFilterCount > 0 ? ` · ${globalFilterCount} active filter(s)` : ""}
          </span>
          <span>Last updated {lastRefreshedAt.toLocaleTimeString()}</span>
        </div>

        {(widgets.data ?? []).length === 0 ? (
          <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-10 text-center text-xs text-cu-text-muted">
            No cards yet. Click <strong>+ Add card</strong> to browse all {DASHBOARD_CARD_CATALOG.length} ClickUp Dashboard cards.
          </div>
        ) : (
          <DashboardGrid
            editMode={effectiveEditMode}
            widgets={widgets.data ?? []}
            metrics={
              metrics.data ?? {
                total: globallyFilteredTasks.length,
                open: globallyFilteredTasks.filter((t) => t.status !== "completed").length,
                completed: globallyFilteredTasks.filter((t) => t.status === "completed").length,
                overdue: 0,
                by_status: [],
                by_priority: [],
                by_assignee: [],
                created_series: [],
                time_tracked_minutes: 0,
                billable_amount: 0,
                time_by_user: [],
                sprint_velocity: [],
              }
            }
            tasks={globallyFilteredTasks}
            activity={activity.data ?? []}
            activeDrilldown={drilldown}
            onSelectDrilldown={(next) => setDrilldown(next)}
            onPersistLayout={(widgetId, layout) => {
              void updateDashboardWidgetV2(widgetId, { layout })
                .then(() => queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] }))
                .catch((c) => setError(c instanceof Error ? c.message : "Could not save card layout."));
            }}
            onRenameWidget={(widgetId, title) => {
              void updateDashboardWidgetV2(widgetId, { title })
                .then(() => queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] }))
                .catch((c) => setError(c instanceof Error ? c.message : "Could not rename card."));
            }}
            onUpdateWidgetConfig={(widgetId, config) => {
              void updateDashboardWidgetV2(widgetId, { config })
                .then(() => queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] }))
                .catch((c) => setError(c instanceof Error ? c.message : "Could not update card config."));
            }}
            onDuplicateWidget={(w) => {
              void addCardByKind(w.kind, `${w.title} (Copy)`, w.layout.w, w.layout.h);
            }}
            onDeleteWidget={(widgetId) => {
              void deleteDashboardWidgetV2(widgetId)
                .then(() => {
                  if (drilldown?.widgetId === widgetId) setDrilldown(null);
                  return queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] });
                })
                .catch((c) => setError(c instanceof Error ? c.message : "Could not delete card."));
            }}
            onOpenCardFilter={(w) => setCardFilterTarget(w)}
          />
        )}
      </div>

      {/* Categorized "+ Add Card" Modal */}
      {addCardOpen ? (
        <div
          data-testid="add-card-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setAddCardOpen(false)}
        >
          <div
            className="flex h-[78vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-cu-border bg-cu-elevated text-xs shadow-cu-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Left Categories Sidebar */}
            <aside className="w-48 shrink-0 border-r border-cu-border bg-cu-surface p-3">
              <div className="mb-2 text-xs font-semibold text-cu-text">Card Categories</div>
              <div className="space-y-0.5">
                {DASHBOARD_CARD_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setAddCardCategory(cat);
                      setAddCardSearch("");
                    }}
                    className={`block w-full rounded-md px-2.5 py-1.5 text-left text-xs ${
                      addCardCategory === cat && !addCardSearch
                        ? "bg-cu-accent-soft font-semibold text-cu-accent-text"
                        : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </aside>

            {/* Right Search + Card Tiles */}
            <div className="flex flex-1 flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-cu-border px-4 py-3">
                <div className="flex h-8 flex-1 items-center gap-1.5 rounded-md border border-cu-border bg-cu-page px-2.5">
                  <Search className="h-3.5 w-3.5 text-cu-text-muted" />
                  <input
                    autoFocus
                    value={addCardSearch}
                    onChange={(e) => setAddCardSearch(e.target.value)}
                    placeholder="Search 30+ cards (Bar, Pie, AI StandUp, Velocity, Time…)"
                    className="w-full bg-transparent text-xs text-cu-text focus:outline-none"
                  />
                </div>
                <button type="button" onClick={() => setAddCardOpen(false)} className="rounded p-1 text-cu-text-muted hover:text-cu-text">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid flex-1 grid-cols-1 gap-2.5 overflow-y-auto p-4 sm:grid-cols-2 custom-scrollbar">
                {catalogFiltered.map((card) => (
                  <button
                    key={card.kind}
                    type="button"
                    data-testid={`add-card-option-${card.kind}`}
                    onClick={() => void addCardByKind(card.kind, card.title, card.defaultW, card.defaultH)}
                    className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-3 text-left transition-all hover:border-cu-accent hover:shadow-cu-2"
                  >
                    <div>
                      <span className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                        {card.category}
                      </span>
                      <div className="mt-1.5 text-xs font-semibold text-cu-text">{card.title}</div>
                      <p className="mt-0.5 text-[11px] text-cu-text-muted">{card.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Global Mixed/Nested Dashboard Filter Modal */}
      {filterOpen ? (
        <DashboardFilterBuilder
          title="Dashboard Filters (Mixed AND / OR)"
          initialTree={globalFilterTree}
          people={(profiles.data ?? []).map((p) => ({ id: p.id, name: p.signUpFullName || p.signUpEmail || "Member" }))}
          savedTemplates={filterTemplates.data ?? []}
          onApply={(nextTree) => {
            void updateDashboardSettings(dashboardId, { filters: nextTree }).then(() =>
              queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] })
            );
          }}
          onSaveTemplate={async (name, tree) => {
            await saveFilterTemplate(workspaceId, name, tree);
            await queryClient.invalidateQueries({ queryKey: ["dashFilterTemplates", workspaceId] });
            toast.success(`Saved filter template "${name}"`);
          }}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}

      {/* Per-Card Mixed Filter Modal */}
      {cardFilterTarget ? (
        <DashboardFilterBuilder
          title={`Card Filters — ${cardFilterTarget.title}`}
          initialTree={normalizeFilterTree(cardFilterTarget.config.filters)}
          people={(profiles.data ?? []).map((p) => ({ id: p.id, name: p.signUpFullName || p.signUpEmail || "Member" }))}
          savedTemplates={filterTemplates.data ?? []}
          onApply={(nextTree) => {
            void updateDashboardWidgetV2(cardFilterTarget.id, {
              config: { ...cardFilterTarget.config, filters: nextTree },
            }).then(() => queryClient.invalidateQueries({ queryKey: ["widgetsV2", dashboardId] }));
          }}
          onClose={() => setCardFilterTarget(null)}
        />
      ) : null}

      {/* Schedule Email Report Modal */}
      {scheduleOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={() => setScheduleOpen(false)}>
          <form
            className="w-full max-w-sm space-y-3 rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void updateDashboardSettings(dashboardId, {
                emailSchedule: { enabled: true, cadence: schedCadence, recipients: schedRecipients },
              }).then(() => {
                setScheduleOpen(false);
                toast.success("Scheduled email report saved");
                return queryClient.invalidateQueries({ queryKey: ["dashboardV2", dashboardId] });
              });
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cu-text">Schedule Email Report</h3>
              <button type="button" onClick={() => setScheduleOpen(false)} className="text-cu-text-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Cadence</label>
              <select
                value={schedCadence}
                onChange={(e) => setSchedCadence(e.target.value as typeof schedCadence)}
                className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly (Mondays 9:00 AM)</option>
                <option value="monthly">Monthly (1st of month)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Recipients (comma-separated emails)</label>
              <input
                required
                value={schedRecipients}
                onChange={(e) => setSchedRecipients(e.target.value)}
                placeholder="exec@company.com, team@company.com"
                className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setScheduleOpen(false)} className="h-8 rounded-md border border-cu-border px-3">Cancel</button>
              <button type="submit" className="h-8 rounded-md bg-cu-accent px-3.5 font-semibold text-white">Save Schedule</button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Interactive Chart Segment Drill-Down Modal */}
      {drilldown ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setDrilldown(null)}
        >
          <section
            data-testid="dashboard-tasks"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-elevated shadow-cu-5"
          >
            <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-cu-text">Drill-down: {drilldown.widgetTitle}</h3>
                <p className="text-[11px] text-cu-text-muted">Showing {drilledTasks.length} matching task(s)</p>
              </div>
              <button
                type="button"
                aria-label="Close drill-down"
                className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                onClick={() => setDrilldown(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
              {drilledTasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-cu-text-muted">No tasks matched this chart segment.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-cu-border text-[11px] uppercase text-cu-text-muted">
                    <tr>
                      <th className="pb-2">Task</th>
                      <th className="pb-2">Status</th>
                      <th className="pb-2">Priority</th>
                      <th className="pb-2">Due Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cu-border">
                    {drilledTasks.map((task) => (
                      <tr key={task.id} className="hover:bg-cu-hover/50">
                        <td className="py-2 pr-2">
                          <Link
                            href={`/t/${task.id}`}
                            className="font-medium text-cu-text hover:text-cu-accent-text hover:underline"
                          >
                            {task.name}
                          </Link>
                        </td>
                        <td className="py-2 pr-2">
                          <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[11px] text-cu-text-secondary">
                            {statusLabel(task.status)}
                          </span>
                        </td>
                        <td className="py-2 pr-2 capitalize text-cu-text-secondary">{task.priority || "—"}</td>
                        <td className="py-2 text-cu-text-muted">
                          {task.dueDate ? new Date(task.dueDate).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
