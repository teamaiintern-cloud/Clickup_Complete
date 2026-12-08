"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  FolderOpen,
  LayoutGrid,
  Link2,
  List as ListIcon,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Share2,
  Shield,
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
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { listWorkspaceSpaces } from "@/lib/supabase/phase5";
import { WHITEBOARD_TEMPLATES, type WhiteboardTemplateId } from "@/lib/whiteboards/canvas";
import {
  createWhiteboard,
  deleteWhiteboard,
  duplicateWhiteboard,
  listWhiteboards,
  updateWhiteboard,
  type WhiteboardRecord,
} from "@/lib/supabase/whiteboards";

type FilterId = "all" | "mine" | "shared" | "private" | "favorites" | "recents";
type SortCol = "title" | "lastViewedAt" | "updatedAt" | "createdAt";
type OptionalCol = "location" | "dateViewed" | "dateUpdated" | "dateCreated" | "sharing";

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

export default function WhiteboardsHubPage() {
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

  const [title, setTitle] = useState("");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [templatesExpanded, setTemplatesExpanded] = useState(true);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [menuBoardId, setMenuBoardId] = useState<string | null>(null);
  const [sortCol, setSortCol] = useState<SortCol>("updatedAt");
  const [sortAsc, setSortAsc] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<OptionalCol, boolean>>({
    location: true,
    dateViewed: true,
    dateUpdated: true,
    dateCreated: true,
    sharing: true,
  });

  const boardsQuery = useQuery({
    queryKey: ["whiteboards", workspaceId],
    queryFn: () => listWhiteboards(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const peopleQuery = useQuery({
    queryKey: ["whiteboardHubPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spacesQuery = useQuery({
    queryKey: ["whiteboardHubSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const profileMap = useMemo(
    () => new Map((peopleQuery.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || "Member"])),
    [peopleQuery.data]
  );
  const spaceMap = useMemo(
    () => new Map((spacesQuery.data ?? []).map((s) => [s.id, s.name])),
    [spacesQuery.data]
  );

  const refreshBoards = () => queryClient.invalidateQueries({ queryKey: ["whiteboards", workspaceId] });

  const handleCreate = async (templateId?: WhiteboardTemplateId, customTitle?: string) => {
    if (!workspaceId) {
      setError("Choose a workspace before creating a whiteboard.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const boardTitle =
        customTitle?.trim() ||
        title.trim() ||
        (templateId
          ? WHITEBOARD_TEMPLATES.find((t) => t.id === templateId)?.title || "Whiteboard"
          : "Untitled Whiteboard");
      const created = await createWhiteboard(workspaceId, boardTitle, {
        visibility: "private",
        templateId,
      });
      setTitle("");
      void refreshBoards();
      router.push(`/${workspaceId}/whiteboards/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create whiteboard.");
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    void handleCreate();
  };

  const visibleBoards = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = (boardsQuery.data ?? []).filter((board) => {
      if (filter === "mine" && board.createdBy !== userId) return false;
      if (filter === "shared" && board.createdBy === userId && board.visibility === "private") return false;
      if (filter === "private" && board.visibility !== "private") return false;
      if (filter === "favorites" && !board.isFavorite) return false;
      if (needle && !board.title.toLowerCase().includes(needle)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const av = String(a[sortCol] ?? "");
      const bv = String(b[sortCol] ?? "");
      const cmp = av.localeCompare(bv);
      return sortAsc ? cmp : -cmp;
    });
  }, [boardsQuery.data, filter, search, userId, sortCol, sortAsc]);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortAsc((v) => !v);
    else {
      setSortCol(col);
      setSortAsc(col === "title");
    }
  };

  const saveRename = async (board: WhiteboardRecord) => {
    const nextTitle = renameDraft.trim();
    if (!nextTitle) {
      setRenamingId(null);
      return;
    }
    try {
      await updateWhiteboard(board.id, { title: nextTitle });
      setRenamingId(null);
      await refreshBoards();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not rename whiteboard.");
    }
  };

  const handleDelete = async (board: WhiteboardRecord) => {
    setError("");
    setMenuBoardId(null);
    try {
      await deleteWhiteboard(board.id);
      await refreshBoards();
      toast.success("Whiteboard deleted");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete whiteboard.");
    }
  };

  const copyBoardLink = (boardId: string) => {
    const url = `${window.location.origin}/${workspaceId}/whiteboards/${boardId}`;
    void navigator.clipboard?.writeText(url);
    toast.success("Whiteboard link copied");
  };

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
            { label: "Whiteboards" },
          ]}
        />
      </WidgetHeader>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Hub Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-cu-text">Whiteboards</h1>
            <p className="mt-0.5 text-xs text-cu-text-muted">
              Collaborate visually on an infinite canvas with templates, smart connectors, frames, and live ClickUp cards.
            </p>
          </div>

          <form onSubmit={handleCreateSubmit} className="flex flex-wrap items-center gap-2">
            <input
              data-testid="wb-new-title"
              aria-label="New whiteboard title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Whiteboard title..."
              className="h-8 w-44 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
            <button
              type="submit"
              data-testid="wb-create"
              disabled={creating}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-cu-accent-hover disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? "Creating..." : "New Whiteboard"}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                data-testid="wb-templates-open"
                onClick={() => setTemplateMenuOpen((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text transition-colors hover:bg-cu-hover"
              >
                <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" />
                <span>Templates</span>
                <ChevronDown className="h-3.5 w-3.5 text-cu-text-muted" />
              </button>
              {templateMenuOpen ? (
                <div className="absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border border-cu-border bg-cu-elevated p-1.5 shadow-cu-4">
                  {WHITEBOARD_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      data-testid={`wb-template-${tpl.id}`}
                      onClick={() => {
                        setTemplateMenuOpen(false);
                        void handleCreate(tpl.id, title.trim() || tpl.title);
                      }}
                      className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-cu-hover"
                    >
                      <span className="text-xs font-semibold text-cu-text">{tpl.title}</span>
                      <span className="text-[11px] text-cu-text-muted">{tpl.description}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </form>
        </div>

        {error ? (
          <div
            data-testid="wb-error"
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        {/* Collapsible Templates Gallery Strip */}
        <section className="rounded-xl border border-cu-border bg-cu-surface/60 p-3" data-testid="wb-templates-gallery">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setTemplatesExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-cu-text hover:text-cu-accent-text"
            >
              <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" />
              <span>Start from a ClickUp Whiteboard Template</span>
              {templatesExpanded ? <ChevronUp className="h-3.5 w-3.5 text-cu-text-muted" /> : <ChevronDown className="h-3.5 w-3.5 text-cu-text-muted" />}
            </button>
            <span className="text-[11px] text-cu-text-muted">{WHITEBOARD_TEMPLATES.length} templates</span>
          </div>
          {templatesExpanded ? (
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {WHITEBOARD_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`wb-gallery-${tpl.id}`}
                  disabled={creating}
                  onClick={() => void handleCreate(tpl.id, tpl.title)}
                  className="group flex flex-col justify-between rounded-lg border border-cu-border bg-cu-page p-2.5 text-left transition-all hover:border-cu-accent hover:shadow-cu-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      style={{ backgroundColor: tpl.accent }}
                    >
                      {tpl.category}
                    </span>
                    <Plus className="h-3.5 w-3.5 text-cu-text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="mt-2 text-xs font-semibold text-cu-text">{tpl.title}</div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-cu-text-muted">{tpl.description}</p>
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {/* Search, Filter Pills & View Mode */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "All"],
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

          <div className="flex items-center gap-2">
            <div className="flex h-8 w-52 items-center gap-1.5 rounded-md border border-cu-border bg-cu-page px-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
              <input
                data-testid="wb-search"
                aria-label="Search whiteboards"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search whiteboards..."
                className="w-full min-w-0 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-0.5 rounded-md border border-cu-border bg-cu-surface p-0.5">
              <button
                type="button"
                aria-label="Table view"
                onClick={() => setViewMode("table")}
                className={`inline-flex h-7 w-7 items-center justify-center rounded ${
                  viewMode === "table" ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-muted hover:text-cu-text"
                }`}
              >
                <ListIcon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode("grid")}
                className={`inline-flex h-7 w-7 items-center justify-center rounded ${
                  viewMode === "grid" ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-muted hover:text-cu-text"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Boards Table or Grid */}
        {boardsQuery.isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-11 animate-pulse rounded-lg border border-cu-border bg-cu-surface" />
            ))}
          </div>
        ) : visibleBoards.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-cu-text">No whiteboards yet</p>
            <p className="mt-1 max-w-sm text-xs text-cu-text-muted">
              Create a blank canvas or select a ClickUp template above to start collaborating visually.
            </p>
            <button
              type="button"
              onClick={() => void handleCreate()}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md bg-cu-accent px-3.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" /> Create Whiteboard
            </button>
          </div>
        ) : viewMode === "table" ? (
          <div className="overflow-visible rounded-xl border border-cu-border bg-cu-surface">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="wb-hub-table">
                <thead className="border-b border-cu-border bg-cu-page text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">
                  <tr>
                    <th className="px-3 py-2.5">
                      <button type="button" onClick={() => toggleSort("title")} className="inline-flex items-center gap-1 hover:text-cu-text">
                        Name <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    {visibleCols.location ? <th className="px-3 py-2.5">Location</th> : null}
                    {visibleCols.dateViewed ? (
                      <th className="px-3 py-2.5">
                        <button type="button" onClick={() => toggleSort("lastViewedAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                          Date viewed <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                    ) : null}
                    {visibleCols.dateUpdated ? (
                      <th className="px-3 py-2.5">
                        <button type="button" onClick={() => toggleSort("updatedAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                          Date updated <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                    ) : null}
                    {visibleCols.dateCreated ? (
                      <th className="px-3 py-2.5">
                        <button type="button" onClick={() => toggleSort("createdAt")} className="inline-flex items-center gap-1 hover:text-cu-text">
                          Date created <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                    ) : null}
                    {visibleCols.sharing ? <th className="px-3 py-2.5">Sharing / Owner</th> : null}
                    <th className="relative px-3 py-2.5 text-right">
                      <button
                        type="button"
                        data-testid="wb-cols-toggle"
                        aria-label="Toggle columns"
                        onClick={() => setColsOpen((v) => !v)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      {colsOpen ? (
                        <div className="absolute right-3 top-9 z-30 w-44 rounded-lg border border-cu-border bg-cu-elevated p-2 text-left shadow-cu-4">
                          {(
                            [
                              ["location", "Location"],
                              ["dateViewed", "Date viewed"],
                              ["dateUpdated", "Date updated"],
                              ["dateCreated", "Date created"],
                              ["sharing", "Sharing / Owner"],
                            ] as [OptionalCol, string][]
                          ).map(([key, label]) => (
                            <label key={key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs font-normal normal-case text-cu-text hover:bg-cu-hover">
                              <input
                                type="checkbox"
                                checked={visibleCols[key]}
                                onChange={(e) => setVisibleCols((prev) => ({ ...prev, [key]: e.target.checked }))}
                              />
                              {label}
                            </label>
                          ))}
                        </div>
                      ) : null}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cu-border">
                  {visibleBoards.map((board) => (
                    <tr
                      key={board.id}
                      data-testid="wb-item"
                      className="group transition-colors hover:bg-cu-hover/50"
                    >
                      <td className="px-3 py-2.5">
                        {renamingId === board.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              data-testid="wb-rename-input"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void saveRename(board);
                                if (e.key === "Escape") setRenamingId(null);
                              }}
                              autoFocus
                              className="h-7 w-48 rounded border border-cu-accent bg-cu-page px-2 text-xs text-cu-text focus:outline-none"
                            />
                            <button
                              type="button"
                              data-testid="wb-rename-save"
                              onClick={() => void saveRename(board)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded bg-cu-accent text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border text-cu-text-muted"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={board.isFavorite ? "Unfavorite" : "Favorite"}
                              onClick={() =>
                                void updateWhiteboard(board.id, { isFavorite: !board.isFavorite }).then(refreshBoards)
                              }
                              className={`shrink-0 ${board.isFavorite ? "text-amber-500" : "text-cu-text-muted opacity-40 hover:opacity-100"}`}
                            >
                              <Star className={`h-3.5 w-3.5 ${board.isFavorite ? "fill-amber-400" : ""}`} />
                            </button>
                            <Link
                              href={`/${workspaceId}/whiteboards/${board.id}`}
                              className="font-semibold text-cu-text hover:text-cu-accent-text hover:underline"
                            >
                              {board.title}
                            </Link>
                            {board.isTemplate ? (
                              <span className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text">
                                Template
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      {visibleCols.location ? (
                        <td className="px-3 py-2.5 text-cu-text-secondary">
                          {board.spaceId ? spaceMap.get(board.spaceId) ?? "Space" : "Whiteboards Hub"}
                        </td>
                      ) : null}
                      {visibleCols.dateViewed ? (
                        <td className="px-3 py-2.5 text-cu-text-muted" title={board.lastViewedAt ? new Date(board.lastViewedAt).toLocaleString() : ""}>
                          {relativeTime(board.lastViewedAt)}
                        </td>
                      ) : null}
                      {visibleCols.dateUpdated ? (
                        <td className="px-3 py-2.5 text-cu-text-muted" title={board.updatedAt ? new Date(board.updatedAt).toLocaleString() : ""}>
                          {relativeTime(board.updatedAt)}
                        </td>
                      ) : null}
                      {visibleCols.dateCreated ? (
                        <td className="px-3 py-2.5 text-cu-text-muted" title={board.createdAt ? new Date(board.createdAt).toLocaleString() : ""}>
                          {relativeTime(board.createdAt)}
                        </td>
                      ) : null}
                      {visibleCols.sharing ? (
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] capitalize text-cu-text-secondary">
                            {board.visibility === "private" ? (
                              <Lock className="h-2.5 w-2.5" />
                            ) : board.visibility === "protected" ? (
                              <Shield className="h-2.5 w-2.5" />
                            ) : (
                              <Users className="h-2.5 w-2.5" />
                            )}
                            {board.visibility} · {profileMap.get(board.createdBy) ?? "Owner"}
                          </span>
                        </td>
                      ) : null}
                      <td className="relative px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Copy link"
                            onClick={() => copyBoardLink(board.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted opacity-0 hover:bg-cu-hover hover:text-cu-text group-hover:opacity-100"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            data-testid="wb-rename"
                            title="Rename"
                            aria-label={`Rename ${board.title}`}
                            onClick={() => {
                              setRenamingId(board.id);
                              setRenameDraft(board.title);
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            data-testid="wb-delete"
                            title="Delete"
                            aria-label={`Delete ${board.title}`}
                            onClick={() => void handleDelete(board)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="More options"
                            onClick={() => setMenuBoardId(menuBoardId === board.id ? null : board.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {menuBoardId === board.id ? (
                          <div className="absolute right-3 top-10 z-30 w-48 rounded-lg border border-cu-border bg-cu-elevated p-1 text-left shadow-cu-4">
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => {
                                copyBoardLink(board.id);
                                setMenuBoardId(null);
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" /> Copy link
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => {
                                setMenuBoardId(null);
                                void duplicateWhiteboard(board.id)
                                  .then(() => {
                                    toast.success("Whiteboard duplicated");
                                    return refreshBoards();
                                  })
                                  .catch((c) => setError(c instanceof Error ? c.message : "Could not duplicate."));
                              }}
                            >
                              <CopyPlus className="h-3.5 w-3.5" /> Duplicate
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => {
                                setMenuBoardId(null);
                                void updateWhiteboard(board.id, { isTemplate: !board.isTemplate })
                                  .then(() => {
                                    toast.success(board.isTemplate ? "Removed from templates" : "Saved as template");
                                    return refreshBoards();
                                  });
                              }}
                            >
                              <Sparkles className="h-3.5 w-3.5" /> {board.isTemplate ? "Unmark template" : "Save as template"}
                            </button>
                            {(spacesQuery.data ?? []).length > 0 ? (
                              <div className="border-t border-cu-border mt-1 pt-1 px-2 py-1">
                                <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-cu-text-muted">
                                  <FolderOpen className="h-3 w-3" /> Move to Space
                                </div>
                                <select
                                  className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
                                  value={board.spaceId ?? ""}
                                  onChange={(e) => {
                                    setMenuBoardId(null);
                                    void updateWhiteboard(board.id, { spaceId: e.target.value || null }).then(refreshBoards);
                                  }}
                                >
                                  <option value="">Whiteboards Hub</option>
                                  {(spacesQuery.data ?? []).map((sp) => (
                                    <option key={sp.id} value={sp.id}>{sp.name}</option>
                                  ))}
                                </select>
                              </div>
                            ) : null}
                            <Link
                              href={`/${workspaceId}/whiteboards/${board.id}`}
                              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-cu-text hover:bg-cu-hover"
                              onClick={() => setMenuBoardId(null)}
                            >
                              <Share2 className="h-3.5 w-3.5" /> Open & Share
                            </Link>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBoards.map((board) => (
              <div
                key={board.id}
                data-testid="wb-item"
                className="group flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-3.5 transition-all hover:border-cu-accent/60 hover:shadow-cu-2"
              >
                <Link
                  href={`/${workspaceId}/whiteboards/${board.id}`}
                  className="mb-3 flex h-24 items-center justify-center overflow-hidden rounded-lg border border-cu-border bg-cu-page"
                >
                  <div className="flex items-center gap-2 opacity-80">
                    <span className="h-8 w-10 rounded border border-amber-400/60 bg-amber-200/70" />
                    <span className="h-0.5 w-5 bg-cu-accent/70" />
                    <span className="h-8 w-10 rounded-md border border-cu-accent/50 bg-cu-accent-soft" />
                  </div>
                </Link>
                <div className="flex items-center justify-between gap-2">
                  <Link
                    href={`/${workspaceId}/whiteboards/${board.id}`}
                    className="truncate text-sm font-semibold text-cu-text hover:text-cu-accent-text"
                  >
                    {board.title}
                  </Link>
                  <button
                    type="button"
                    data-testid="wb-delete"
                    aria-label={`Delete ${board.title}`}
                    onClick={() => void handleDelete(board)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-cu-text-muted">
                  <span className="capitalize">{board.visibility}</span>
                  <span>{relativeTime(board.updatedAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
