"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Check,
  Copy,
  CopyPlus,
  FolderOpen,
  GripVertical,
  LayoutDashboard,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { getMembershipsForWorkspace, listWorkspaceProfiles } from "@/lib/supabase/data";
import { deleteDashboard, listWorkspaceSpaces } from "@/lib/supabase/phase5";
import {
  DASHBOARD_TEMPLATES,
  createDashboardFromTemplate,
  duplicateDashboardV2,
  listDashboardsV2,
  updateDashboardSettings,
  type DashboardRecordV2,
  type DashboardTemplateId,
} from "@/lib/supabase/dashboardsV2";

type FilterId = "all" | "mine" | "shared" | "private" | "favorites" | "recents";
type SortCol = "title" | "lastViewedAt" | "updatedAt" | "createdAt";
type OptionalColId = "location" | "dateViewed" | "dateUpdated" | "dateCreated" | "sharing";

const DEFAULT_COL_ORDER: OptionalColId[] = ["location", "dateViewed", "dateUpdated", "dateCreated", "sharing"];
const COL_LABELS: Record<OptionalColId, string> = {
  location: "Location",
  dateViewed: "Date viewed",
  dateUpdated: "Date updated",
  dateCreated: "Date created",
  sharing: "Sharing / Owner",
};

const STORAGE_COLS_KEY = "cu_dashboards_table_cols_v1";

function relativeTime(iso: string): string {
  if (!iso) return "Just now";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diff / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function DashboardsHubPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { userId } = useCurrentAuthUser();

  const urlFilter = (searchParams.get("filter") as FilterId | null) ?? "all";
  const [localFilter, setLocalFilter] = useState<FilterId | null>(null);
  const filter = localFilter ?? urlFilter;

  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [sortCol, setSortCol] = useState<SortCol>("updatedAt");
  const [sortAsc, setSortAsc] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [colOrder, setColOrder] = useState<OptionalColId[]>(DEFAULT_COL_ORDER);
  const [hiddenCols, setHiddenCols] = useState<Record<OptionalColId, boolean>>({
    location: false,
    dateViewed: false,
    dateUpdated: false,
    dateCreated: false,
    sharing: false,
  });
  const [dragCol, setDragCol] = useState<OptionalColId | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_COLS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { order?: OptionalColId[]; hidden?: Record<OptionalColId, boolean> };
        if (Array.isArray(parsed.order) && parsed.order.length === DEFAULT_COL_ORDER.length) {
          setColOrder(parsed.order);
        }
        if (parsed.hidden) setHiddenCols((prev) => ({ ...prev, ...parsed.hidden }));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistCols = (nextOrder: OptionalColId[], nextHidden: Record<OptionalColId, boolean>) => {
    setColOrder(nextOrder);
    setHiddenCols(nextHidden);
    try {
      localStorage.setItem(STORAGE_COLS_KEY, JSON.stringify({ order: nextOrder, hidden: nextHidden }));
    } catch {
      // ignore
    }
  };

  const dashboards = useQuery({
    queryKey: ["dashboardsV2", workspaceId],
    queryFn: () => listDashboardsV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["workspaceMembers", workspaceId],
    queryFn: () => getMembershipsForWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["dashHubPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spaces = useQuery({
    queryKey: ["dashHubSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const myMembership = (members.data ?? []).find((m) => m.userId === userId);
  const myRole = String(myMembership?.role ?? "").toUpperCase();
  const isGuest = !myMembership || myRole === "GUEST";

  const profileMap = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || "Owner"])),
    [people.data]
  );
  const spaceMap = useMemo(
    () => new Map((spaces.data ?? []).map((s) => [s.id, s.name])),
    [spaces.data]
  );

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = (dashboards.data ?? []).filter((d) => {
      if (filter === "mine" && d.createdBy !== userId) return false;
      if (filter === "shared" && d.createdBy === userId && d.isPrivate) return false;
      if (filter === "private" && !d.isPrivate) return false;
      if (filter === "favorites" && !d.isFavorite) return false;
      if (query && !d.title.toLowerCase().includes(query)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const av = String(a[sortCol] ?? "");
      const bv = String(b[sortCol] ?? "");
      const cmp = av.localeCompare(bv);
      return sortAsc ? cmp : -cmp;
    });
  }, [dashboards.data, filter, search, userId, sortCol, sortAsc]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["dashboardsV2", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["dashboards", workspaceId] }),
    ]);

  const createFromTemplate = (templateId: DashboardTemplateId, customTitle?: string) => {
    if (!workspaceId || pending || isGuest) return;
    setPending(true);
    setError("");
    void createDashboardFromTemplate(workspaceId, templateId, customTitle)
      .then((id) => {
        void refresh();
        router.push(`/${workspaceId}/dashboards/${id}`);
      })
      .catch((caught) => {
        setPending(false);
        setError(caught instanceof Error ? caught.message : "Could not create dashboard.");
      });
  };

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortAsc((v) => !v);
    else {
      setSortCol(col);
      setSortAsc(col === "title");
    }
  };

  const saveRename = async (d: DashboardRecordV2) => {
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      await updateDashboardSettings(d.id, { title: renameDraft.trim() });
      setRenamingId(null);
      await refresh();
    } catch (c) {
      setError(c instanceof Error ? c.message : "Could not rename dashboard.");
    }
  };

  const activeOptionalCols = colOrder.filter((c) => !hiddenCols[c]);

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
            { label: "Dashboards" },
          ]}
        />
      </WidgetHeader>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-cu-text">Dashboards</h1>
            <p className="mt-0.5 text-xs text-cu-text-muted">
              Real-time executive reporting, sprint velocity, billable time tracking, and ClickUp Brain AI cards.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-8 w-52 items-center gap-1.5 rounded-md border border-cu-border bg-cu-page px-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search dashboards..."
                aria-label="Search dashboards"
                data-testid="dashboards-search"
                className="w-full min-w-0 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
              />
            </div>
            {!isGuest ? (
              <button
                type="button"
                data-testid="new-dashboard"
                disabled={pending || !workspaceId}
                onClick={() => createFromTemplate("simple", search.trim() || "New Dashboard")}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> New Dashboard
              </button>
            ) : (
              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                View-only Guest
              </span>
            )}
          </div>
        </div>

        {error ? (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </div>
        ) : null}

        {/* ClickUp 4.0 Templates Gallery Strip */}
        {!isGuest ? (
          <section className="rounded-xl border border-cu-border bg-cu-surface/60 p-3" data-testid="dash-templates-gallery">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cu-text">
                <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" /> Start with a Dashboard Template
              </span>
              <span className="text-[11px] text-cu-text-muted">{DASHBOARD_TEMPLATES.length} templates</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {DASHBOARD_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`dash-template-${tpl.id}`}
                  disabled={pending}
                  onClick={() => createFromTemplate(tpl.id)}
                  className="group flex flex-col justify-between rounded-lg border border-cu-border bg-cu-page p-2.5 text-left transition-all hover:border-cu-accent hover:shadow-cu-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      style={{ backgroundColor: tpl.accent }}
                    >
                      {tpl.category}
                    </span>
                    <Plus className="h-3.5 w-3.5 text-cu-text-muted opacity-0 group-hover:opacity-100" />
                  </div>
                  <div className="mt-2 text-xs font-semibold text-cu-text">{tpl.title}</div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-cu-text-muted">{tpl.description}</p>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "All Dashboards"],
              ["mine", "Created by me"],
              ["shared", "Shared with me"],
              ["private", "Private"],
              ["favorites", "Favorites"],
            ] as [FilterId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLocalFilter(id)}
              className={`h-7 rounded-full px-3 text-xs font-medium transition-colors ${
                filter === id
                  ? "bg-cu-accent text-white"
                  : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Customizable, Sortable Dashboards Table */}
        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface/50 p-10 text-center">
            <LayoutDashboard className="mx-auto h-7 w-7 text-cu-text-muted" />
            <h2 className="mt-2 text-sm font-semibold text-cu-text">No dashboards found</h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-cu-text-muted">
              Pick a template above or create a custom dashboard to visualize tasks, sprints, and tracked time.
            </p>
          </div>
        ) : (
          <div className="overflow-visible rounded-xl border border-cu-border bg-cu-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="dash-hub-table">
                <thead className="border-b border-cu-border bg-cu-page text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">
                  <tr>
                    <th className="px-3 py-2.5">
                      <button type="button" onClick={() => toggleSort("title")} className="inline-flex items-center gap-1 hover:text-cu-text">
                        Name <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    {activeOptionalCols.map((colId) => (
                      <th
                        key={colId}
                        draggable
                        onDragStart={() => setDragCol(colId)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (!dragCol || dragCol === colId) return;
                          const next = [...colOrder];
                          const from = next.indexOf(dragCol);
                          const to = next.indexOf(colId);
                          if (from < 0 || to < 0) return;
                          const [moved] = next.splice(from, 1);
                          next.splice(to, 0, moved);
                          persistCols(next, hiddenCols);
                          setDragCol(null);
                        }}
                        className="cursor-grab px-3 py-2.5 active:cursor-grabbing"
                      >
                        <div className="inline-flex items-center gap-1">
                          <GripVertical className="h-3 w-3 opacity-40" />
                          {colId === "dateViewed" ? (
                            <button type="button" onClick={() => toggleSort("lastViewedAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                              Date viewed <ArrowUpDown className="h-3 w-3" />
                            </button>
                          ) : colId === "dateUpdated" ? (
                            <button type="button" onClick={() => toggleSort("updatedAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                              Date updated <ArrowUpDown className="h-3 w-3" />
                            </button>
                          ) : colId === "dateCreated" ? (
                            <button type="button" onClick={() => toggleSort("createdAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                              Date created <ArrowUpDown className="h-3 w-3" />
                            </button>
                          ) : (
                            <span>{COL_LABELS[colId]}</span>
                          )}
                        </div>
                      </th>
                    ))}
                    <th className="relative px-3 py-2.5 text-right">
                      <button
                        type="button"
                        data-testid="dash-cols-toggle"
                        aria-label="Show or hide columns"
                        onClick={() => setColsOpen((v) => !v)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      {colsOpen ? (
                        <div className="absolute right-3 top-9 z-30 w-44 rounded-lg border border-cu-border bg-cu-elevated p-2 text-left shadow-cu-4">
                          {DEFAULT_COL_ORDER.map((colId) => (
                            <label
                              key={colId}
                              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs font-normal normal-case text-cu-text hover:bg-cu-hover"
                            >
                              <input
                                type="checkbox"
                                data-testid={`dash-col-check-${colId}`}
                                checked={!hiddenCols[colId]}
                                onChange={(e) => {
                                  const nextHidden = { ...hiddenCols, [colId]: !e.target.checked };
                                  persistCols(colOrder, nextHidden);
                                }}
                              />
                              {COL_LABELS[colId]}
                            </label>
                          ))}
                        </div>
                      ) : null}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cu-border">
                  {visible.map((d) => (
                    <tr key={d.id} data-testid="dash-row" className="group hover:bg-cu-hover/50">
                      <td className="px-3 py-2.5">
                        {renamingId === d.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void saveRename(d);
                                if (e.key === "Escape") setRenamingId(null);
                              }}
                              className="h-7 w-44 rounded border border-cu-accent bg-cu-page px-2 text-xs text-cu-text"
                            />
                            <button type="button" onClick={() => void saveRename(d)} className="inline-flex h-7 w-7 items-center justify-center rounded bg-cu-accent text-white">
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" onClick={() => setRenamingId(null)} className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border text-cu-text-muted">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isGuest}
                              onClick={() => void updateDashboardSettings(d.id, { isFavorite: !d.isFavorite }).then(refresh)}
                              className={d.isFavorite ? "text-amber-500" : "text-cu-text-muted opacity-40 hover:opacity-100"}
                              aria-label="Toggle favorite"
                            >
                              <Star className={`h-3.5 w-3.5 ${d.isFavorite ? "fill-amber-400" : ""}`} />
                            </button>
                            <Link
                              href={`/${workspaceId}/dashboards/${d.id}`}
                              className="font-semibold text-cu-text hover:text-cu-accent-text hover:underline"
                            >
                              {d.title}
                            </Link>
                          </div>
                        )}
                      </td>

                      {activeOptionalCols.map((colId) => {
                        if (colId === "location") {
                          return (
                            <td key={colId} className="px-3 py-2.5 text-cu-text-secondary">
                              {d.spaceId ? spaceMap.get(d.spaceId) ?? "Space" : "Dashboards Hub"}
                            </td>
                          );
                        }
                        if (colId === "dateViewed") {
                          return (
                            <td key={colId} className="px-3 py-2.5 text-cu-text-muted" title={d.lastViewedAt ? new Date(d.lastViewedAt).toLocaleString() : ""}>
                              {relativeTime(d.lastViewedAt)}
                            </td>
                          );
                        }
                        if (colId === "dateUpdated") {
                          return (
                            <td key={colId} className="px-3 py-2.5 text-cu-text-muted" title={d.updatedAt ? new Date(d.updatedAt).toLocaleString() : ""}>
                              {relativeTime(d.updatedAt)}
                            </td>
                          );
                        }
                        if (colId === "dateCreated") {
                          return (
                            <td key={colId} className="px-3 py-2.5 text-cu-text-muted" title={d.createdAt ? new Date(d.createdAt).toLocaleString() : ""}>
                              {relativeTime(d.createdAt)}
                            </td>
                          );
                        }
                        return (
                          <td key={colId} className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary">
                              {d.isPrivate ? <Lock className="h-2.5 w-2.5" /> : <Users className="h-2.5 w-2.5" />}
                              {d.isPrivate ? "Private" : "Workspace"} · {profileMap.get(d.createdBy) ?? "Owner"}
                            </span>
                          </td>
                        );
                      })}

                      <td className="relative px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Copy link"
                            onClick={() => {
                              void navigator.clipboard?.writeText(`${window.location.origin}/${workspaceId}/dashboards/${d.id}`);
                              toast.success("Dashboard link copied");
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted opacity-0 hover:bg-cu-hover hover:text-cu-text group-hover:opacity-100"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                          {!isGuest ? (
                            <>
                              <button
                                type="button"
                                title="Rename"
                                onClick={() => {
                                  setRenamingId(d.id);
                                  setRenameDraft(d.title);
                                }}
                                className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Dashboard actions"
                                onClick={() => setMenuId(menuId === d.id ? null : d.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : null}
                        </div>

                        {menuId === d.id && !isGuest ? (
                          <div className="absolute right-3 top-10 z-30 w-48 rounded-lg border border-cu-border bg-cu-elevated p-1 text-left shadow-cu-4">
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => {
                                setMenuId(null);
                                void navigator.clipboard?.writeText(`${window.location.origin}/${workspaceId}/dashboards/${d.id}`);
                                toast.success("Link copied");
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" /> Copy link
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => {
                                setMenuId(null);
                                void duplicateDashboardV2(d.id).then(() => {
                                  toast.success("Dashboard duplicated");
                                  return refresh();
                                });
                              }}
                            >
                              <CopyPlus className="h-3.5 w-3.5" /> Duplicate
                            </button>
                            {(spaces.data ?? []).length > 0 ? (
                              <div className="mt-1 border-t border-cu-border px-2 py-1">
                                <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-cu-text-muted">
                                  <FolderOpen className="h-3 w-3" /> Move to Space
                                </div>
                                <select
                                  className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
                                  value={d.spaceId ?? ""}
                                  onChange={(e) => {
                                    setMenuId(null);
                                    void updateDashboardSettings(d.id, { spaceId: e.target.value || null }).then(refresh);
                                  }}
                                >
                                  <option value="">Dashboards Hub</option>
                                  {(spaces.data ?? []).map((sp) => (
                                    <option key={sp.id} value={sp.id}>{sp.name}</option>
                                  ))}
                                </select>
                              </div>
                            ) : null}
                            <button
                              type="button"
                              className="mt-1 flex w-full items-center gap-2 rounded border-t border-cu-border px-2 py-1.5 text-xs text-red-500 hover:bg-red-500/10"
                              onClick={() => {
                                setMenuId(null);
                                void deleteDashboard(d.id).then(() => {
                                  toast.success("Dashboard deleted");
                                  return refresh();
                                });
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
