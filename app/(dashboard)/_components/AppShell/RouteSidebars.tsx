"use client";

import { useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  LayoutDashboard,
  Lock,
  PenTool,
  Plus,
  Search,
  Star,
  User,
  Users,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { APP_CATEGORIES } from "@/lib/apps/catalog";
import { createDoc, listDocs } from "@/lib/supabase/docs";
import { createWhiteboard, listWhiteboards } from "@/lib/supabase/whiteboards";
import { createDashboardFromTemplate, listDashboardsV2 } from "@/lib/supabase/dashboardsV2";
import { CuButton } from "@/components/ui/CuButton";
import { SidebarRow } from "@/components/ui/SidebarRow";

function workspaceFrom(paramsId: string | string[] | undefined, active: string) {
  return (typeof paramsId === "string" && paramsId) || active || "";
}

export function DocListSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = workspaceFrom(params?.id, activeWorkspaceId || "");
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const docs = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const visible = (docs.data ?? []).filter((doc) => {
    if (doc.isTemplate) return false;
    if (filter === "private" && doc.visibility !== "private") return false;
    if (filter === "shared" && doc.visibility === "private") return false;
    if (filter === "wiki" && doc.kind !== "wiki") return false;
    if (filter === "meeting" && doc.kind !== "meeting_notes") return false;
    return !search || doc.title.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-cu-sidebar p-2.5 text-[13px] text-cu-text">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold">Docs</span>
        <CuButton
          variant="primary"
          size="xs"
          className="rounded-full px-2.5"
          onClick={() => {
            setError("");
            void createDoc(workspaceId, "Untitled")
              .then(async (doc) => {
                await queryClient.invalidateQueries({ queryKey: ["docs", workspaceId] });
                router.push(`/${workspaceId}/docs/${doc.id}`);
                onNavigate?.();
              })
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the doc."));
          }}
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          New Doc
        </CuButton>
      </div>

      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cu-text-muted" />
        <input
          className="h-7 w-full rounded-[6px] border border-cu-border bg-cu-page pl-7 pr-2 text-[12px] text-cu-text placeholder:text-cu-text-placeholder focus:border-cu-accent focus:outline-none"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search docs"
          aria-label="Search docs"
        />
      </div>

      <div className="space-y-0.5">
        {(
          [
            ["all", "All"],
            ["private", "Private"],
            ["shared", "Shared"],
            ["wiki", "Wikis"],
            ["meeting", "Meeting notes"],
          ] as const
        ).map(([id, label]) => (
          <SidebarRow key={id} active={filter === id} onClick={() => setFilter(id)}>
            {label}
          </SidebarRow>
        ))}
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-0.5 overflow-y-auto border-t border-cu-border-subtle pt-2 custom-scrollbar">
        {visible.map((doc) => (
          <SidebarRow
            key={doc.id}
            href={`/${workspaceId}/docs/${doc.id}`}
            active={params?.docId === doc.id}
            icon={<FileText className="h-3.5 w-3.5" strokeWidth={1.75} />}
            onClick={onNavigate}
          >
            {doc.title}
          </SidebarRow>
        ))}
      </div>
      {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

export function WhiteboardListSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = workspaceFrom(params?.id, activeWorkspaceId || "");
  const queryClient = useQueryClient();
  const [favOpen, setFavOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);
  const [error, setError] = useState("");
  const currentFilter = searchParams.get("filter") || "all";

  const boards = useQuery({
    queryKey: ["whiteboards", workspaceId],
    queryFn: () => listWhiteboards(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const favorites = (boards.data ?? []).filter((b) => b.isFavorite);
  const recents = (boards.data ?? []).slice(0, 10);

  return (
    <div
      data-testid="whiteboards-hub-sidebar"
      className="flex min-h-0 flex-1 flex-col bg-cu-sidebar p-2.5 text-[13px] text-cu-text"
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold">Whiteboards</span>
        <CuButton
          variant="primary"
          size="xs"
          className="rounded-full px-2"
          title="New Blank Whiteboard"
          onClick={() => {
            setError("");
            void createWhiteboard(workspaceId, "Untitled Whiteboard", { visibility: "private" })
              .then(async (board) => {
                await queryClient.invalidateQueries({ queryKey: ["whiteboards", workspaceId] });
                router.push(`/${workspaceId}/whiteboards/${board.id}`);
                onNavigate?.();
              })
              .catch((c) => setError(c instanceof Error ? c.message : "Could not create whiteboard."));
          }}
        >
          <Plus className="h-3.5 w-3.5" />
        </CuButton>
      </div>

      {/* Top Hub Filter Pages */}
      <div className="space-y-0.5">
        <SidebarRow
          href={`/${workspaceId}/whiteboards?filter=all`}
          active={!params?.boardId && currentFilter === "all"}
          icon={<PenTool className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          All Whiteboards
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/whiteboards?filter=mine`}
          active={!params?.boardId && currentFilter === "mine"}
          icon={<User className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Created by me
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/whiteboards?filter=shared`}
          active={!params?.boardId && currentFilter === "shared"}
          icon={<Users className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Shared with me
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/whiteboards?filter=private`}
          active={!params?.boardId && currentFilter === "private"}
          icon={<Lock className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Private
        </SidebarRow>
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto border-t border-cu-border-subtle pt-2.5 custom-scrollbar">
        {/* Favorites */}
        <div>
          <button
            type="button"
            onClick={() => setFavOpen((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary hover:text-cu-text"
          >
            {favOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Favorites ({favorites.length})
          </button>
          {favOpen ? (
            favorites.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-cu-text-muted">Star a board to pin it here.</p>
            ) : (
              favorites.map((b) => (
                <SidebarRow
                  key={b.id}
                  href={`/${workspaceId}/whiteboards/${b.id}`}
                  active={params?.boardId === b.id}
                  icon={<Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />}
                  onClick={onNavigate}
                >
                  {b.title}
                </SidebarRow>
              ))
            )
          ) : null}
        </div>

        {/* Recents */}
        <div>
          <button
            type="button"
            onClick={() => setRecentOpen((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary hover:text-cu-text"
          >
            {recentOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Recents
          </button>
          {recentOpen ? (
            recents.map((b) => (
              <SidebarRow
                key={b.id}
                href={`/${workspaceId}/whiteboards/${b.id}`}
                active={params?.boardId === b.id}
                icon={<Clock className="h-3.5 w-3.5" />}
                trailing={b.visibility === "private" ? <Lock className="h-3 w-3 text-cu-text-muted" /> : null}
                onClick={onNavigate}
              >
                {b.title}
              </SidebarRow>
            ))
          ) : null}
        </div>
      </div>

      {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

export function DashboardListSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = workspaceFrom(params?.id, activeWorkspaceId || "");
  const queryClient = useQueryClient();
  const [favOpen, setFavOpen] = useState(true);
  const [recentOpen, setRecentOpen] = useState(true);
  const [error, setError] = useState("");
  const currentFilter = searchParams.get("filter") || "all";

  const dashboards = useQuery({
    queryKey: ["dashboardsV2", workspaceId],
    queryFn: () => listDashboardsV2(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const favorites = (dashboards.data ?? []).filter((d) => d.isFavorite);
  const recents = (dashboards.data ?? []).slice(0, 12);

  return (
    <div
      data-testid="dashboards-hub-sidebar"
      className="flex min-h-0 flex-1 flex-col bg-cu-sidebar p-2.5 text-[13px] text-cu-text"
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold">Dashboards</span>
        <CuButton
          variant="primary"
          size="xs"
          className="rounded-full px-2"
          title="New Dashboard"
          onClick={() => {
            setError("");
            void createDashboardFromTemplate(workspaceId, "simple", "New Dashboard")
              .then(async (id) => {
                await queryClient.invalidateQueries({ queryKey: ["dashboardsV2", workspaceId] });
                router.push(`/${workspaceId}/dashboards/${id}`);
                onNavigate?.();
              })
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create dashboard."));
          }}
        >
          <Plus className="h-3.5 w-3.5" />
        </CuButton>
      </div>

      <div className="space-y-0.5">
        <SidebarRow
          href={`/${workspaceId}/dashboards?filter=all`}
          active={!params?.dashboardId && currentFilter === "all"}
          icon={<LayoutDashboard className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          All Dashboards
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/dashboards?filter=mine`}
          active={!params?.dashboardId && currentFilter === "mine"}
          icon={<User className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Created by me
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/dashboards?filter=shared`}
          active={!params?.dashboardId && currentFilter === "shared"}
          icon={<Users className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Shared with me
        </SidebarRow>
        <SidebarRow
          href={`/${workspaceId}/dashboards?filter=private`}
          active={!params?.dashboardId && currentFilter === "private"}
          icon={<Lock className="h-3.5 w-3.5" />}
          onClick={onNavigate}
        >
          Private
        </SidebarRow>
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto border-t border-cu-border-subtle pt-2.5 custom-scrollbar">
        <div>
          <button
            type="button"
            onClick={() => setFavOpen((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary hover:text-cu-text"
          >
            {favOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Favorites ({favorites.length})
          </button>
          {favOpen ? (
            favorites.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-cu-text-muted">Star a dashboard to pin it here.</p>
            ) : (
              favorites.map((d) => (
                <SidebarRow
                  key={d.id}
                  href={`/${workspaceId}/dashboards/${d.id}`}
                  active={params?.dashboardId === d.id}
                  icon={<Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />}
                  onClick={onNavigate}
                >
                  {d.title}
                </SidebarRow>
              ))
            )
          ) : null}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setRecentOpen((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary hover:text-cu-text"
          >
            {recentOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Recents
          </button>
          {recentOpen ? (
            recents.map((d) => (
              <SidebarRow
                key={d.id}
                href={`/${workspaceId}/dashboards/${d.id}`}
                active={params?.dashboardId === d.id}
                icon={<LayoutDashboard className="h-3.5 w-3.5" />}
                trailing={d.isPrivate ? <Lock className="h-3 w-3 text-cu-text-muted" /> : null}
                onClick={onNavigate}
              >
                {d.title}
              </SidebarRow>
            ))
          ) : null}
        </div>
      </div>

      {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

export function AppCategorySidebar({ onNavigate }: { onNavigate?: () => void }) {
  const params = useParams();
  const search = useSearchParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = workspaceFrom(params?.id, activeWorkspaceId || "");
  const current = search.get("category") || "Featured";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-cu-sidebar p-2.5 text-[13px] text-cu-text">
      <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
        App Center
      </p>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto custom-scrollbar">
        {APP_CATEGORIES.map((item) => (
          <SidebarRow
            key={item}
            href={`/${workspaceId}/apps?category=${encodeURIComponent(item)}`}
            active={current === item}
            onClick={onNavigate}
          >
            {item}
          </SidebarRow>
        ))}
      </div>
    </div>
  );
}
