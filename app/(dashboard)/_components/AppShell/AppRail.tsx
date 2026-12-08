"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Calendar,
  Clock,
  ExternalLink,
  FileInput,
  FileText,
  FlaskConical,
  Home,
  Inbox,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  Link2,
  MessageSquare,
  MoreHorizontal,
  PenTool,
  Pin,
  PinOff,
  Puzzle,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { inviteToWorkspace } from "@/lib/supabase/data";
import { Role } from "@/app/server-actions/types";
import { loadNavLayout, saveNavLayout } from "@/lib/supabase/shell";
import { listInbox } from "@/lib/supabase/inbox";
import { listChannels, listMessageStamps, listReads } from "@/lib/supabase/suite";
import {
  DEFAULT_NAV,
  PINNABLE_RAIL_FEATURES,
  RAIL_LABEL,
  RAIL_SHORT_LABEL,
  activeRailIdForPathname,
  railHref,
  type RailId,
} from "@/lib/shell/nav";
import { CuButton } from "@/components/ui/CuButton";
import { CuDialog } from "@/components/ui/CuDialog";
import { CuPopover } from "@/components/ui/CuPopover";

const ICONS: Record<RailId, ReactNode> = {
  home: <Home className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  spaces: <Layers className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  inbox: <Inbox className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  chat: <MessageSquare className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  planner: <Calendar className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  ai: <Sparkles className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  teams: <Users className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  docs: <FileText className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  dashboard: <LayoutDashboard className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  whiteboards: <PenTool className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  forms: <FileInput className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  clips: <Video className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  goals: <Target className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  timesheets: <Clock className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  pulse: <Activity className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  sprints: <Zap className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  automations: <SlidersHorizontal className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  templates: <LayoutTemplate className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  import: <Upload className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  apps: <Puzzle className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  trash: <Trash2 className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  more: <MoreHorizontal className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  labs: <FlaskConical className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  install: <Puzzle className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  invite: <UserPlus className="h-[17px] w-[17px]" strokeWidth={1.75} />,
  upgrade: <Zap className="h-[17px] w-[17px]" strokeWidth={1.75} />,
};

const MORE_GROUPS: Array<{ title: string; items: RailId[] }> = [
  {
    title: "Core Hubs",
    items: ["spaces", "chat", "planner", "ai", "teams", "docs", "dashboard", "whiteboards"],
  },
  {
    title: "Work & Tracking",
    items: ["forms", "clips", "goals", "timesheets", "pulse", "sprints", "automations"],
  },
  {
    title: "Workspace Tools",
    items: ["templates", "import", "apps", "trash"],
  },
];

interface AppRailProps {
  onHoverPeekStart?: () => void;
  onHoverPeekEnd?: () => void;
}

export default function AppRail({ onHoverPeekStart, onHoverPeekEnd }: AppRailProps) {
  const pathname = usePathname();
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const { userId } = useCurrentAuthUser();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  const [moreOpen, setMoreOpen] = useState(false);
  const [moreSearch, setMoreSearch] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [railCtxMenu, setRailCtxMenu] = useState<{ id: RailId; x: number; y: number } | null>(null);

  const nav = useQuery({
    queryKey: ["navLayout", workspaceId],
    queryFn: () => loadNavLayout(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const inbox = useQuery({
    queryKey: ["inbox", workspaceId],
    queryFn: () => listInbox(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });
  const channels = useQuery({
    queryKey: ["channels", workspaceId],
    queryFn: () => listChannels(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });

  const channelIds = useMemo(
    () => (channels.data ?? []).filter((c) => !c.archivedAt).map((c) => c.id),
    [channels.data]
  );

  const stamps = useQuery({
    queryKey: ["messageStamps", workspaceId, channelIds.join(",")],
    queryFn: () => listMessageStamps(channelIds),
    enabled: Boolean(workspaceId && userId && channelIds.length > 0),
  });
  const reads = useQuery({
    queryKey: ["reads", workspaceId],
    queryFn: () => listReads(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });

  const unreadInboxCount = useMemo(() => {
    const nowIso = new Date().toISOString();
    return (inbox.data ?? []).filter(
      (item) => !item.readAt && !item.clearedAt && !(item.snoozedUntil && item.snoozedUntil > nowIso)
    ).length;
  }, [inbox.data]);

  const unreadChatCount = useMemo(() => {
    if (!userId) return 0;
    const readMap = new Map((reads.data ?? []).map((row) => [row.channelId, Date.parse(row.lastReadAt)]));
    const now = Date.now();
    return (stamps.data ?? []).filter((msg) => {
      if (msg.isDraft || msg.authorId === userId) return false;
      if (msg.scheduledAt && Date.parse(msg.scheduledAt) > now) return false;
      const lastRead = readMap.get(msg.channelId) ?? 0;
      return Date.parse(msg.createdAt) > lastRead;
    }).length;
  }, [reads.data, stamps.data, userId]);

  const layout = nav.data ?? DEFAULT_NAV;
  const pinnedList = layout.pinnedRail;
  const pinnedSet = useMemo(() => new Set<RailId>(pinnedList), [pinnedList]);

  // Temporary active unpinned icon behavior (ClickUp 4.0)
  const activeRouteRailId = useMemo(
    () => activeRailIdForPathname(pathname, workspaceId),
    [pathname, workspaceId]
  );
  const tempActiveId =
    activeRouteRailId && !pinnedSet.has(activeRouteRailId) && activeRouteRailId !== "more"
      ? activeRouteRailId
      : null;

  const visibleTopIds: RailId[] = useMemo(() => {
    const base = pinnedList.filter((id) => id !== "more");
    if (tempActiveId) return [...base, tempActiveId];
    return base;
  }, [pinnedList, tempActiveId]);

  const bottomIds = (layout.railBottom ?? ["labs", "install", "invite", "upgrade"]).filter(
    (id) => !layout.hidden.includes(id)
  );

  const togglePin = async (id: RailId) => {
    if (!workspaceId || id === "home" || id === "more") return;
    const isPinned = pinnedSet.has(id);
    const nextPinned: RailId[] = isPinned
      ? pinnedList.filter((x) => x !== id)
      : [...pinnedList, id];
    const nextLayout = {
      ...layout,
      pinnedRail: nextPinned,
      railTop: [...nextPinned, "more"] as RailId[],
      hidden: isPinned
        ? Array.from(new Set([...layout.hidden, id]))
        : layout.hidden.filter((x) => x !== id),
    };
    queryClient.setQueryData(["navLayout", workspaceId], nextLayout);
    try {
      await saveNavLayout(workspaceId, nextLayout);
      await queryClient.invalidateQueries({ queryKey: ["navLayout", workspaceId] });
      toast.success(isPinned ? `Unpinned ${RAIL_LABEL[id]}` : `Pinned ${RAIL_LABEL[id]} to rail`);
    } catch {
      toast.error("Could not update pinned navigation.");
    }
  };

  const badgeFor = (id: RailId) => {
    if (id === "inbox") return unreadInboxCount;
    if (id === "chat") return unreadChatCount;
    return 0;
  };

  const renderRailItem = (id: RailId, isTemporary = false) => {
    const href = railHref(id, workspaceId);
    const active = activeRouteRailId === id;
    const count = badgeFor(id);

    const className = `relative flex w-[52px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-[8px] px-0.5 py-1.5 text-[9.5px] font-medium leading-tight transition-colors duration-100 ${
      id === "home" && active
        ? "bg-cu-accent text-white shadow-cu-1"
        : active
          ? "bg-cu-rail-active text-cu-rail-active-text shadow-cu-1"
          : "text-cu-rail-muted hover:bg-cu-rail-hover hover:text-cu-rail-text"
    }`;

    const badgeNode =
      count > 0 ? (
        <span
          data-testid={`rail-badge-${id}`}
          className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-cu-accent px-1 text-[9px] font-bold leading-none text-white"
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null;

    if (id === "invite") {
      return (
        <button
          key={id}
          type="button"
          data-testid={`rail-item-${id}`}
          aria-label={RAIL_LABEL[id]}
          title={RAIL_LABEL[id]}
          className={className}
          onClick={() => setInviteOpen(true)}
        >
          {ICONS[id]}
          <span className="max-w-full truncate">{RAIL_SHORT_LABEL[id]}</span>
        </button>
      );
    }
    if (!href) return null;
    return (
      <Link
        key={id}
        href={href}
        data-testid={`rail-item-${id}`}
        data-temporary={isTemporary ? "true" : "false"}
        aria-label={RAIL_LABEL[id]}
        title={isTemporary ? `${RAIL_LABEL[id]} (Temporary — right-click or open More to pin)` : RAIL_LABEL[id]}
        onContextMenu={(e) => {
          e.preventDefault();
          setRailCtxMenu({ id, x: e.clientX, y: e.clientY });
        }}
        className={className}
      >
        {badgeNode}
        {isTemporary ? (
          <span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-cu-accent" />
        ) : null}
        {ICONS[id]}
        <span className="max-w-full truncate">{RAIL_SHORT_LABEL[id]}</span>
      </Link>
    );
  };

  const filteredMoreGroups = useMemo(() => {
    const q = moreSearch.trim().toLowerCase();
    return MORE_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((id) => !q || RAIL_LABEL[id].toLowerCase().includes(q)),
    })).filter((g) => g.items.length > 0);
  }, [moreSearch]);

  return (
    <aside
      data-testid="app-rail"
      aria-label="App navigation rail"
      onMouseEnter={onHoverPeekStart}
      onMouseLeave={onHoverPeekEnd}
      onClick={() => setRailCtxMenu(null)}
      className="hidden h-full w-16 shrink-0 flex-col items-center justify-between overflow-hidden border-r border-white/10 bg-cu-rail py-2 text-cu-rail-text md:flex"
    >
      {/* Top Scrollable Pinned Items (Zero Horizontal Scrollbar!) */}
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden px-1 custom-scrollbar">
        {visibleTopIds.map((id) => renderRailItem(id, id === tempActiveId))}
      </div>

      {/* Fixed More (...) Popover Anchor */}
      <div className="flex w-full shrink-0 flex-col items-center py-1">
        <CuPopover
          open={moreOpen}
          onOpenChange={setMoreOpen}
          side="right"
          align="end"
          sideOffset={8}
          contentClassName="w-72 p-0 overflow-hidden"
          trigger={
            <button
              type="button"
              data-testid="rail-more-btn"
              aria-label="More navigation"
              title="More"
              className={`flex w-[52px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-[8px] px-0.5 py-1.5 text-[9.5px] font-medium leading-tight transition-colors ${
                moreOpen
                  ? "bg-cu-rail-active text-cu-rail-active-text shadow-cu-1"
                  : "text-cu-rail-muted hover:bg-cu-rail-hover hover:text-cu-rail-text"
              }`}
            >
              {ICONS.more}
              <span className="max-w-full truncate">More</span>
            </button>
          }
        >
          <div data-testid="more-popover" className="flex max-h-[75vh] flex-col text-xs text-cu-text">
            {/* Search */}
            <div className="border-b border-cu-border p-2.5">
              <div className="flex h-8 items-center gap-1.5 rounded-md border border-cu-border bg-cu-page px-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
                <input
                  value={moreSearch}
                  onChange={(e) => setMoreSearch(e.target.value)}
                  placeholder="Search features & Hubs…"
                  aria-label="Search More features"
                  className="w-full min-w-0 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
                />
              </div>
            </div>

            {/* Grouped Hubs List with Hover Pin/Unpin */}
            <div className="flex-1 space-y-3 overflow-y-auto p-2 custom-scrollbar">
              {filteredMoreGroups.map((group) => (
                <div key={group.title}>
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                    {group.title}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((id) => {
                      const href = railHref(id, workspaceId);
                      const isPinned = pinnedSet.has(id);
                      if (!href) return null;
                      return (
                        <div
                          key={id}
                          className="group/row flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-cu-hover"
                        >
                          <Link
                            href={href}
                            data-testid={`more-link-${id}`}
                            onClick={() => setMoreOpen(false)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-cu-text"
                          >
                            <span className="text-cu-text-secondary">{ICONS[id]}</span>
                            <span className="truncate">{RAIL_LABEL[id]}</span>
                          </Link>
                          <button
                            type="button"
                            data-testid={`more-pin-${id}`}
                            aria-label={isPinned ? `Unpin ${RAIL_LABEL[id]}` : `Pin ${RAIL_LABEL[id]}`}
                            title={isPinned ? "Unpin from rail" : "Pin to rail"}
                            onClick={(e) => {
                              e.stopPropagation();
                              void togglePin(id);
                            }}
                            className={`ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition-opacity ${
                              isPinned
                                ? "text-cu-accent-text opacity-100 hover:bg-cu-active"
                                : "text-cu-text-muted opacity-0 hover:bg-cu-active hover:text-cu-text group-hover/row:opacity-100 focus:opacity-100"
                            }`}
                          >
                            {isPinned ? <Pin className="h-3.5 w-3.5 fill-current" /> : <Pin className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Fixed Footer: Customize Navigation */}
            <div className="border-t border-cu-border bg-cu-surface p-2">
              <button
                type="button"
                data-testid="more-customize-btn"
                onClick={() => {
                  setMoreOpen(false);
                  window.dispatchEvent(new CustomEvent("cu:open-customize", { detail: "navigation" }));
                }}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-cu-border bg-cu-page text-xs font-semibold text-cu-text hover:bg-cu-hover"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Customize navigation
              </button>
            </div>
          </div>
        </CuPopover>
      </div>

      {/* Bottom Utility Anchors */}
      <div className="flex w-full shrink-0 flex-col items-center gap-0.5 border-t border-white/10 pt-1.5 px-1">
        {bottomIds.map((id) => renderRailItem(id))}
      </div>

      {/* Right-Click Context Menu on Rail Icons */}
      {railCtxMenu ? (
        <div
          style={{ left: railCtxMenu.x + 4, top: Math.min(railCtxMenu.y, window.innerHeight - 140) }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 rounded-lg border border-cu-border bg-cu-elevated p-1 text-xs text-cu-text shadow-cu-5"
        >
          <button
            type="button"
            disabled={railCtxMenu.id === "home" || railCtxMenu.id === "more"}
            onClick={() => {
              void togglePin(railCtxMenu.id);
              setRailCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-cu-hover disabled:opacity-40"
          >
            {pinnedSet.has(railCtxMenu.id) ? (
              <>
                <PinOff className="h-3.5 w-3.5" /> Unpin from rail
              </>
            ) : (
              <>
                <Pin className="h-3.5 w-3.5" /> Pin to rail
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const href = railHref(railCtxMenu.id, workspaceId);
              if (href) {
                void navigator.clipboard?.writeText(`${window.location.origin}${href}`);
                toast.success("Link copied");
              }
              setRailCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-cu-hover"
          >
            <Link2 className="h-3.5 w-3.5" /> Copy link
          </button>
          <button
            type="button"
            onClick={() => {
              const href = railHref(railCtxMenu.id, workspaceId);
              if (href) window.open(href, "_blank", "noopener,noreferrer");
              setRailCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-cu-hover"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in new tab
          </button>
        </div>
      ) : null}

      {/* Invite Modal */}
      <CuDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        title="Invite teammate"
        description="Send a workspace invitation by email."
        contentClassName="max-w-sm"
      >
        <form
          className="space-y-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            setSent("");
            void inviteToWorkspace({ email, role: Role.member, workspaceId })
              .then(() => {
                setSent(email);
                toast.success(`Invitation saved for ${email}`);
                setEmail("");
              })
              .catch((caught) =>
                setError(caught instanceof Error ? caught.message : "Could not send the invite.")
              );
          }}
        >
          <input
            className="h-8 w-full rounded-[6px] border border-cu-border bg-cu-page px-2.5 text-[13px] text-cu-text placeholder:text-cu-text-placeholder focus:border-cu-accent focus:outline-none"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@company.com"
            aria-label="Email"
          />
          {error ? <p className="text-xs text-red-500">{error}</p> : null}
          {sent ? (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">Invitation saved for {sent}.</p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <CuButton variant="ghost" onClick={() => setInviteOpen(false)}>Cancel</CuButton>
            <CuButton variant="primary" type="submit">Send invite</CuButton>
          </div>
        </form>
      </CuDialog>
    </aside>
  );
}
