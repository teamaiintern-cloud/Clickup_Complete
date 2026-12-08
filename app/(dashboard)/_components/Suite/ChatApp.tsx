"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  CheckSquare,
  Edit3,
  Forward,
  Hash,
  Lock,
  MessageSquare,
  Pin,
  Send,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import {
  addChannelMember,
  createChannel,
  createQuickTask,
  dispatchDueScheduledMessages,
  listChannelMembers,
  listChannels,
  listMessages,
  listMessageStamps,
  listReactions,
  listReads,
  listSavedChatItems,
  markChannelRead,
  removeChannelMember,
  removeSavedChatItem,
  saveChatMessageForLater,
  sendMessage,
  signedChatFile,
  toggleReaction,
  updateChannel,
  updateMessage,
  uploadChatFile,
  type ChatChannel,
  type ChatMessage,
} from "@/lib/supabase/suite";
import { EmptyCreate, fieldClass, PrimaryButton } from "./HubFrame";

const EMOJIS = ["👍", "❤️", "🎉", "🔥", "👀", "🚀"];

export function ChatApp({ workspaceId, initialChannelId = "" }: { workspaceId: string; initialChannelId?: string }) {
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();
  const hierarchy = useWorkspaceHierarchy(workspaceId);
  const [channelId, setChannelId] = useState(initialChannelId);
  useEffect(() => {
    if (initialChannelId) setChannelId(initialChannelId);
  }, [initialChannelId]);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);
  const [body, setBody] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"text" | "code">("text");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [quoteId, setQuoteId] = useState<string | null>(null);

  // Decoupled Create-Channel vs Manage-Channel state
  const [createName, setCreateName] = useState("");
  const [channelKind, setChannelKind] = useState<"public" | "private" | "list" | "dm" | "group">("public");
  const [createTopic, setCreateTopic] = useState("");
  const [createMemberId, setCreateMemberId] = useState("");
  const [createListId, setCreateListId] = useState("");
  const [createSpaceId, setCreateSpaceId] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [manageMemberId, setManageMemberId] = useState("");

  // Edit / Forward / Reaction state
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [forwardTargetId, setForwardTargetId] = useState("");

  const [typing, setTyping] = useState<string[]>([]);
  const [online, setOnline] = useState<string[]>([]);
  const [scheduleAt, setScheduleAt] = useState("");
  const channelNameInputRef = useRef<HTMLInputElement>(null);
  const chatChannelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const lastTypingSentRef = useRef(0);
  const typingTimersRef = useRef<Map<string, number>>(new Map());

  const channels = useQuery({
    queryKey: ["channels", workspaceId],
    queryFn: () => listChannels(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["chatPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const messages = useQuery({
    queryKey: ["messages", channelId],
    queryFn: () => listMessages(channelId),
    enabled: Boolean(channelId),
  });
  const reactions = useQuery({
    queryKey: ["reactions", channelId],
    queryFn: () => listReactions(channelId),
    enabled: Boolean(channelId),
  });
  const channelIdsKey = (channels.data ?? []).map((c) => c.id).join(",");
  const stamps = useQuery({
    queryKey: ["messageStamps", workspaceId, channelIdsKey],
    queryFn: () => listMessageStamps((channels.data ?? []).map((channel) => channel.id)),
    enabled: Boolean(channels.data?.length),
  });
  const reads = useQuery({
    queryKey: ["reads", workspaceId],
    queryFn: () => listReads(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const savedItems = useQuery({
    queryKey: ["chatSavedItems", workspaceId],
    queryFn: () => listSavedChatItems(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["channelMembers", channelId],
    queryFn: () => listChannelMembers(channelId),
    enabled: Boolean(channelId),
  });

  const active = (channels.data ?? []).find((channel) => channel.id === channelId) ?? null;

  useEffect(() => {
    if (!channelId && channels.data?.[0]) {
      setChannelId(channels.data[0].id);
    }
  }, [channelId, channels.data]);

  useEffect(() => {
    setEditTopic(active?.topic ?? "");
  }, [active?.id, active?.topic]);

  // Periodically dispatch any due scheduled messages
  useEffect(() => {
    if (!workspaceId) return;
    const tick = () => {
      void dispatchDueScheduledMessages(workspaceId).then((count) => {
        if (count > 0) {
          void queryClient.invalidateQueries({ queryKey: ["messages"] });
          void queryClient.invalidateQueries({ queryKey: ["messageStamps", workspaceId] });
        }
      });
    };
    tick();
    const interval = window.setInterval(tick, 30000);
    return () => window.clearInterval(interval);
  }, [workspaceId, queryClient]);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const person of people.data ?? []) {
      map.set(person.id, person.signUpFullName || person.signUpEmail || "Member");
    }
    return map;
  }, [people.data]);

  const savedMessageMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of savedItems.data ?? []) {
      map.set(item.messageId, item.id);
    }
    return map;
  }, [savedItems.data]);

  // Workspace-wide presence + live unread subscription across all channels
  useEffect(() => {
    if (!workspaceId || !userId) return;
    const supabase = createClient();
    const wsChannel = supabase
      .channel(`chat-ws-live:${workspaceId}`, {
        config: { presence: { key: userId } },
      })
      .on("presence", { event: "sync" }, () => {
        setOnline(Object.keys(wsChannel.presenceState()));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["messageStamps", workspaceId] });
        void queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
        void queryClient.invalidateQueries({ queryKey: ["rail-unread"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_channels", filter: `workspace_id=eq.${workspaceId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await wsChannel.track({ userId });
        }
      });

    return () => {
      void supabase.removeChannel(wsChannel);
    };
  }, [workspaceId, userId, queryClient]);

  // Active channel live messages, reactions & typing indicator
  useEffect(() => {
    if (!channelId) return;
    let activeFlag = true;
    const supabase = createClient();
    const timers = typingTimersRef.current;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!activeFlag) return;
      if (data.session?.access_token) {
        await supabase.realtime.setAuth(data.session.access_token);
      }
      if (!activeFlag) return;

      channel = supabase
        .channel(`chat:${channelId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "chat_messages", filter: `channel_id=eq.${channelId}` },
          () => {
            void queryClient.invalidateQueries({ queryKey: ["messages", channelId] });
            void queryClient.invalidateQueries({ queryKey: ["messageStamps", workspaceId] });
            void markChannelRead(channelId).then(() =>
              queryClient.invalidateQueries({ queryKey: ["reads", workspaceId] })
            );
          }
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_reactions" }, () => {
          void queryClient.invalidateQueries({ queryKey: ["reactions", channelId] });
        })
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          const nameText = String((payload as { name?: string }).name ?? "");
          if (!nameText) return;
          setTyping((current) => Array.from(new Set([...current, nameText])));
          const existing = timers.get(nameText);
          if (existing) window.clearTimeout(existing);
          const nextTimer = window.setTimeout(() => {
            timers.delete(nameText);
            setTyping((current) => current.filter((item) => item !== nameText));
          }, 2000);
          timers.set(nameText, nextTimer);
        })
        .subscribe();

      chatChannelRef.current = channel;
    })();

    void markChannelRead(channelId).then(() => {
      void queryClient.invalidateQueries({ queryKey: ["reads", workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ["rail-unread"] });
    });

    return () => {
      activeFlag = false;
      setTyping([]);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      if (chatChannelRef.current === channel) {
        chatChannelRef.current = null;
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, [channelId, queryClient, workspaceId]);

  const visibleMessages = (messages.data ?? []).filter((message) => {
    if (message.deletedAt) return false;
    if (message.scheduledAt && Date.parse(message.scheduledAt) > Date.now() && message.authorId !== userId) {
      return false;
    }
    if (threadId) return message.id === threadId || message.parentId === threadId;
    if (message.parentId) return false;
    if (!search.trim()) return true;
    return message.body.toLowerCase().includes(search.trim().toLowerCase());
  });

  const unreadFor = (channel: ChatChannel) => {
    if (channel.id === channelId) return 0;
    const read = (reads.data ?? []).find((row) => row.channelId === channel.id);
    const stamp = read ? Date.parse(read.lastReadAt) : 0;
    return (stamps.data ?? []).filter((message) => {
      if (message.channelId !== channel.id || message.isDraft || message.authorId === userId) return false;
      if (message.scheduledAt && Date.parse(message.scheduledAt) > Date.now()) return false;
      return Date.parse(message.createdAt) > stamp;
    }).length;
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    await run(async () => {
      const created = await createChannel({
        workspaceId,
        name: createName || (channelKind === "dm" ? "Direct message" : "Channel"),
        kind: channelKind,
        topic: createTopic,
        listId: channelKind === "list" && createListId ? createListId : null,
        spaceId: channelKind === "list" && createSpaceId ? createSpaceId : null,
        memberIds: createMemberId ? [createMemberId] : [],
      });
      setCreateName("");
      setCreateTopic("");
      setCreateMemberId("");
      setChannelId(created.id);
      await queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
    });
  };

  const publish = async (draft: boolean) => {
    if (!channelId || !body.trim()) return;
    await run(async () => {
      await sendMessage({
        channelId,
        body,
        kind,
        parentId: threadId,
        quoteMessageId: quoteId,
        mentionIds: manageMemberId && body.includes("@") ? [manageMemberId] : [],
        isDraft: draft,
        scheduledAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
      });
      setBody("");
      setQuoteId(null);
      setScheduleAt("");
      await queryClient.invalidateQueries({ queryKey: ["messages", channelId] });
      await queryClient.invalidateQueries({ queryKey: ["messageStamps", workspaceId] });
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file || !channelId) return;
    await run(async () => {
      const uploaded = await uploadChatFile(channelId, file);
      await sendMessage({
        channelId,
        body: uploaded.name,
        attachmentPath: uploaded.path,
        attachmentName: uploaded.name,
      });
      await queryClient.invalidateQueries({ queryKey: ["messages", channelId] });
    });
  };

  const lists = (hierarchy.data?.lists ?? []).filter((l) => !l.archivedAt);
  const spaces = hierarchy.data?.spaces ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-cu-page">
      {error ? (
        <div role="alert" className="border-b border-red-300 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div
          data-testid="chat-notice"
          className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>
            {notice.text}{" "}
            {notice.href ? (
              <Link href={notice.href} className="font-semibold underline">
                Open
              </Link>
            ) : null}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[252px_1fr]">
        {/* Left Channels Rail */}
        <aside className="flex flex-col border-b border-cu-border bg-cu-sidebar p-3 md:border-b-0 md:border-r overflow-y-auto custom-scrollbar">
          <form onSubmit={create} className="space-y-1.5 pb-3 border-b border-cu-border">
            <input
              ref={channelNameInputRef}
              className={`${fieldClass} w-full`}
              value={createName}
              onChange={(event) => setCreateName(event.target.value)}
              placeholder="Channel name"
              aria-label="Channel name"
            />
            <select
              className={`${fieldClass} w-full`}
              value={channelKind}
              onChange={(event) => setChannelKind(event.target.value as typeof channelKind)}
              aria-label="Channel type"
            >
              <option value="public">Public channel</option>
              <option value="private">Private channel</option>
              <option value="list">List / Space channel</option>
              <option value="dm">Direct message</option>
              <option value="group">Group message</option>
            </select>
            {channelKind === "list" ? (
              <div className="grid grid-cols-2 gap-1">
                <select
                  className={fieldClass}
                  value={createSpaceId}
                  onChange={(e) => setCreateSpaceId(e.target.value)}
                  aria-label="Link space"
                >
                  <option value="">Space…</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  className={fieldClass}
                  value={createListId}
                  onChange={(e) => setCreateListId(e.target.value)}
                  aria-label="Link list"
                >
                  <option value="">List…</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
            ) : null}
            <input
              className={`${fieldClass} w-full`}
              value={createTopic}
              onChange={(event) => setCreateTopic(event.target.value)}
              placeholder="Topic"
              aria-label="Topic"
            />
            <select
              className={`${fieldClass} w-full`}
              value={createMemberId}
              onChange={(event) => setCreateMemberId(event.target.value)}
              aria-label="Member"
            >
              <option value="">Add a member</option>
              {(people.data ?? []).map((person) => (
                <option key={person.id} value={person.id}>
                  {person.signUpFullName || person.signUpEmail}
                </option>
              ))}
            </select>
            <PrimaryButton type="submit">Create</PrimaryButton>
          </form>

          <div className="mt-3 flex-1 space-y-1">
            {(channels.data ?? []).length === 0 ? (
              <p className="text-xs text-cu-text-muted">No channels yet.</p>
            ) : null}
            {(channels.data ?? []).map((channel) => {
              const badge = unreadFor(channel);
              return (
                <button
                  key={channel.id}
                  type="button"
                  data-testid="chat-channel-btn"
                  data-channel-name={channel.name}
                  onClick={() => {
                    setChannelId(channel.id);
                    setThreadId(null);
                  }}
                  className={`flex h-8 w-full items-center justify-between gap-1.5 rounded-md px-2 text-left text-xs transition-colors ${
                    channelId === channel.id
                      ? "bg-cu-accent text-white font-medium"
                      : "text-cu-text hover:bg-cu-hover"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {channel.visibility === "private" ? (
                      <Lock className="h-3 w-3 shrink-0 opacity-75" />
                    ) : (
                      <Hash className="h-3 w-3 shrink-0 opacity-75" />
                    )}
                    <span className="truncate">
                      {channel.archivedAt ? "Archived · " : ""}
                      {channel.name}
                    </span>
                  </span>
                  {badge > 0 ? (
                    <span
                      data-testid="chat-channel-unread"
                      className="rounded-full bg-red-500 px-1.5 py-0.2 text-[10px] font-bold text-white"
                    >
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-cu-border pt-2 text-[11px] text-cu-text-muted">
            <span>Online {online.length}</span>
            <Link href={`/${workspaceId}/inbox`} className="text-cu-accent-text hover:underline">
              Saved ({(savedItems.data ?? []).length})
            </Link>
          </div>
        </aside>

        {/* Main Chat Thread Area */}
        <section className="flex min-h-0 flex-col">
          {!active ? (
            <div className="p-6">
              <EmptyCreate
                title="Start a conversation"
                body="Create a public or private channel, a list channel, a direct message, or a group."
                label="Create first channel"
                onClick={() => channelNameInputRef.current?.focus()}
              />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-cu-border bg-cu-surface/50 px-3 py-2 text-xs">
                <strong className="text-cu-text">{active.name}</strong>
                <span className="rounded bg-cu-surface px-1.5 py-0.5 text-[10px] uppercase text-cu-text-muted">
                  {active.kind}
                </span>
                {active.listId ? (
                  <Link
                    href={`/${workspaceId}/l/${active.listId}`}
                    className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text hover:underline"
                  >
                    Linked List
                  </Link>
                ) : null}
                <input
                  className={fieldClass}
                  value={editTopic}
                  onChange={(event) => setEditTopic(event.target.value)}
                  aria-label="Edit topic"
                  placeholder="Channel topic"
                />
                <button
                  type="button"
                  className="h-7 rounded border border-cu-border bg-cu-page px-2 text-cu-text-secondary hover:bg-cu-hover"
                  onClick={() =>
                    void run(() =>
                      updateChannel(active.id, { topic: editTopic }).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] })
                      )
                    )
                  }
                >
                  Save topic
                </button>
                <select
                  className={fieldClass}
                  value={manageMemberId}
                  onChange={(e) => setManageMemberId(e.target.value)}
                  aria-label="Manage channel member"
                >
                  <option value="">Member…</option>
                  {(people.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.signUpFullName || p.signUpEmail}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="h-7 rounded border border-cu-border bg-cu-page px-2 text-cu-text-secondary hover:bg-cu-hover"
                  onClick={() =>
                    void run(async () => {
                      if (manageMemberId) {
                        await addChannelMember(active.id, manageMemberId);
                        await queryClient.invalidateQueries({ queryKey: ["channelMembers", channelId] });
                      }
                    })
                  }
                >
                  Add member
                </button>
                <button
                  type="button"
                  className="h-7 rounded border border-cu-border bg-cu-page px-2 text-cu-text-secondary hover:bg-cu-hover"
                  onClick={() =>
                    void run(async () => {
                      if (manageMemberId) {
                        await removeChannelMember(active.id, manageMemberId);
                        await queryClient.invalidateQueries({ queryKey: ["channelMembers", channelId] });
                      }
                    })
                  }
                >
                  Remove member
                </button>
                <button
                  type="button"
                  className="h-7 rounded border border-cu-border bg-cu-page px-2 text-cu-text-secondary hover:bg-cu-hover"
                  onClick={() =>
                    void run(() =>
                      updateChannel(active.id, { archivedAt: active.archivedAt ? null : new Date().toISOString() }).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] })
                      )
                    )
                  }
                >
                  {active.archivedAt ? "Unarchive" : "Archive"}
                </button>
                <input
                  className={`${fieldClass} ml-auto`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search messages"
                  aria-label="Search messages"
                />
              </div>

              <p className="border-b border-cu-border/60 px-3 py-1 text-[11px] text-cu-text-muted">
                Members {(members.data ?? []).map((id) => names.get(id) ?? id).join(", ") || "all workspace"}
                {typing.length > 0 ? ` · Typing: ${typing.join(", ")}` : ""}
              </p>

              {/* Channel-picker Forward bar */}
              {forwardingMsg ? (
                <div className="flex flex-wrap items-center gap-2 border-b border-cu-accent/40 bg-cu-accent-soft/40 px-3 py-2 text-xs">
                  <span className="font-medium text-cu-text">
                    Forward “{forwardingMsg.body.slice(0, 48)}” to:
                  </span>
                  <select
                    aria-label="Forward target channel"
                    value={forwardTargetId}
                    onChange={(e) => setForwardTargetId(e.target.value)}
                    className="h-7 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                  >
                    {(channels.data ?? []).map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const dest = forwardTargetId || active.id;
                      void run(async () => {
                        await sendMessage({
                          channelId: dest,
                          body: forwardingMsg.body,
                          forwardMessageId: forwardingMsg.id,
                        });
                        setForwardingMsg(null);
                        setNotice({ text: "Message forwarded." });
                        await queryClient.invalidateQueries({ queryKey: ["messages", dest] });
                      });
                    }}
                    className="h-7 rounded bg-cu-accent px-2.5 font-semibold text-white"
                  >
                    Send forward
                  </button>
                  <button
                    type="button"
                    onClick={() => setForwardingMsg(null)}
                    className="text-cu-text-muted hover:text-cu-text"
                  >
                    Cancel
                  </button>
                </div>
              ) : null}

              {/* Message Feed */}
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3 custom-scrollbar">
                {visibleMessages.map((message) => {
                  const savedId = savedMessageMap.get(message.id) ?? null;
                  const isOwn = message.authorId === userId;
                  return (
                    <MessageRow
                      key={message.id}
                      message={message}
                      author={names.get(message.authorId) ?? "Member"}
                      isOwn={isOwn}
                      isSaved={Boolean(savedId)}
                      isEditing={editingMsgId === message.id}
                      editingDraft={editingDraft}
                      onEditingDraft={setEditingDraft}
                      onStartEdit={() => {
                        setEditingMsgId(message.id);
                        setEditingDraft(message.body);
                      }}
                      onCancelEdit={() => setEditingMsgId(null)}
                      onSaveEdit={() => {
                        const nextBody = editingDraft.trim();
                        if (!nextBody) return;
                        void run(async () => {
                          await updateMessage(message.id, {
                            body: nextBody,
                            editedAt: new Date().toISOString(),
                          });
                          setEditingMsgId(null);
                          await queryClient.invalidateQueries({ queryKey: ["messages", channelId] });
                        });
                      }}
                      onDelete={() =>
                        void run(() =>
                          updateMessage(message.id, { deletedAt: new Date().toISOString() }).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["messages", channelId] })
                          )
                        )
                      }
                      reactions={(reactions.data ?? []).filter((row) => row.messageId === message.id)}
                      onReply={() => setThreadId(message.parentId ?? message.id)}
                      onQuote={() => setQuoteId(message.id)}
                      onPin={() =>
                        void run(() =>
                          updateMessage(message.id, { isPinned: !message.isPinned }).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["messages", channelId] })
                          )
                        )
                      }
                      onReact={(emoji) =>
                        void run(() =>
                          toggleReaction(message.id, emoji).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["reactions", channelId] })
                          )
                        )
                      }
                      onForward={() => {
                        setForwardingMsg(message);
                        setForwardTargetId(active.id);
                      }}
                      onSaveForLater={() =>
                        void run(async () => {
                          if (savedId) {
                            await removeSavedChatItem(savedId);
                            setNotice({ text: "Removed from Inbox Later." });
                          } else {
                            await saveChatMessageForLater(workspaceId, active.id, message.id);
                            setNotice({ text: "Saved to Inbox Later.", href: `/${workspaceId}/inbox` });
                          }
                          await queryClient.invalidateQueries({ queryKey: ["chatSavedItems", workspaceId] });
                        })
                      }
                      onTask={() =>
                        void run(async () => {
                          const task = await createQuickTask(
                            workspaceId,
                            message.body.slice(0, 120),
                            message.body
                          );
                          setNotice({ text: `Task created from message.`, href: `/t/${task.id}` });
                        })
                      }
                      onSendDraft={() =>
                        void run(() =>
                          updateMessage(message.id, { isDraft: false }).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["messages", channelId] })
                          )
                        )
                      }
                    />
                  );
                })}
              </div>

              {/* Composer */}
              <form
                className="flex flex-wrap items-center gap-2 border-t border-cu-border bg-cu-surface/40 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void publish(false);
                }}
              >
                <select
                  className={fieldClass}
                  value={kind}
                  onChange={(event) => setKind(event.target.value as "text" | "code")}
                  aria-label="Message kind"
                >
                  <option value="text">Text</option>
                  <option value="code">Code</option>
                </select>
                <input
                  data-testid="chat-composer"
                  className={`${fieldClass} min-w-[180px] flex-1`}
                  value={body}
                  aria-label="Message"
                  placeholder={quoteId ? "Quote reply" : threadId ? "Reply in thread…" : "Message"}
                  onChange={(event) => {
                    setBody(event.target.value);
                    const now = Date.now();
                    if (chatChannelRef.current && now - lastTypingSentRef.current >= 1200) {
                      lastTypingSentRef.current = now;
                      void chatChannelRef.current.send({
                        type: "broadcast",
                        event: "typing",
                        payload: { name: names.get(userId ?? "") ?? "Someone" },
                      });
                    }
                  }}
                />
                <input
                  className={fieldClass}
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(event) => setScheduleAt(event.target.value)}
                  aria-label="Schedule send"
                />
                <input type="file" aria-label="Attachment" onChange={(event) => void onFile(event.target.files?.[0])} className="max-w-[160px] text-[11px]" />
                <button
                  type="button"
                  className="h-8 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text-secondary hover:bg-cu-hover"
                  onClick={() => void publish(true)}
                >
                  Save draft
                </button>
                <PrimaryButton type="submit" data-testid="chat-send">
                  <span className="inline-flex items-center gap-1">
                    <Send className="h-3 w-3" />
                    Send
                  </span>
                </PrimaryButton>
                {threadId ? (
                  <button type="button" className="text-xs text-cu-accent-text hover:underline" onClick={() => setThreadId(null)}>
                    Close thread
                  </button>
                ) : null}
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function MessageRow({
  message,
  author,
  isOwn,
  isSaved,
  isEditing,
  editingDraft,
  onEditingDraft,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  reactions,
  onReply,
  onQuote,
  onPin,
  onReact,
  onForward,
  onSaveForLater,
  onTask,
  onSendDraft,
}: {
  message: ChatMessage;
  author: string;
  isOwn: boolean;
  isSaved: boolean;
  isEditing: boolean;
  editingDraft: string;
  onEditingDraft: (v: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  reactions: { emoji: string }[];
  onReply: () => void;
  onQuote: () => void;
  onPin: () => void;
  onReact: (emoji: string) => void;
  onForward: () => void;
  onSaveForLater: () => void;
  onTask: () => void;
  onSendDraft: () => void;
}) {
  const [url, setUrl] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!message.attachmentPath) return;
    void signedChatFile(message.attachmentPath).then(setUrl).catch(() => setUrl(""));
  }, [message.attachmentPath]);

  const groupedReactions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of reactions) {
      counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [reactions]);

  return (
    <article
      data-testid="chat-message"
      className="rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <strong className="text-cu-text">{author}</strong>
          <span className="text-[10px] text-cu-text-muted">
            {message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
          </span>
        </div>
        <span className="text-[11px] text-cu-text-muted">
          {message.isPinned ? "Pinned · " : ""}
          {message.isDraft ? "Draft · " : ""}
          {message.scheduledAt ? `Scheduled ${message.scheduledAt.slice(0, 16)} · ` : ""}
          {message.editedAt ? "(edited) · " : ""}
          {message.kind === "code" ? "Code · " : ""}
          {message.forwardMessageId ? "Forwarded · " : ""}
          {message.quoteMessageId ? "Quote · " : ""}
        </span>
      </div>

      {isEditing ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            value={editingDraft}
            onChange={(e) => onEditingDraft(e.target.value)}
            aria-label="Edit message"
            className="h-7 flex-1 rounded border border-cu-accent bg-cu-page px-2 text-xs text-cu-text"
          />
          <button
            type="button"
            onClick={onSaveEdit}
            className="h-7 rounded bg-cu-accent px-2 text-[11px] font-semibold text-white"
          >
            Save
          </button>
          <button type="button" onClick={onCancelEdit} className="text-[11px] text-cu-text-muted">
            Cancel
          </button>
        </div>
      ) : message.kind === "code" ? (
        <pre className="mt-1 overflow-x-auto rounded bg-cu-page p-2 font-mono text-cu-text">{message.body}</pre>
      ) : (
        <p className="mt-1 whitespace-pre-wrap text-cu-text">{message.body}</p>
      )}

      {url ? (
        <Link href={url} target="_blank" className="mt-1 inline-block text-cu-accent-text hover:underline">
          {message.attachmentName || "Attachment"}
        </Link>
      ) : null}

      {groupedReactions.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {groupedReactions.map(([emoji, count]) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onReact(emoji)}
              className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] hover:border-cu-accent"
            >
              <span>{emoji}</span>
              <span className="text-cu-text-muted">{count}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-cu-text-secondary">
        <button type="button" onClick={onReply} className="inline-flex items-center gap-0.5 hover:text-cu-text">
          <MessageSquare className="h-3 w-3" /> Thread
        </button>
        <button type="button" onClick={onQuote} className="hover:text-cu-text">Quote</button>
        <button type="button" onClick={onForward} className="inline-flex items-center gap-0.5 hover:text-cu-text">
          <Forward className="h-3 w-3" /> Forward
        </button>
        <button type="button" onClick={onPin} className="inline-flex items-center gap-0.5 hover:text-cu-text">
          <Pin className="h-3 w-3" /> {message.isPinned ? "Unpin" : "Pin"}
        </button>
        <div className="relative">
          <button type="button" onClick={() => setPickerOpen((v) => !v)} className="hover:text-cu-text">
            React
          </button>
          {pickerOpen ? (
            <div className="absolute bottom-full left-0 z-20 mb-1 flex items-center gap-1 rounded-full border border-cu-border bg-cu-elevated px-2 py-1 shadow-cu-2">
              {EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(emoji);
                    setPickerOpen(false);
                  }}
                  className="text-sm hover:scale-125 transition-transform"
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          data-testid="chat-save-later"
          onClick={onSaveForLater}
          className={`inline-flex items-center gap-0.5 ${isSaved ? "font-semibold text-cu-accent-text" : "hover:text-cu-text"}`}
        >
          <Bookmark className="h-3 w-3" /> {isSaved ? "Saved" : "Save for later"}
        </button>
        <button
          type="button"
          data-testid="chat-create-task"
          onClick={onTask}
          className="inline-flex items-center gap-0.5 hover:text-cu-accent-text"
        >
          <CheckSquare className="h-3 w-3" /> Create task
        </button>
        {isOwn ? (
          <>
            <button type="button" onClick={onStartEdit} className="inline-flex items-center gap-0.5 hover:text-cu-text">
              <Edit3 className="h-3 w-3" /> Edit
            </button>
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-0.5 hover:text-red-500">
              <Trash2 className="h-3 w-3" /> Delete
            </button>
          </>
        ) : null}
        {message.isDraft ? (
          <button type="button" onClick={onSendDraft} className="font-semibold text-cu-accent-text hover:underline">
            Send draft
          </button>
        ) : null}
      </div>
    </article>
  );
}
