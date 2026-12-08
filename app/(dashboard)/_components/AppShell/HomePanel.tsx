"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  AtSign,
  CheckSquare,
  FileText,
  Hash,
  Inbox,
  Layers,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Video,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createNewSpace } from "@/lib/supabase/data";
import { createChannel, listChannels } from "@/lib/supabase/suite";
import { listInbox } from "@/lib/supabase/inbox";
import SpaceButtons from "../SidebarContainer/components/WorkspaceButtons/SpaceButtons";
import { ArchiveTrashModal } from "../SidebarContainer/components/ArchiveTrashModal";
import { loadNavLayout, saveNavLayout } from "@/lib/supabase/shell";
import {
  DEFAULT_NAV,
  HOME_LABEL,
  homeHref,
  type HomeLinkId,
} from "@/lib/shell/nav";
import type { ModalTabName } from "../TopbarNav/components/type";
import { CuButton } from "@/components/ui/CuButton";
import { CuPopover } from "@/components/ui/CuPopover";
import { SidebarRow } from "@/components/ui/SidebarRow";

const HOME_ICONS: Record<HomeLinkId, ReactNode> = {
  new: <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />,
  inbox: <Inbox className="h-3.5 w-3.5" strokeWidth={1.75} />,
  replies: <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />,
  assigned: <AtSign className="h-3.5 w-3.5" strokeWidth={1.75} />,
  posts: <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />,
  skills: <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
  artifacts: <Paperclip className="h-3.5 w-3.5" strokeWidth={1.75} />,
  meetings: <Video className="h-3.5 w-3.5" strokeWidth={1.75} />,
  "my-tasks": <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.75} />,
  "all-tasks": <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />,
  more: <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />,
};

const CREATE_TABS: ModalTabName[] = [
  "Task",
  "Doc",
  "Whiteboard",
  "Reminder",
  "Chat",
  "Dashboard",
  "Goal",
];

function openCreate(tab: ModalTabName) {
  window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: tab }));
}

function openCustomize(tab: "navigation" | "home" | "sections" | "themes" = "home") {
  window.dispatchEvent(new CustomEvent("cu:open-customize", { detail: tab }));
}

export default function HomePanel({
  width = 256,
  onNavigate,
}: {
  width?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [homeMoreOpen, setHomeMoreOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [spaceName, setSpaceName] = useState("");
  const [channelName, setChannelName] = useState("");
  const [error, setError] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);

  const nav = useQuery({
    queryKey: ["navLayout", workspaceId],
    queryFn: () => loadNavLayout(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const inbox = useQuery({
    queryKey: ["inbox", workspaceId],
    queryFn: () => listInbox(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const channels = useQuery({
    queryKey: ["channels", workspaceId],
    queryFn: () => listChannels(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const unreadInbox = useMemo(() => {
    const nowIso = new Date().toISOString();
    return (inbox.data ?? []).filter(
      (item) => !item.readAt && !item.clearedAt && !(item.snoozedUntil && item.snoozedUntil > nowIso)
    ).length;
  }, [inbox.data]);

  const layout = nav.data ?? DEFAULT_NAV;
  const hidden = new Set(layout.hidden);
  const customSections = layout.sections.filter((s) => s.id !== "home");

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
    }
  };

  const handleCreateSpace = async () => {
    const created = await createNewSpace(
      {
        name: spaceName.trim() || "New Space",
        isPrivate: false,
        desc: "",
        icon: { activeColor: "indigo-500", selectedIconName: "" },
      },
      workspaceId
    );
    setSpaceName("");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["spaces", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["hierarchy", workspaceId] }),
    ]);
    router.push(`/${workspaceId}/o/${created.id}`);
    onNavigate?.();
  };

  const primaryHomeSection = layout.sections.find((s) => s.id === "home") ?? DEFAULT_NAV.sections[0];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-cu-sidebar text-cu-text">
      <div className="flex items-center justify-between px-3 py-2.5">
        <h2 className="text-[14px] font-semibold tracking-tight text-cu-text">Home</h2>
        <CuPopover
          open={createOpen}
          onOpenChange={setCreateOpen}
          align="end"
          contentClassName="w-44 p-1"
          trigger={
            <CuButton variant="primary" size="xs" className="rounded-full px-2.5">
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Create
            </CuButton>
          }
        >
          <div className="space-y-0.5">
            {CREATE_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className="block w-full rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-cu-text hover:bg-cu-hover transition-colors"
                onClick={() => {
                  openCreate(tab);
                  setCreateOpen(false);
                }}
              >
                {tab}
              </button>
            ))}
          </div>
        </CuPopover>
      </div>

      {error ? <p className="px-3 pb-2 text-[11px] text-red-500">{error}</p> : null}

      <nav className="px-2">
        <div className="mb-2">
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
            Home
          </p>
          {primaryHomeSection.items
            .filter((id) => id === "inbox" || id === "replies" || !hidden.has(id))
            .map((id) => {
              if (id === "new") {
                return (
                  <SidebarRow key={id} icon={HOME_ICONS[id]} onClick={() => setCreateOpen(true)}>
                    {HOME_LABEL[id]}
                  </SidebarRow>
                );
              }
              if (id === "more") {
                return (
                  <CuPopover
                    key={id}
                    open={homeMoreOpen}
                    onOpenChange={setHomeMoreOpen}
                    side="right"
                    align="start"
                    contentClassName="w-52 p-1.5"
                    trigger={
                      <button
                        type="button"
                        data-testid="home-more-btn"
                        className="flex h-7 w-full items-center gap-2 rounded-[6px] px-2 text-[13px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        More
                      </button>
                    }
                  >
                    <div className="space-y-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setHomeMoreOpen(false);
                          openCustomize("home");
                        }}
                        className="block w-full rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                      >
                        Customize Home pages
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHomeMoreOpen(false);
                          openCustomize("sections");
                        }}
                        className="block w-full rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                      >
                        Create custom section
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUnreadOnly((v) => !v);
                          setHomeMoreOpen(false);
                        }}
                        className="block w-full rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                      >
                        {unreadOnly ? "Show all items" : "Filter unread only"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHomeMoreOpen(false);
                          setArchiveOpen(true);
                        }}
                        className="block w-full rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                      >
                        Show Archived & Trash
                      </button>
                    </div>
                  </CuPopover>
                );
              }
              const href = homeHref(id, workspaceId);
              if (!href) return null;
              return (
                <SidebarRow
                  key={id}
                  href={href}
                  active={pathname === href}
                  icon={HOME_ICONS[id]}
                  badge={id === "inbox" ? unreadInbox : undefined}
                  onClick={onNavigate}
                >
                  {HOME_LABEL[id]}
                </SidebarRow>
              );
            })}
        </div>
      </nav>

      {/* Custom Emoji Sections from Customize Modal */}
      {customSections.map((sec) => (
        <section key={sec.id} data-testid={`home-custom-section-${sec.id}`} className="mt-2 px-2">
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
            {sec.emoji ? `${sec.emoji} ` : ""}
            {sec.title}
          </p>
          {(sec.pinnedItems ?? []).length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-cu-text-muted">Empty custom section</p>
          ) : (
            (sec.pinnedItems ?? []).map((item) => (
              <SidebarRow key={item.id} href={item.href} onClick={onNavigate}>
                {item.label}
              </SidebarRow>
            ))
          )}
        </section>
      ))}

      <section className="mt-3 px-2">
        <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
          AI Hub
        </p>
        <SidebarRow
          href={workspaceId ? `/${workspaceId}/ai` : "/"}
          active={pathname === `/${workspaceId}/ai`}
          icon={<Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />}
          onClick={onNavigate}
        >
          Ask, Build, Create
        </SidebarRow>
      </section>

      <section className="mt-3 px-2">
        <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
          <span>Spaces</span>
          <button
            type="button"
            aria-label="New space"
            title="New space"
            className="rounded p-0.5 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text transition-colors"
            onClick={() => void run(handleCreateSpace)}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <SidebarRow
          href={workspaceId ? `/${workspaceId}/all-tasks` : "/"}
          active={pathname === `/${workspaceId}/all-tasks`}
          icon={<Layers className="h-3.5 w-3.5" strokeWidth={1.75} />}
          onClick={onNavigate}
        >
          All Tasks
        </SidebarRow>

        <form
          className="mt-1 flex gap-1 px-1"
          onSubmit={(event) => {
            event.preventDefault();
            void run(handleCreateSpace);
          }}
        >
          <input
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-cu-border bg-cu-page px-2 text-[12px] text-cu-text placeholder:text-cu-text-placeholder focus:border-cu-accent focus:outline-none"
            value={spaceName}
            onChange={(event) => setSpaceName(event.target.value)}
            placeholder="+ New Space"
            aria-label="New space name"
          />
        </form>

        <div className="mt-1.5">
          <SpaceButtons width={Math.max(184, width - 16)} onNavigateMobile={onNavigate} />
        </div>

        <SidebarRow
          icon={<Archive className="h-3.5 w-3.5" strokeWidth={1.75} />}
          onClick={() => setArchiveOpen(true)}
          className="mt-1"
        >
          Archive &amp; Trash
        </SidebarRow>
      </section>

      <section className="mt-3 px-2">
        <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-cu-text-tertiary">
          Channels
        </p>
        {(channels.data ?? [])
          .filter((channel) => !channel.archivedAt)
          .map((channel) => (
            <SidebarRow
              key={channel.id}
              href={`/${workspaceId}/chat?channel=${channel.id}`}
              icon={<Hash className="h-3.5 w-3.5" strokeWidth={1.75} />}
              onClick={onNavigate}
            >
              {channel.name}
            </SidebarRow>
          ))}
        <form
          className="mt-1 flex gap-1 px-1"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const created = await createChannel({
                workspaceId,
                name: channelName || "Channel",
                kind: "public",
              });
              setChannelName("");
              await queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
              router.push(`/${workspaceId}/chat?channel=${created.id}`);
              onNavigate?.();
            });
          }}
        >
          <input
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-cu-border bg-cu-page px-2 text-[12px] text-cu-text placeholder:text-cu-text-placeholder focus:border-cu-accent focus:outline-none"
            value={channelName}
            onChange={(event) => setChannelName(event.target.value)}
            placeholder="+ Add channel"
            aria-label="New channel"
          />
        </form>
      </section>

      <div className="mt-auto border-t border-cu-border-subtle p-2">
        <button
          type="button"
          data-testid="home-customize-btn"
          className="flex h-7 w-full items-center gap-1.5 rounded-[6px] px-2 text-[12px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text transition-colors"
          onClick={() => openCustomize("navigation")}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
          Customize
        </button>
      </div>

      <ArchiveTrashModal
        open={archiveOpen}
        workspaceId={workspaceId}
        onClose={() => setArchiveOpen(false)}
      />
      <span className="sr-only">{pathname}</span>
    </div>
  );
}
