"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Bookmark,
  Check,
  CheckCheck,
  CheckSquare,
  Clock,
  ExternalLink,
  Inbox as InboxLu,
  MessageSquare,
  Send,
  Settings,
  SlidersHorizontal as Sliders,
  Trash2,
  VolumeX as MuteIcon,
  X,
} from "lucide-react";
import { Icons } from "@/icons/icons";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { InboxItem, listInbox, setInboxRead } from "@/lib/supabase/inbox";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createComment } from "@/lib/supabase/collaboration";
import { createQuickTask, listSavedChatItems, removeSavedChatItem } from "@/lib/supabase/suite";
import {
  NotificationPrefs,
  loadFocusMode,
  loadNotificationPrefs,
  muteInboxTask,
  saveFocusMode,
  saveNotificationPrefs,
} from "@/lib/supabase/productivity";

type Tab = "important" | "other" | "snoozed" | "cleared";

const IMPORTANT = new Set(["assignment", "mention"]);

export default function InboxPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();

  const [tab, setTab] = useState<Tab>("important");
  const [focus, setFocus] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsOverride, setPrefsOverride] = useState<NotificationPrefs | null>(null);
  const [snoozeOpenFor, setSnoozeOpenFor] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replyNotice, setReplyNotice] = useState("");

  const savedChatQuery = useQuery({
    queryKey: ["chatSavedItems", workspaceId],
    queryFn: () => listSavedChatItems(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const prefsQuery = useQuery({
    queryKey: ["notificationPrefs", workspaceId, userId],
    queryFn: () => loadNotificationPrefs(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });
  const prefs = prefsOverride ?? prefsQuery.data ?? {
    notifyInApp: true,
    notifyEmail: false,
    notifyPush: false,
  };

  useEffect(() => {
    if (!workspaceId) return;
    void loadFocusMode(workspaceId).then(setFocus);
  }, [workspaceId]);

  const inbox = useQuery({
    queryKey: ["inbox", workspaceId],
    queryFn: () => listInbox(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session?.access_token) await supabase.realtime.setAuth(data.session.access_token);
      if (!active) return;
      channel = supabase
        .channel(`inbox-${userId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "inbox_items", filter: `recipient_id=eq.${userId}` },
          () => {
            void queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
          }
        )
        .subscribe();
    })();
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [queryClient, userId, workspaceId]);

  const items = inbox.data ?? [];
  const nowIso = new Date().toISOString();
  const unread = items.filter(
    (item) =>
      !item.readAt &&
      !item.clearedAt &&
      !(item.snoozedUntil && item.snoozedUntil > nowIso)
  ).length;
  const visible = items.filter((item) => {
    if (tab === "cleared") return Boolean(item.clearedAt);
    if (item.clearedAt) return false;
    if (tab === "snoozed") return Boolean(item.snoozedUntil && item.snoozedUntil > new Date().toISOString());
    if (item.snoozedUntil && item.snoozedUntil > new Date().toISOString()) return false;
    if (focus) return IMPORTANT.has(item.kind);
    if (tab === "important") return IMPORTANT.has(item.kind);
    return !IMPORTANT.has(item.kind);
  });

  const selectedItem = visible.find((item) => item.id === selectedItemId) ?? visible[0] ?? null;

  const taskPreviewQuery = useQuery({
    queryKey: ["inboxTaskPreview", selectedItem?.taskId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, status, priority, due_date, details, custom_id")
        .eq("id", selectedItem!.taskId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
    enabled: Boolean(selectedItem?.taskId),
  });

  const patch = async (item: InboxItem, change: { read?: boolean; snoozedUntil?: string | null; clearedAt?: string | null }) => {
    const supabase = createClient();
    const db: Record<string, string | null> = {};
    if (change.read !== undefined) db.read_at = change.read ? new Date().toISOString() : null;
    if (change.snoozedUntil !== undefined) db.snoozed_until = change.snoozedUntil;
    if (change.clearedAt !== undefined) db.cleared_at = change.clearedAt;
    await supabase.from("inbox_items").update(db).eq("id", item.id);
    await queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
  };

  const markAll = async () => {
    await Promise.all(visible.filter((item) => !item.readAt).map((item) => setInboxRead(item.id, true)));
    await queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
  };

  const togglePref = async (key: keyof NotificationPrefs) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefsOverride(next);
    if (workspaceId) {
      await saveNotificationPrefs(workspaceId, next);
      await queryClient.invalidateQueries({ queryKey: ["notificationPrefs", workspaceId, userId] });
    }
  };

  return (
    <div className="flex flex-1 flex-col min-w-0 bg-cu-page">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "Inbox", icon: <Icons.InboxIcon className="text-[14px]" /> },
          ]}
        />
        <span
          data-testid="inbox-unread"
          className="rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-xs font-semibold text-cu-accent-text"
        >
          {unread} unread
        </span>
      </WidgetHeader>

      {/* Split-Pane ClickUp Inbox */}
      <div className="flex flex-1 min-h-0 min-w-0">
        {/* Left List Pane */}
        <div className="flex w-full lg:w-[54%] flex-col border-r border-cu-border min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cu-border px-4 py-3">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-semibold text-cu-text">Inbox</h1>
              <div className="flex items-center gap-1">
                {(["important", "other", "snoozed", "cleared"] as Tab[]).map((name) => (
                  <button
                    key={name}
                    type="button"
                    data-testid={`inbox-tab-${name}`}
                    onClick={() => setTab(name)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      tab === name
                        ? "bg-cu-accent text-white"
                        : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                    }`}
                  >
                    {name === "important" ? "Important" : name === "other" ? "Other" : name === "snoozed" ? "Later" : "Cleared"}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void markAll()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mark all read</span>
              </button>
              <button
                type="button"
                data-testid="inbox-focus"
                onClick={() => {
                  const next = !focus;
                  setFocus(next);
                  if (workspaceId) void saveFocusMode(workspaceId, next);
                }}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors ${
                  focus
                    ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                    : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                <Sliders className="h-3 w-3" />
                <span>{focus ? "Exit focus" : "Focus mode"}</span>
              </button>
              <button
                type="button"
                data-testid="inbox-prefs-open"
                aria-label="Notification preferences"
                onClick={() => setPrefsOpen(true)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <ul className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-cu-border">
            {tab === "snoozed" && (savedChatQuery.data ?? []).length > 0 ? (
              <li className="bg-cu-surface/60 px-4 py-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-cu-accent-text">
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Saved from Chat ({(savedChatQuery.data ?? []).length})</span>
                </div>
                <div className="space-y-1.5">
                  {(savedChatQuery.data ?? []).map((saved) => (
                    <div
                      key={saved.id}
                      data-testid="inbox-saved-chat-item"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-page px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-semibold uppercase text-cu-text-muted">
                          #{saved.channelName}
                        </span>
                        <p className="truncate text-sm font-medium text-cu-text">{saved.messageBody}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Link
                          href={`/${workspaceId}/chat`}
                          className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-surface px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <MessageSquare className="h-3 w-3" /> Open
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            void createQuickTask(
                              workspaceId,
                              saved.messageBody.slice(0, 120),
                              saved.messageBody
                            ).then(() => setReplyNotice("Created task from saved chat message."))
                          }
                          className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-surface px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <CheckSquare className="h-3 w-3" /> Task
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void removeSavedChatItem(saved.id).then(() =>
                              queryClient.invalidateQueries({ queryKey: ["chatSavedItems", workspaceId] })
                            )
                          }
                          className="inline-flex h-6 items-center rounded border border-cu-border bg-cu-surface px-2 text-[11px] text-cu-text-muted hover:text-red-500"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </li>
            ) : null}
            {visible.length === 0 && !(tab === "snoozed" && (savedChatQuery.data ?? []).length > 0) ? (
              <li className="flex flex-col items-center justify-center py-16 px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cu-surface border border-cu-border text-cu-text-muted mb-3">
                  <InboxLu className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-cu-text">All caught up</p>
                <p className="text-xs text-cu-text-muted mt-1">No notifications in this tab.</p>
              </li>
            ) : (
              visible.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <li
                    key={item.id}
                    data-testid="inbox-item"
                    data-read={item.readAt ? "true" : "false"}
                    onClick={() => setSelectedItemId(item.id)}
                    className={`group cursor-pointer px-4 py-3 transition-colors ${
                      isSelected
                        ? "bg-cu-accent-soft/45"
                        : item.readAt
                          ? "bg-cu-page hover:bg-cu-hover/60"
                          : "bg-cu-surface/80 hover:bg-cu-hover"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {!item.readAt && <span className="h-2 w-2 rounded-full bg-cu-accent shrink-0" />}
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">
                            {item.kind.replace("_", " ")}
                          </span>
                        </div>
                        {item.taskId ? (
                          <Link
                            href={item.commentId ? `/t/${item.taskId}#comment-${item.commentId}` : `/t/${item.taskId}`}
                            onClick={(e) => e.stopPropagation()}
                            className={`mt-0.5 block truncate text-sm hover:underline ${
                              item.readAt ? "font-normal text-cu-text-secondary" : "font-semibold text-cu-text"
                            }`}
                          >
                            {item.title}
                          </Link>
                        ) : (
                          <p className={`mt-0.5 truncate text-sm ${item.readAt ? "font-normal text-cu-text-secondary" : "font-semibold text-cu-text"}`}>
                            {item.title}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          data-testid={item.readAt ? "inbox-mark-unread" : "inbox-mark-read"}
                          onClick={() => void patch(item, { read: !item.readAt })}
                          className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                        >
                          <Check className="h-3 w-3" />
                          <span>{item.readAt ? "Mark unread" : "Mark read"}</span>
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setSnoozeOpenFor((cur) => (cur === item.id ? null : item.id))}
                            className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                          >
                            <Clock className="h-3 w-3" />
                            <span>Snooze</span>
                          </button>
                          {snoozeOpenFor === item.id ? (
                            <div className="absolute right-0 top-full z-30 mt-1 w-36 rounded-lg border border-cu-border bg-cu-elevated p-1 shadow-cu-3 text-[11px]">
                              {[
                                { label: "Later today (+3h)", ms: 3 * 3600 * 1000 },
                                { label: "Tomorrow (+1d)", ms: 86400 * 1000 },
                                { label: "Next week (+7d)", ms: 7 * 86400 * 1000 },
                              ].map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => {
                                    setSnoozeOpenFor(null);
                                    void patch(item, {
                                      snoozedUntil: new Date(Date.now() + preset.ms).toISOString(),
                                    });
                                  }}
                                  className="flex w-full rounded px-2 py-1 text-left text-cu-text hover:bg-cu-hover"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        {item.taskId ? (
                          <button
                            type="button"
                            data-testid="inbox-mute"
                            onClick={() =>
                              void muteInboxTask(workspaceId, item.taskId || "").then(() => {
                                void queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
                                void queryClient.invalidateQueries({ queryKey: ["rail-unread"] });
                              })
                            }
                            className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                          >
                            <MuteIcon className="h-3 w-3" />
                            <span>Mute</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void patch(item, { clearedAt: item.clearedAt ? null : new Date().toISOString() })}
                          className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{item.clearedAt ? "Restore" : "Clear"}</span>
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="border-t border-cu-border bg-cu-surface px-4 py-2 flex items-center justify-between gap-2">
            <p data-testid="inbox-nyi" className="text-[11px] text-cu-text-muted">
              Not Yet Implemented: email and browser push delivery (preferences saved below).
            </p>
          </div>
        </div>

        {/* Right Contextual Preview Pane */}
        <aside className="hidden lg:flex flex-1 flex-col bg-cu-surface/40 p-6 overflow-y-auto custom-scrollbar">
          {selectedItem ? (
            <div className="rounded-xl border border-cu-border bg-cu-page p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase text-cu-accent-text">
                    {selectedItem.kind.replace("_", " ")}
                  </span>
                  <h2 className="mt-2 text-base font-semibold text-cu-text">{selectedItem.title}</h2>
                </div>
                {selectedItem.taskId && (
                  <Link
                    href={selectedItem.commentId ? `/t/${selectedItem.taskId}#comment-${selectedItem.commentId}` : `/t/${selectedItem.taskId}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
                  >
                    <span>Open Task</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>

              {selectedItem.taskId && taskPreviewQuery.data ? (
                <div className="space-y-3 border-t border-cu-border pt-4 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-cu-surface p-2.5">
                      <p className="text-[11px] text-cu-text-muted">Status</p>
                      <p className="mt-0.5 font-semibold uppercase text-cu-text">
                        {String(taskPreviewQuery.data.status).replace("_", " ")}
                      </p>
                    </div>
                    <div className="rounded-lg bg-cu-surface p-2.5">
                      <p className="text-[11px] text-cu-text-muted">Priority</p>
                      <p className="mt-0.5 font-semibold capitalize text-cu-text">
                        {taskPreviewQuery.data.priority ? String(taskPreviewQuery.data.priority) : "None"}
                      </p>
                    </div>
                  </div>
                  {taskPreviewQuery.data.due_date && (
                    <p className="text-cu-text-secondary">
                      Due: <strong className="text-cu-text">{String(taskPreviewQuery.data.due_date).slice(0, 10)}</strong>
                    </p>
                  )}
                  {taskPreviewQuery.data.details && (
                    <div className="rounded-lg border border-cu-border bg-cu-surface p-3 text-cu-text-secondary">
                      {String(taskPreviewQuery.data.details)}
                    </div>
                  )}

                  {/* Inline quick reply directly from Inbox preview */}
                  <form
                    className="space-y-2 border-t border-cu-border pt-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyDraft.trim() || !selectedItem.taskId) return;
                      void createComment({
                        workspaceId,
                        taskId: selectedItem.taskId,
                        bodyHtml: `<p>${replyDraft.trim()}</p>`,
                      }).then(async () => {
                        setReplyDraft("");
                        setReplyNotice("Reply posted to task.");
                        await patch(selectedItem, { read: true });
                      });
                    }}
                  >
                    <label className="block text-[11px] font-semibold text-cu-text-secondary">
                      Quick reply to task
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        data-testid="inbox-inline-reply"
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder="Write a comment…"
                        className="h-8 flex-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!replyDraft.trim()}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
                      >
                        <Send className="h-3 w-3" />
                        Reply
                      </button>
                    </div>
                    {replyNotice ? <p className="text-[11px] text-emerald-600">{replyNotice}</p> : null}
                  </form>
                </div>
              ) : (
                <p className="text-xs text-cu-text-muted">
                  Select a task notification on the left to inspect its status, priority, and details.
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Bell className="h-8 w-8 text-cu-text-muted mb-2" />
              <p className="text-sm font-medium text-cu-text">Notification Preview</p>
              <p className="text-xs text-cu-text-muted mt-1">Select a notification to preview its task context.</p>
            </div>
          )}
        </aside>
      </div>

      {/* Notification Preferences Modal */}
      {prefsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setPrefsOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-xl border border-cu-border bg-cu-elevated p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-cu-text">Notification Preferences</h2>
              <button type="button" onClick={() => setPrefsOpen(false)} className="rounded p-1 text-cu-text-muted hover:bg-cu-hover">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <label className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2.5 cursor-pointer">
                <span>In-app notifications</span>
                <input
                  type="checkbox"
                  data-testid="pref-in-app"
                  checked={prefs.notifyInApp}
                  onChange={() => void togglePref("notifyInApp")}
                  className="h-4 w-4 accent-cu-accent"
                />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2.5 cursor-pointer">
                <span>Email notifications (saved preference; external SMTP not configured)</span>
                <input
                  type="checkbox"
                  data-testid="pref-email"
                  data-loaded={prefsQuery.isSuccess ? "true" : "false"}
                  checked={prefs.notifyEmail}
                  onChange={() => void togglePref("notifyEmail")}
                  className="h-4 w-4 accent-cu-accent"
                />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2.5 cursor-pointer">
                <span>Browser push notifications (saved preference; VAPID not configured)</span>
                <input
                  type="checkbox"
                  data-testid="pref-push"
                  checked={prefs.notifyPush}
                  onChange={() => void togglePref("notifyPush")}
                  className="h-4 w-4 accent-cu-accent"
                />
              </label>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setPrefsOpen(false)} className="rounded-lg bg-cu-accent px-4 py-1.5 text-xs font-semibold text-white">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
