import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";

type Row = Record<string, unknown>;

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export type ClickApps = {
  spaceId: string;
  timeTracking: boolean;
  sprints: boolean;
  points: boolean;
  tags: boolean;
  priority: boolean;
  customFields: boolean;
};

export const DEFAULT_CLICKAPPS: Omit<ClickApps, "spaceId"> = {
  timeTracking: true,
  sprints: true,
  points: true,
  tags: true,
  priority: true,
  customFields: true,
};

export async function getClickApps(spaceId: string): Promise<ClickApps> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("space_clickapps")
    .select("*")
    .eq("space_id", spaceId)
    .maybeSingle();
  assertOk(error, "Could not load ClickApps.");
  const row = (data ?? {}) as Row;
  return {
    spaceId,
    timeTracking: data ? Boolean(row.time_tracking) : true,
    sprints: data ? Boolean(row.sprints) : true,
    points: data ? Boolean(row.points) : true,
    tags: data ? Boolean(row.tags) : true,
    priority: data ? Boolean(row.priority) : true,
    customFields: data ? Boolean(row.custom_fields) : true,
  };
}

export async function saveClickApps(spaceId: string, patch: Partial<Omit<ClickApps, "spaceId">>) {
  const current = await getClickApps(spaceId);
  const next = { ...current, ...patch };
  const supabase = createClient();
  const { error } = await supabase.from("space_clickapps").upsert({
    space_id: spaceId,
    time_tracking: next.timeTracking,
    sprints: next.sprints,
    points: next.points,
    tags: next.tags,
    priority: next.priority,
    custom_fields: next.customFields,
  });
  assertOk(error, "Could not save ClickApps.");
}

export async function createQuickTask(
  workspaceId: string,
  name: string,
  details = "",
  taskType: "task" | "milestone" = "task"
) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data: spaces, error: spaceError } = await supabase
    .from("spaces")
    .select("id")
    .eq("workspace_id", workspaceId)
    .limit(1);
  assertOk(spaceError, "Could not find a space.");
  const spaceId = spaces?.[0]?.id ? String(spaces[0].id) : "";
  if (!spaceId) throw new Error("Create a space before adding a task.");
  const { data: lists, error: listError } = await supabase
    .from("lists")
    .select("id")
    .eq("space_id", spaceId)
    .is("deleted_at", null)
    .limit(1);
  assertOk(listError, "Could not find a list.");
  const listId = lists?.[0]?.id ? String(lists[0].id) : "";
  if (!listId) throw new Error("Create a list before adding a task.");
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      list_id: listId,
      creator_id: userId,
      task_name: name.trim() || "Untitled task",
      details,
      status: "todo",
      priority: "",
      position: 0,
      task_type: taskType,
    })
    .select("id, list_id")
    .single();
  assertOk(error, "Could not create the task.");
  return { id: String(data?.id), listId, spaceId };
}

export async function setTaskType(taskId: string, taskType: "task" | "milestone") {
  const supabase = createClient();
  const { error } = await supabase.from("tasks").update({ task_type: taskType }).eq("id", taskId);
  assertOk(error, "Could not update the task type.");
}

export async function listWorkspaceTasks(workspaceId: string) {
  const supabase = createClient();
  const { data: spaces, error: spaceError } = await supabase
    .from("spaces")
    .select("id")
    .eq("workspace_id", workspaceId);
  assertOk(spaceError, "Could not load spaces.");
  const spaceIds = (spaces ?? []).map((row) => String(row.id));
  if (spaceIds.length === 0) return [];
  const { data: lists, error: listError } = await supabase
    .from("lists")
    .select("id, name, space_id")
    .in("space_id", spaceIds);
  assertOk(listError, "Could not load lists.");
  const listIds = (lists ?? []).map((row) => String(row.id));
  if (listIds.length === 0) return [];
  const { data: tasks, error } = await supabase
    .from("tasks")
    .select("id, task_name, status, priority, list_id, task_type, due_date, created_at")
    .in("list_id", listIds)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  assertOk(error, "Could not load tasks.");
  const listName = new Map((lists ?? []).map((row) => [String(row.id), String(row.name)]));
  return (tasks ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.task_name),
    status: String(row.status),
    priority: String(row.priority ?? ""),
    listId: String(row.list_id),
    listName: listName.get(String(row.list_id)) ?? "",
    taskType: String(row.task_type ?? "task"),
    dueDate: row.due_date ? String(row.due_date) : "",
    createdAt: String(row.created_at ?? ""),
  }));
}

export type ChatChannel = {
  id: string;
  workspaceId: string;
  createdBy: string;
  name: string;
  kind: string;
  visibility: string;
  topic: string;
  listId: string | null;
  spaceId: string | null;
  archivedAt: string | null;
};

function mapChannel(row: Row): ChatChannel {
  return {
    id: asString(row.id),
    workspaceId: asString(row.workspace_id),
    createdBy: asString(row.created_by),
    name: asString(row.name),
    kind: asString(row.kind),
    visibility: asString(row.visibility),
    topic: asString(row.topic),
    listId: row.list_id ? asString(row.list_id) : null,
    spaceId: row.space_id ? asString(row.space_id) : null,
    archivedAt: row.archived_at ? asString(row.archived_at) : null,
  };
}

export async function listChannels(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_channels")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  assertOk(error, "Could not load channels.");
  return (data ?? []).map((row) => mapChannel(row as Row));
}

export async function createChannel(input: {
  workspaceId: string;
  name: string;
  kind: "public" | "private" | "list" | "dm" | "group";
  topic?: string;
  listId?: string | null;
  spaceId?: string | null;
  memberIds?: string[];
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const visibility = input.kind === "public" || input.kind === "list" ? "public" : "private";
  const { data, error } = await supabase
    .from("chat_channels")
    .insert({
      workspace_id: input.workspaceId,
      created_by: userId,
      name: input.name.trim() || "Channel",
      kind: input.kind,
      visibility,
      topic: input.topic ?? "",
      list_id: input.listId ?? null,
      space_id: input.spaceId ?? null,
    })
    .select("*")
    .single();
  assertOk(error, "Could not create the channel.");
  const channel = mapChannel(data as Row);
  const members = Array.from(new Set([userId, ...(input.memberIds ?? [])]));
  const { error: memberError } = await supabase.from("chat_members").insert(
    members.map((memberId) => ({ channel_id: channel.id, user_id: memberId }))
  );
  assertOk(memberError, "Could not add channel members.");
  return channel;
}

export async function updateChannel(
  channelId: string,
  patch: { name?: string; topic?: string; archivedAt?: string | null }
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.name !== undefined) db.name = patch.name;
  if (patch.topic !== undefined) db.topic = patch.topic;
  if (patch.archivedAt !== undefined) db.archived_at = patch.archivedAt;
  const { error } = await supabase.from("chat_channels").update(db).eq("id", channelId);
  assertOk(error, "Could not update the channel.");
}

export async function listChannelMembers(channelId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_members")
    .select("user_id")
    .eq("channel_id", channelId);
  assertOk(error, "Could not load members.");
  return (data ?? []).map((row) => String(row.user_id));
}

export async function addChannelMember(channelId: string, userId: string) {
  const supabase = createClient();
  await supabase.from("chat_exclusions").delete().eq("channel_id", channelId).eq("user_id", userId);
  const { error } = await supabase
    .from("chat_members")
    .upsert({ channel_id: channelId, user_id: userId });
  assertOk(error, "Could not add the member.");
}

export async function removeChannelMember(channelId: string, userId: string) {
  const supabase = createClient();
  const { error: excludeError } = await supabase
    .from("chat_exclusions")
    .upsert({ channel_id: channelId, user_id: userId });
  assertOk(excludeError, "Could not remove access.");
  const { error } = await supabase
    .from("chat_members")
    .delete()
    .eq("channel_id", channelId)
    .eq("user_id", userId);
  assertOk(error, "Could not remove the member.");
}

export type ChatMessage = {
  id: string;
  channelId: string;
  authorId: string;
  body: string;
  kind: string;
  parentId: string | null;
  quoteMessageId: string | null;
  forwardMessageId: string | null;
  attachmentPath: string | null;
  attachmentName: string | null;
  mentionIds: string[];
  isPinned: boolean;
  isDraft: boolean;
  scheduledAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
};

function mapMessage(row: Row): ChatMessage {
  return {
    id: asString(row.id),
    channelId: asString(row.channel_id),
    authorId: asString(row.author_id),
    body: asString(row.body),
    kind: asString(row.kind, "text"),
    parentId: row.parent_id ? asString(row.parent_id) : null,
    quoteMessageId: row.quote_message_id ? asString(row.quote_message_id) : null,
    forwardMessageId: row.forward_message_id ? asString(row.forward_message_id) : null,
    attachmentPath: row.attachment_path ? asString(row.attachment_path) : null,
    attachmentName: row.attachment_name ? asString(row.attachment_name) : null,
    mentionIds: Array.isArray(row.mention_ids) ? row.mention_ids.map(String) : [],
    isPinned: Boolean(row.is_pinned),
    isDraft: Boolean(row.is_draft),
    scheduledAt: row.scheduled_at ? asString(row.scheduled_at) : null,
    editedAt: row.edited_at ? asString(row.edited_at) : null,
    deletedAt: row.deleted_at ? asString(row.deleted_at) : null,
    createdAt: asString(row.created_at),
  };
}

export async function listMessages(channelId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_messages")
    .select("*")
    .eq("channel_id", channelId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  assertOk(error, "Could not load messages.");
  return (data ?? []).map((row) => mapMessage(row as Row));
}

export async function sendMessage(input: {
  channelId: string;
  body: string;
  kind?: "text" | "code";
  parentId?: string | null;
  quoteMessageId?: string | null;
  forwardMessageId?: string | null;
  mentionIds?: string[];
  isDraft?: boolean;
  scheduledAt?: string | null;
  attachmentPath?: string | null;
  attachmentName?: string | null;
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      channel_id: input.channelId,
      author_id: userId,
      body: input.body,
      kind: input.kind ?? "text",
      parent_id: input.parentId ?? null,
      quote_message_id: input.quoteMessageId ?? null,
      forward_message_id: input.forwardMessageId ?? null,
      mention_ids: input.mentionIds ?? [],
      is_draft: Boolean(input.isDraft),
      scheduled_at: input.scheduledAt ?? null,
      attachment_path: input.attachmentPath ?? null,
      attachment_name: input.attachmentName ?? null,
    })
    .select("*")
    .single();
  assertOk(error, "Could not send the message.");
  const channel = await supabase
    .from("chat_channels")
    .select("workspace_id")
    .eq("id", input.channelId)
    .maybeSingle();
  const workspaceId = channel.data?.workspace_id ? String(channel.data.workspace_id) : "";
  if (workspaceId) {
    for (const mentionId of input.mentionIds ?? []) {
      const { error: mentionError } = await supabase.rpc("notify_chat_mention", {
        p_workspace_id: workspaceId,
        p_recipient_id: mentionId,
        p_title: "Mentioned in chat",
      });
      assertOk(mentionError, "Could not save the mention.");
    }
  }
  return mapMessage(data as Row);
}

export async function updateMessage(
  messageId: string,
  patch: { body?: string; isPinned?: boolean; isDraft?: boolean; scheduledAt?: string | null; editedAt?: string | null; deletedAt?: string | null }
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.body !== undefined) db.body = patch.body;
  if (patch.isPinned !== undefined) db.is_pinned = patch.isPinned;
  if (patch.isDraft !== undefined) db.is_draft = patch.isDraft;
  if (patch.scheduledAt !== undefined) db.scheduled_at = patch.scheduledAt;
  if (patch.editedAt !== undefined) db.edited_at = patch.editedAt;
  if (patch.deletedAt !== undefined) db.deleted_at = patch.deletedAt;
  const { error } = await supabase.from("chat_messages").update(db).eq("id", messageId);
  assertOk(error, "Could not update the message.");
}

export async function dispatchDueScheduledMessages(workspaceId: string): Promise<number> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("dispatch_due_scheduled_messages", {
    p_workspace_id: workspaceId || null,
  });
  if (error) return 0;
  return Number(data ?? 0);
}

export type ChatSavedItem = {
  id: string;
  workspaceId: string;
  channelId: string;
  messageId: string;
  note: string;
  createdAt: string;
  messageBody: string;
  channelName: string;
};

export async function listSavedChatItems(workspaceId: string): Promise<ChatSavedItem[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_saved_items")
    .select("id, workspace_id, channel_id, message_id, note, created_at, chat_messages(body), chat_channels(name)")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load saved chat items.");
  return (data ?? []).map((row) => {
    const msg = Array.isArray(row.chat_messages) ? row.chat_messages[0] : row.chat_messages;
    const ch = Array.isArray(row.chat_channels) ? row.chat_channels[0] : row.chat_channels;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      channelId: String(row.channel_id),
      messageId: String(row.message_id),
      note: String(row.note ?? ""),
      createdAt: String(row.created_at),
      messageBody: msg ? String((msg as Row).body ?? "") : "",
      channelName: ch ? String((ch as Row).name ?? "Channel") : "Channel",
    };
  });
}

export async function saveChatMessageForLater(
  workspaceId: string,
  channelId: string,
  messageId: string,
  note = ""
) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("chat_saved_items").upsert(
    {
      workspace_id: workspaceId,
      user_id: userId,
      channel_id: channelId,
      message_id: messageId,
      note: note.slice(0, 500),
    },
    { onConflict: "user_id,message_id", ignoreDuplicates: true }
  );
  assertOk(error, "Could not save message for later.");
}

export async function removeSavedChatItem(savedId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("chat_saved_items").delete().eq("id", savedId);
  assertOk(error, "Could not remove saved item.");
}

export async function toggleReaction(messageId: string, emoji: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const existing = await supabase
    .from("chat_reactions")
    .select("emoji")
    .eq("message_id", messageId)
    .eq("user_id", userId)
    .eq("emoji", emoji)
    .maybeSingle();
  if (existing.data) {
    const { error } = await supabase
      .from("chat_reactions")
      .delete()
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .eq("emoji", emoji);
    assertOk(error, "Could not remove the reaction.");
    return;
  }
  const { error } = await supabase
    .from("chat_reactions")
    .insert({ message_id: messageId, user_id: userId, emoji });
  assertOk(error, "Could not add the reaction.");
}

export async function listReactions(channelId: string) {
  const messages = await listMessages(channelId);
  const ids = messages.map((message) => message.id);
  if (ids.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_reactions")
    .select("message_id, user_id, emoji")
    .in("message_id", ids);
  assertOk(error, "Could not load reactions.");
  return (data ?? []).map((row) => ({
    messageId: String(row.message_id),
    userId: String(row.user_id),
    emoji: String(row.emoji),
  }));
}

export async function markChannelRead(channelId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("chat_reads").upsert({
    channel_id: channelId,
    user_id: userId,
    last_read_at: new Date().toISOString(),
  });
  assertOk(error, "Could not update the unread marker.");
}

export async function listMessageStamps(channelIds: string[]) {
  if (channelIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_messages")
    .select("channel_id, author_id, created_at, is_draft, scheduled_at")
    .in("channel_id", channelIds);
  assertOk(error, "Could not load unread counts.");
  return (data ?? []).map((row) => ({
    channelId: String(row.channel_id),
    authorId: String(row.author_id),
    createdAt: String(row.created_at),
    isDraft: Boolean(row.is_draft),
    scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
  }));
}

export async function listReads(workspaceId: string) {
  const channels = await listChannels(workspaceId);
  const ids = channels.map((channel) => channel.id);
  if (ids.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("chat_reads")
    .select("channel_id, last_read_at")
    .in("channel_id", ids);
  assertOk(error, "Could not load read state.");
  return (data ?? []).map((row) => ({
    channelId: String(row.channel_id),
    lastReadAt: String(row.last_read_at),
  }));
}

export const CHAT_BUCKET = "chat-attachments";

export async function uploadChatFile(channelId: string, file: File) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 80);
  const path = `${channelId}/${userId}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage.from(CHAT_BUCKET).upload(path, file, {
    upsert: false,
    contentType: file.type || "application/octet-stream",
  });
  assertOk(error, "Could not upload the attachment.");
  return { path, name: file.name };
}

export async function signedChatFile(path: string) {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(path, 3600);
  assertOk(error, "Could not open the attachment.");
  return data?.signedUrl ?? "";
}

export type MeetingRecord = {
  id: string;
  title: string;
  channelId: string | null;
  startsAt: string;
  status: "scheduled" | "live" | "ended";
  hostId: string | null;
  participants: string[];
  recordingPath: string | null;
  transcript: string;
  aiSummary: string;
  roomCode: string;
};

export async function listMeetings(workspaceId: string): Promise<MeetingRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("meetings")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load meetings.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    channelId: row.channel_id ? String(row.channel_id) : null,
    startsAt: row.starts_at ? String(row.starts_at) : "",
    status: (row.status === "live" || row.status === "ended" ? row.status : "scheduled") as MeetingRecord["status"],
    hostId: row.host_id ? String(row.host_id) : null,
    participants: Array.isArray(row.participants) ? row.participants.map(String) : [],
    recordingPath: row.recording_path ? String(row.recording_path) : null,
    transcript: String(row.transcript ?? ""),
    aiSummary: String(row.ai_summary ?? ""),
    roomCode: String(row.room_code ?? ""),
  }));
}

export async function updateMeeting(
  meetingId: string,
  patch: Partial<{
    status: "scheduled" | "live" | "ended";
    participants: string[];
    recordingPath: string | null;
    transcript: string;
    aiSummary: string;
  }>
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.status !== undefined) db.status = patch.status;
  if (patch.participants !== undefined) db.participants = patch.participants;
  if (patch.recordingPath !== undefined) db.recording_path = patch.recordingPath;
  if (patch.transcript !== undefined) db.transcript = patch.transcript;
  if (patch.aiSummary !== undefined) db.ai_summary = patch.aiSummary;
  const { error } = await supabase.from("meetings").update(db).eq("id", meetingId);
  assertOk(error, "Could not update the SyncUp.");
}

export type PlannerTimeblock = {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  taskId: string | null;
  docId: string | null;
  timezone: string;
  isFocus: boolean;
  color: string;
};

export async function listPlannerTimeblocks(workspaceId: string): Promise<PlannerTimeblock[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("planner_timeblocks")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("starts_at", { ascending: true });
  assertOk(error, "Could not load planner timeblocks.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    userId: String(row.user_id),
    title: String(row.title),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    taskId: row.task_id ? String(row.task_id) : null,
    docId: row.doc_id ? String(row.doc_id) : null,
    timezone: String(row.timezone ?? "UTC"),
    isFocus: Boolean(row.is_focus),
    color: String(row.color ?? "#5F55EE"),
  }));
}

export async function createPlannerTimeblock(input: {
  workspaceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  taskId?: string | null;
  docId?: string | null;
  timezone?: string;
  isFocus?: boolean;
  color?: string;
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("planner_timeblocks")
    .insert({
      workspace_id: input.workspaceId,
      user_id: userId,
      title: input.title.trim() || "Focus block",
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      task_id: input.taskId ?? null,
      doc_id: input.docId ?? null,
      timezone: input.timezone || "UTC",
      is_focus: Boolean(input.isFocus),
      color: input.color || "#5F55EE",
    })
    .select("id")
    .single();
  assertOk(error, "Could not save timeblock.");
  return String(data?.id);
}

export async function updatePlannerTimeblock(
  id: string,
  patch: Partial<{
    title: string;
    startsAt: string;
    endsAt: string;
    taskId: string | null;
    docId: string | null;
    isFocus: boolean;
    color: string;
  }>
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.title !== undefined) db.title = patch.title;
  if (patch.startsAt !== undefined) db.starts_at = patch.startsAt;
  if (patch.endsAt !== undefined) db.ends_at = patch.endsAt;
  if (patch.taskId !== undefined) db.task_id = patch.taskId;
  if (patch.docId !== undefined) db.doc_id = patch.docId;
  if (patch.isFocus !== undefined) db.is_focus = patch.isFocus;
  if (patch.color !== undefined) db.color = patch.color;
  const { error } = await supabase.from("planner_timeblocks").update(db).eq("id", id);
  assertOk(error, "Could not update timeblock.");
}

export async function deletePlannerTimeblock(id: string) {
  const supabase = createClient();
  const { error } = await supabase.from("planner_timeblocks").delete().eq("id", id);
  assertOk(error, "Could not delete timeblock.");
}

export async function createMeeting(workspaceId: string, title: string) {
  const userId = await requireCurrentUserId();
  const channel = await createChannel({
    workspaceId,
    name: title.trim() || "Meeting",
    kind: "public",
    topic: "Meeting chat",
  });
  const supabase = createClient();
  const { data, error } = await supabase
    .from("meetings")
    .insert({
      workspace_id: workspaceId,
      channel_id: channel.id,
      created_by: userId,
      title: title.trim() || "Meeting",
      starts_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the meeting.");
  return { id: String(data?.id), channelId: channel.id };
}

export async function getRunningTimer() {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("time_entries")
    .select("*")
    .eq("user_id", userId)
    .is("ended_at", null)
    .maybeSingle();
  assertOk(error, "Could not load the timer.");
  if (!data) return null;
  return {
    id: String(data.id),
    workspaceId: String(data.workspace_id),
    taskId: data.task_id ? String(data.task_id) : null,
    startedAt: String(data.started_at),
    notes: String(data.notes ?? ""),
    billable: Boolean(data.billable),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
  };
}

export async function startTimer(workspaceId: string, taskId: string | null) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const open = await getRunningTimer();
  if (open) {
    await stopTimer(open.id);
  }
  const { data, error } = await supabase
    .from("time_entries")
    .insert({
      workspace_id: workspaceId,
      user_id: userId,
      task_id: taskId,
      started_at: new Date().toISOString(),
      manual: false,
      status: "draft",
    })
    .select("id, started_at, task_id")
    .single();
  assertOk(error, "Could not start the timer.");
  return {
    id: String(data?.id),
    startedAt: String(data?.started_at),
    taskId: data?.task_id ? String(data.task_id) : null,
  };
}

export async function stopTimer(entryId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("time_entries")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", entryId);
  assertOk(error, "Could not stop the timer.");
}

export async function listTimeEntries(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("time_entries")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("started_at", { ascending: false });
  assertOk(error, "Could not load time entries.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    taskId: row.task_id ? String(row.task_id) : null,
    startedAt: String(row.started_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    billable: Boolean(row.billable),
    notes: String(row.notes ?? ""),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    manual: Boolean(row.manual),
    status: String(row.status),
  }));
}

export async function addManualEntry(input: {
  workspaceId: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string;
  billable: boolean;
  notes: string;
  tags: string[];
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("time_entries").insert({
    workspace_id: input.workspaceId,
    user_id: userId,
    task_id: input.taskId,
    started_at: input.startedAt,
    ended_at: input.endedAt,
    billable: input.billable,
    notes: input.notes,
    tags: input.tags,
    manual: true,
    status: "draft",
  });
  assertOk(error, "Could not save the time entry.");
}

export async function setTimeStatus(entryId: string, status: "draft" | "submitted" | "approved" | "rejected") {
  const supabase = createClient();
  const { error } = await supabase.from("time_entries").update({ status }).eq("id", entryId);
  assertOk(error, "Could not update the timesheet row.");
}

export async function listSprintFolders(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprint_folders")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load sprint folders.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    spaceId: row.space_id ? String(row.space_id) : null,
  }));
}

export async function createSprintFolder(workspaceId: string, name: string, spaceId: string | null) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprint_folders")
    .insert({
      workspace_id: workspaceId,
      space_id: spaceId,
      name: name.trim() || "Sprint folder",
      created_by: userId,
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the sprint folder.");
  return String(data?.id);
}

export async function listSprints(folderIds: string[]) {
  if (folderIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprints")
    .select("*")
    .in("folder_id", folderIds)
    .order("starts_on", { ascending: true });
  assertOk(error, "Could not load sprints.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    folderId: String(row.folder_id),
    name: String(row.name),
    startsOn: row.starts_on ? String(row.starts_on) : "",
    endsOn: row.ends_on ? String(row.ends_on) : "",
  }));
}

export async function createSprint(folderId: string, name: string, startsOn: string, endsOn: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprints")
    .insert({
      folder_id: folderId,
      name: name.trim() || "Sprint",
      starts_on: startsOn || null,
      ends_on: endsOn || null,
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the sprint.");
  return String(data?.id);
}

export async function listSprintTasks(sprintIds: string[]) {
  if (sprintIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sprint_tasks")
    .select("sprint_id, task_id, points")
    .in("sprint_id", sprintIds);
  assertOk(error, "Could not load sprint tasks.");
  return (data ?? []).map((row) => ({
    sprintId: String(row.sprint_id),
    taskId: String(row.task_id),
    points: Number(row.points ?? 0),
  }));
}

export async function addTaskToSprint(sprintId: string, taskId: string, points: number) {
  const supabase = createClient();
  const { error } = await supabase.from("sprint_tasks").upsert({
    sprint_id: sprintId,
    task_id: taskId,
    points,
  });
  assertOk(error, "Could not add the task to the sprint.");
}

export async function moveUnfinishedTasks(fromSprintId: string, toSprintId: string, unfinishedIds: string[]) {
  if (unfinishedIds.length === 0) return;
  const supabase = createClient();
  const { data: existing, error: readError } = await supabase
    .from("sprint_tasks")
    .select("task_id, points")
    .eq("sprint_id", fromSprintId)
    .in("task_id", unfinishedIds);
  assertOk(readError, "Could not read unfinished tasks.");
  const rows = (existing ?? []).map((row) => ({
    sprint_id: toSprintId,
    task_id: String(row.task_id),
    points: Number(row.points ?? 0),
  }));
  if (rows.length === 0) return;
  const { error } = await supabase.from("sprint_tasks").upsert(rows);
  assertOk(error, "Could not move tasks to the next sprint.");
  const { error: deleteError } = await supabase
    .from("sprint_tasks")
    .delete()
    .eq("sprint_id", fromSprintId)
    .in("task_id", unfinishedIds);
  assertOk(deleteError, "Could not clear the previous sprint.");
}

export async function listGoalFolders(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goal_folders")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load goal folders.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function createGoalFolder(workspaceId: string, name: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goal_folders")
    .insert({ workspace_id: workspaceId, name: name.trim() || "Goals", created_by: userId })
    .select("id")
    .single();
  assertOk(error, "Could not create the goal folder.");
  return String(data?.id);
}

export async function listGoals(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goals")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load goals.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    folderId: row.folder_id ? String(row.folder_id) : null,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    name: String(row.name),
    deadline: row.deadline ? String(row.deadline) : "",
  }));
}

export async function createGoal(input: {
  workspaceId: string;
  folderId: string | null;
  ownerId: string | null;
  name: string;
  deadline: string | null;
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("goals")
    .insert({
      workspace_id: input.workspaceId,
      folder_id: input.folderId,
      owner_id: input.ownerId,
      name: input.name.trim() || "Goal",
      deadline: input.deadline,
      created_by: userId,
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the goal.");
  return String(data?.id);
}

export async function listGoalTargets(goalIds: string[]) {
  if (goalIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase.from("goal_targets").select("*").in("goal_id", goalIds);
  assertOk(error, "Could not load goal targets.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    goalId: String(row.goal_id),
    kind: String(row.kind),
    label: String(row.label ?? ""),
    targetValue: Number(row.target_value ?? 0),
    currentValue: Number(row.current_value ?? 0),
    taskId: row.task_id ? String(row.task_id) : null,
  }));
}

export async function addGoalTarget(input: {
  goalId: string;
  kind: "number" | "currency" | "boolean" | "task" | "milestone";
  label: string;
  targetValue: number;
  taskId?: string | null;
}) {
  const supabase = createClient();
  const { error } = await supabase.from("goal_targets").insert({
    goal_id: input.goalId,
    kind: input.kind,
    label: input.label,
    target_value: input.targetValue,
    current_value: input.kind === "boolean" ? 0 : 0,
    task_id: input.taskId ?? null,
  });
  assertOk(error, "Could not add the target.");
}

export async function setGoalTargetValue(targetId: string, currentValue: number) {
  const supabase = createClient();
  const { error } = await supabase
    .from("goal_targets")
    .update({ current_value: currentValue })
    .eq("id", targetId);
  assertOk(error, "Could not update goal progress.");
}

export async function listDashboards(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboards")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  assertOk(error, "Could not load dashboards.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    isPrivate: Boolean(row.is_private),
    createdBy: String(row.created_by),
    filterStatus: String(row.filter_status ?? ""),
    filterAssignee: row.filter_assignee ? String(row.filter_assignee) : "",
  }));
}

const DEFAULT_DASHBOARD_CARDS = [
  { kind: "status", title: "Tasks by status" },
  { kind: "assignee", title: "Tasks by assignee" },
  { kind: "calculation", title: "Open tasks" },
] as const;

export async function createDashboard(workspaceId: string, title: string, isPrivate: boolean) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboards")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      title: title.trim() || "Dashboard",
      is_private: isPrivate,
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the dashboard.");
  const id = String(data?.id);
  const { error: widgetError } = await supabase.from("dashboard_widgets").insert(
    DEFAULT_DASHBOARD_CARDS.map((card, index) => ({
      dashboard_id: id,
      kind: card.kind,
      title: card.title,
      position: index,
    }))
  );
  assertOk(widgetError, "Could not add dashboard cards.");
  return id;
}

export async function addDashboardCard(dashboardId: string, kind: string, title: string, position: number) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_widgets")
    .insert({
      dashboard_id: dashboardId,
      kind,
      title,
      position,
    })
    .select("id")
    .single();
  assertOk(error, "Could not add the card.");
  return String(data?.id);
}

export async function listDashboardAccess(dashboardId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_access")
    .select("user_id")
    .eq("dashboard_id", dashboardId);
  assertOk(error, "Could not load dashboard access.");
  return (data ?? []).map((row) => String(row.user_id));
}

export async function grantDashboardAccess(dashboardId: string, userId: string) {
  const grantedBy = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("dashboard_access").insert({
    dashboard_id: dashboardId,
    user_id: userId,
    granted_by: grantedBy,
  });
  assertOk(error, "Could not grant dashboard access.");
}

export async function listTaskAssigneeNames(workspaceId: string, taskIds: string[]) {
  const names = new Map<string, string[]>();
  if (!workspaceId || taskIds.length === 0) return names;
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_assignees")
    .select("task_id, user_id")
    .in("task_id", taskIds);
  assertOk(error, "Could not load assignees.");
  const { data: profiles, error: profileError } = await supabase.rpc("list_workspace_profiles", {
    p_workspace_id: workspaceId,
  });
  assertOk(profileError, "Could not load members.");
  const byId = new Map(
    (Array.isArray(profiles) ? profiles : []).map((row) => {
      const record = row as Row;
      const label = String(record.full_name || record.email || record.id || "Member");
      return [String(record.id), label] as const;
    })
  );
  for (const row of data ?? []) {
    const taskId = String(row.task_id);
    const label = byId.get(String(row.user_id)) || "Unassigned";
    const current = names.get(taskId) ?? [];
    if (!current.includes(label)) current.push(label);
    names.set(taskId, current);
  }
  return names;
}

export async function updateDashboard(
  dashboardId: string,
  patch: { title?: string; isPrivate?: boolean; filterStatus?: string; filterAssignee?: string | null }
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.title !== undefined) db.title = patch.title;
  if (patch.isPrivate !== undefined) db.is_private = patch.isPrivate;
  if (patch.filterStatus !== undefined) db.filter_status = patch.filterStatus;
  if (patch.filterAssignee !== undefined) db.filter_assignee = patch.filterAssignee || null;
  const { error } = await supabase.from("dashboards").update(db).eq("id", dashboardId);
  assertOk(error, "Could not update the dashboard.");
}

export async function listWidgets(dashboardId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dashboard_widgets")
    .select("*")
    .eq("dashboard_id", dashboardId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load cards.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    kind: String(row.kind),
    title: String(row.title),
    position: Number(row.position ?? 0),
  }));
}

export async function saveWidgetOrder(widgets: { id: string; position: number }[]) {
  const supabase = createClient();
  for (const widget of widgets) {
    const { error } = await supabase
      .from("dashboard_widgets")
      .update({ position: widget.position })
      .eq("id", widget.id);
    assertOk(error, "Could not save the card order.");
  }
}

export type FormFieldType = "text" | "textarea" | "number" | "select" | "date" | "checkbox" | "priority";

export type FormFieldDef = {
  id: string;
  label: string;
  type: FormFieldType | string;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  customFieldId?: string | null;
};

export type FormConditionRule = {
  id: string;
  sourceFieldId: string;
  operator: "equals" | "not_equals" | "contains" | "is_checked";
  value: string;
  targetFieldId: string;
};

export type FormBranding = {
  accentColor?: string;
  submitLabel?: string;
  successMessage?: string;
  logoText?: string;
};

export type FormRecord = {
  id: string;
  title: string;
  description: string;
  listId: string;
  publicToken: string;
  fields: FormFieldDef[];
  rules: FormConditionRule[];
  branding: FormBranding;
  defaultPriority: string;
  published: boolean;
};

export async function listForms(workspaceId: string): Promise<FormRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("forms")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load forms.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    description: String(row.description ?? ""),
    listId: String(row.list_id),
    publicToken: String(row.public_token),
    fields: Array.isArray(row.fields) ? (row.fields as FormFieldDef[]) : [],
    rules: Array.isArray(row.rules) ? (row.rules as FormConditionRule[]) : [],
    branding: (row.branding && typeof row.branding === "object" ? row.branding : {}) as FormBranding,
    defaultPriority: String(row.default_priority ?? ""),
    published: Boolean(row.published),
  }));
}

export async function createForm(input: {
  workspaceId: string;
  listId: string;
  title: string;
  description?: string;
  fields: FormFieldDef[];
  rules?: FormConditionRule[];
  branding?: FormBranding;
  defaultPriority?: string;
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("forms")
    .insert({
      workspace_id: input.workspaceId,
      list_id: input.listId,
      created_by: userId,
      title: input.title.trim() || "Form",
      description: input.description ?? "",
      fields: input.fields,
      rules: input.rules ?? [],
      branding: input.branding ?? {},
      default_priority: input.defaultPriority ?? "",
      published: true,
    })
    .select("id, public_token")
    .single();
  assertOk(error, "Could not create the form.");
  return { id: String(data?.id), publicToken: String(data?.public_token) };
}

export async function updateForm(
  formId: string,
  patch: Partial<{
    title: string;
    description: string;
    listId: string;
    fields: FormFieldDef[];
    rules: FormConditionRule[];
    branding: FormBranding;
    defaultPriority: string;
    published: boolean;
  }>
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.title !== undefined) db.title = patch.title;
  if (patch.description !== undefined) db.description = patch.description;
  if (patch.listId !== undefined) db.list_id = patch.listId;
  if (patch.fields !== undefined) db.fields = patch.fields;
  if (patch.rules !== undefined) db.rules = patch.rules;
  if (patch.branding !== undefined) db.branding = patch.branding;
  if (patch.defaultPriority !== undefined) db.default_priority = patch.defaultPriority;
  if (patch.published !== undefined) db.published = patch.published;
  const { error } = await supabase.from("forms").update(db).eq("id", formId);
  assertOk(error, "Could not update the form.");
}

export async function readPublicForm(token: string) {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("read_public_form_v2", { p_token: token });
  if (!error && data) {
    const row = data as Row;
    return {
      title: String(row.title ?? "Form"),
      description: String(row.description ?? ""),
      fields: Array.isArray(row.fields) ? (row.fields as FormFieldDef[]) : [],
      rules: Array.isArray(row.rules) ? (row.rules as FormConditionRule[]) : [],
      branding: (row.branding && typeof row.branding === "object" ? row.branding : {}) as FormBranding,
      defaultPriority: String(row.default_priority ?? ""),
    };
  }
  const fallback = await supabase.rpc("read_public_form", { p_token: token });
  assertOk(fallback.error, "Could not load the form.");
  const row = Array.isArray(fallback.data) ? fallback.data[0] : fallback.data;
  if (!row) return null;
  return {
    title: String((row as Row).title ?? "Form"),
    description: "",
    fields: Array.isArray((row as Row).fields) ? ((row as Row).fields as FormFieldDef[]) : [],
    rules: [] as FormConditionRule[],
    branding: {} as FormBranding,
    defaultPriority: "",
  };
}

export async function submitPublicForm(
  token: string,
  title: string,
  details: string,
  options?: {
    priority?: string;
    customValues?: Record<string, unknown>;
    dueDate?: string | null;
  }
) {
  const supabase = createClient();
  if (options) {
    const { data, error } = await supabase.rpc("submit_public_form", {
      p_token: token,
      p_title: title,
      p_details: details,
      p_priority: options.priority ?? "",
      p_custom_values: options.customValues ?? {},
      p_due_date: options.dueDate ?? null,
    });
    assertOk(error, "Could not submit the form.");
    return String(data ?? "");
  }
  const { data, error } = await supabase.rpc("submit_public_form", {
    p_token: token,
    p_title: title,
    p_details: details,
  });
  assertOk(error, "Could not submit the form.");
  return String(data ?? "");
}

export async function listAutomations(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("automations")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load automations.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    enabled: Boolean(row.enabled),
    triggerKind: String(row.trigger_kind),
    conditions: (row.conditions ?? {}) as Row,
    actions: Array.isArray(row.actions) ? row.actions : [],
  }));
}

export async function createAutomation(input: {
  workspaceId: string;
  name: string;
  triggerKind: "task_created" | "status_changed";
  conditions: Row;
  actions: Row[];
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("automations").insert({
    workspace_id: input.workspaceId,
    created_by: userId,
    name: input.name.trim() || "Automation",
    trigger_kind: input.triggerKind,
    conditions: input.conditions,
    actions: input.actions,
    enabled: true,
  });
  assertOk(error, "Could not save the automation.");
}

export async function setAutomationEnabled(id: string, enabled: boolean) {
  const supabase = createClient();
  const { error } = await supabase.from("automations").update({ enabled }).eq("id", id);
  assertOk(error, "Could not update the automation.");
}

export async function listTaskTemplates(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_templates")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load task templates.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    payload: (row.payload ?? {}) as Row,
  }));
}

export async function saveTaskTemplate(workspaceId: string, name: string, payload: Row) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("task_templates").insert({
    workspace_id: workspaceId,
    created_by: userId,
    name: name.trim() || "Task template",
    payload,
  });
  assertOk(error, "Could not save the task template.");
}

export async function applyTaskTemplate(workspaceId: string, payload: Row) {
  return createQuickTask(
    workspaceId,
    String(payload.task_name ?? payload.name ?? "From template"),
    String(payload.details ?? "")
  );
}

export async function listListTemplates(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("list_templates")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load list templates.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    payload: (row.payload ?? {}) as Row,
  }));
}

export async function saveListTemplate(workspaceId: string, name: string, payload: Row) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("list_templates").insert({
    workspace_id: workspaceId,
    created_by: userId,
    name: name.trim() || "List template",
    payload,
  });
  assertOk(error, "Could not save the list template.");
}

export async function applyListTemplate(workspaceId: string, payload: Row) {
  const supabase = createClient();
  const { data: spaces, error: spaceError } = await supabase
    .from("spaces")
    .select("id")
    .eq("workspace_id", workspaceId)
    .limit(1);
  assertOk(spaceError, "Could not find a space.");
  const spaceId = spaces?.[0]?.id ? String(spaces[0].id) : "";
  if (!spaceId) throw new Error("Create a space before applying a list template.");
  const { data, error } = await supabase
    .from("lists")
    .insert({
      space_id: spaceId,
      name: String(payload.name ?? "From template"),
      info: String(payload.info ?? ""),
    })
    .select("id")
    .single();
  assertOk(error, "Could not apply the list template.");
  const listId = String(data?.id);
  const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  const userId = await requireCurrentUserId();
  for (const task of tasks) {
    const name = typeof task === "string" ? task : String((task as Row).name ?? "Task");
    const { error: taskError } = await supabase.from("tasks").insert({
      list_id: listId,
      creator_id: userId,
      task_name: name,
      details: "",
      status: "todo",
      priority: "",
      position: 0,
    });
    assertOk(taskError, "Could not create a task from the list template.");
  }
  return { listId, spaceId };
}

export async function listActivity(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_activity")
    .select("id, task_id, actor_id, action, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(80);
  assertOk(error, "Could not load activity.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    taskId: String(row.task_id),
    actorId: row.actor_id ? String(row.actor_id) : "",
    action: String(row.action),
    createdAt: String(row.created_at),
  }));
}

export async function listOpenTasks(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_open_tasks")
    .select("task_id, position, tasks(task_name)")
    .eq("workspace_id", workspaceId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load the task tray.");
  return (data ?? []).map((row) => {
    const task = Array.isArray(row.tasks) ? row.tasks[0] : row.tasks;
    return {
      taskId: String(row.task_id),
      name: task ? String((task as Row).task_name ?? "Task") : "Task",
    };
  });
}

export async function rememberOpenTask(workspaceId: string, taskId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_open_tasks").upsert({
    user_id: userId,
    workspace_id: workspaceId,
    task_id: taskId,
    opened_at: new Date().toISOString(),
  });
  assertOk(error, "Could not pin the task in the tray.");
}

export async function forgetOpenTask(taskId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase
    .from("user_open_tasks")
    .delete()
    .eq("user_id", userId)
    .eq("task_id", taskId);
  assertOk(error, "Could not close the tray task.");
}

export async function listCustomRoles(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("custom_roles")
    .select("id, name")
    .eq("workspace_id", workspaceId)
    .order("name");
  assertOk(error, "Could not load custom roles.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function createCustomRole(workspaceId: string, name: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("custom_roles").insert({
    workspace_id: workspaceId,
    name: name.trim(),
    created_by: userId,
  });
  assertOk(error, "Could not create the custom role.");
}

export async function assignCustomRole(membershipId: string, customRoleId: string | null) {
  const supabase = createClient();
  const { error } = await supabase
    .from("workspace_members")
    .update({ custom_role_id: customRoleId })
    .eq("id", membershipId);
  assertOk(error, "Could not assign the custom role.");
}

export async function listAudit(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, actor_id, action, detail, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(50);
  assertOk(error, "Could not load the audit log.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    actorId: row.actor_id ? String(row.actor_id) : "",
    action: String(row.action),
    detail: String(row.detail ?? ""),
    createdAt: String(row.created_at),
  }));
}

export async function writeAudit(workspaceId: string, action: string, detail: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("audit_logs").insert({
    workspace_id: workspaceId,
    actor_id: userId,
    action,
    detail: detail.slice(0, 500),
  });
  assertOk(error, "Could not write the audit log.");
}

export async function setWorkspacePlan(workspaceId: string, plan: "free" | "core" | "business" | "enterprise") {
  const supabase = createClient();
  const { error } = await supabase.from("workspaces").update({ plan }).eq("id", workspaceId);
  assertOk(error, "Could not store the plan.");
  await writeAudit(workspaceId, "plan.switch", plan);
}

export async function getWorkspacePlan(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.from("workspaces").select("plan, created_by").eq("id", workspaceId).maybeSingle();
  assertOk(error, "Could not load the plan.");
  return {
    plan: data?.plan ? String(data.plan) : "free",
    createdBy: data?.created_by ? String(data.created_by) : "",
  };
}

export async function setWorkspaceOwner(workspaceId: string, userId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("workspaces").update({ created_by: userId }).eq("id", workspaceId);
  assertOk(error, "Could not set the owner.");
  await writeAudit(workspaceId, "owner.change", userId);
}

export async function createPersonalToken(workspaceId: string, label: string) {
  const userId = await requireCurrentUserId();
  const raw = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest))
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("");
  const supabase = createClient();
  const { error } = await supabase.from("api_tokens").insert({
    workspace_id: workspaceId,
    user_id: userId,
    label: label.trim() || "Personal token",
    token_hash: hash,
  });
  assertOk(error, "Could not save the token.");
  await writeAudit(workspaceId, "api_token.create", label.trim() || "Personal token");
  return raw;
}

export async function listPersonalTokens() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("api_tokens")
    .select("id, label, created_at, revoked_at")
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load tokens.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    label: String(row.label),
    createdAt: String(row.created_at),
    revoked: Boolean(row.revoked_at),
  }));
}

export async function revokePersonalToken(id: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id);
  assertOk(error, "Could not revoke the token.");
}

export async function listWebhooks(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("webhooks")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load webhooks.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    url: String(row.url),
    eventKind: String(row.event_kind),
  }));
}

export async function createWebhook(workspaceId: string, url: string, eventKind: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("webhooks").insert({
    workspace_id: workspaceId,
    created_by: userId,
    url,
    event_kind: eventKind,
  });
  assertOk(error, "Could not save the webhook.");
  await writeAudit(workspaceId, "webhook.create", eventKind);
}

export async function listWebhookDeliveries(webhookIds: string[]) {
  if (webhookIds.length === 0) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("webhook_deliveries")
    .select("*")
    .in("webhook_id", webhookIds)
    .order("created_at", { ascending: false })
    .limit(40);
  assertOk(error, "Could not load the delivery log.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    webhookId: String(row.webhook_id),
    status: String(row.status),
    detail: String(row.detail ?? ""),
    createdAt: String(row.created_at),
  }));
}

function webhookUrlAllowed(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local")) return false;
    if (/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function flushWebhookDeliveries(workspaceId: string) {
  const hooks = await listWebhooks(workspaceId);
  const deliveries = await listWebhookDeliveries(hooks.map((hook) => hook.id));
  const pending = deliveries.filter((row) => row.status === "pending");
  const supabase = createClient();
  for (const row of pending) {
    const hook = hooks.find((item) => item.id === row.webhookId);
    if (!hook || !webhookUrlAllowed(hook.url)) {
      await supabase
        .from("webhook_deliveries")
        .update({ status: "blocked", detail: "Only public https URLs can be delivered" })
        .eq("id", row.id);
      continue;
    }
    try {
      const response = await fetch(hook.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, event: hook.eventKind }),
      });
      await supabase
        .from("webhook_deliveries")
        .update({
          status: response.ok ? "delivered" : "failed",
          detail: `HTTP ${response.status}`.slice(0, 500),
        })
        .eq("id", row.id);
    } catch (caught) {
      await supabase
        .from("webhook_deliveries")
        .update({
          status: "failed",
          detail: (caught instanceof Error ? caught.message : "Delivery failed").slice(0, 500),
        })
        .eq("id", row.id);
    }
  }
}

export const CLIPS_BUCKET = "clips";

export async function listClips(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("clips")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load clips.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    taskId: row.task_id ? String(row.task_id) : null,
    storagePath: String(row.storage_path),
    mode: String(row.mode ?? "screen") as "screen" | "webcam" | "voice",
    shareToken: row.share_token ? String(row.share_token) : "",
    createdAt: String(row.created_at),
  }));
}

export async function saveClip(input: {
  workspaceId: string;
  title: string;
  taskId: string | null;
  file: Blob;
  mode?: "screen" | "webcam" | "voice";
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const id = crypto.randomUUID();
  const ext = input.mode === "voice" ? "audio.webm" : "clip.webm";
  const path = `${id}/${ext}`;
  const { error } = await supabase.from("clips").insert({
    id,
    workspace_id: input.workspaceId,
    created_by: userId,
    task_id: input.taskId,
    storage_path: path,
    title: input.title.trim() || "Clip",
    mode: input.mode ?? "screen",
  });
  assertOk(error, "Could not save the clip.");
  const { error: uploadError } = await supabase.storage.from(CLIPS_BUCKET).upload(path, input.file, {
    contentType: input.file.type || (input.mode === "voice" ? "audio/webm" : "video/webm"),
    upsert: false,
  });
  if (uploadError) {
    await supabase.from("clips").delete().eq("id", id);
    throw new Error(uploadError.message || "Could not upload the clip.");
  }
  return { id, path };
}

export async function deleteClip(clipId: string, storagePath: string) {
  const supabase = createClient();
  if (storagePath) {
    await supabase.storage.from(CLIPS_BUCKET).remove([storagePath]).catch(() => undefined);
  }
  const { error } = await supabase.from("clips").delete().eq("id", clipId);
  assertOk(error, "Could not delete clip.");
}

export async function listClipComments(clipId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("clip_comments")
    .select("*")
    .eq("clip_id", clipId)
    .order("timestamp_seconds", { ascending: true });
  assertOk(error, "Could not load clip comments.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    clipId: String(row.clip_id),
    authorId: String(row.author_id),
    timestampSeconds: Number(row.timestamp_seconds ?? 0),
    body: String(row.body ?? ""),
    createdAt: String(row.created_at),
  }));
}

export async function addClipComment(
  workspaceId: string,
  clipId: string,
  timestampSeconds: number,
  body: string
) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("clip_comments").insert({
    workspace_id: workspaceId,
    clip_id: clipId,
    author_id: userId,
    timestamp_seconds: Math.max(0, Math.floor(timestampSeconds)),
    body: body.trim(),
  });
  assertOk(error, "Could not add timestamped comment.");
}

export async function signedClip(path: string) {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(CLIPS_BUCKET).createSignedUrl(path, 3600);
  assertOk(error, "Could not open the clip.");
  return data?.signedUrl ?? "";
}

export async function attachClipToTask(clipId: string, taskId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("clips").update({ task_id: taskId }).eq("id", clipId);
  assertOk(error, "Could not attach the clip.");
}

export async function listMindMaps(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("mind_maps")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  assertOk(error, "Could not load mind maps.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    mode: String(row.mode) as "blank" | "task",
    isPrivate: Boolean(row.is_private),
    colorBy: String(row.color_by) as "status" | "list",
    createdBy: String(row.created_by),
  }));
}

export async function createMindMap(workspaceId: string, title: string, mode: "blank" | "task", isPrivate: boolean) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("mind_maps")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      title: title.trim() || "Mind map",
      mode,
      is_private: isPrivate,
    })
    .select("id")
    .single();
  assertOk(error, "Could not create the mind map.");
  const id = String(data?.id);
  await supabase.from("mind_map_nodes").insert({
    map_id: id,
    label: title.trim() || "Central idea",
    position: 0,
    x: 420,
    y: 220,
    color: "#5F55EE",
  });
  return id;
}

export type MindNode = {
  id: string;
  mapId: string;
  parentId: string | null;
  taskId: string | null;
  label: string;
  color: string;
  position: number;
  x: number;
  y: number;
};

export async function listMindNodes(mapId: string): Promise<MindNode[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("mind_map_nodes")
    .select("*")
    .eq("map_id", mapId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load the mind map.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    mapId: String(row.map_id),
    parentId: row.parent_id ? String(row.parent_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    label: String(row.label),
    color: String(row.color ?? "#5F55EE"),
    position: Number(row.position ?? 0),
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
  }));
}

export async function insertMindNode(input: {
  mapId: string;
  parentId: string | null;
  label: string;
  position: number;
  x: number;
  y: number;
  color?: string;
}) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("mind_map_nodes")
    .insert({
      map_id: input.mapId,
      parent_id: input.parentId,
      label: input.label.trim() || "Idea",
      position: input.position,
      x: input.x,
      y: input.y,
      color: input.color ?? "#5F55EE",
    })
    .select("id")
    .single();
  assertOk(error, "Could not add the node.");
  return String(data?.id);
}

export async function updateMindNode(
  nodeId: string,
  patch: Partial<Pick<MindNode, "parentId" | "label" | "position" | "x" | "y" | "color" | "taskId">>
) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.parentId !== undefined) db.parent_id = patch.parentId;
  if (patch.label !== undefined) db.label = patch.label;
  if (patch.position !== undefined) db.position = patch.position;
  if (patch.x !== undefined) db.x = patch.x;
  if (patch.y !== undefined) db.y = patch.y;
  if (patch.color !== undefined) db.color = patch.color;
  if (patch.taskId !== undefined) db.task_id = patch.taskId;
  const { error } = await supabase.from("mind_map_nodes").update(db).eq("id", nodeId);
  assertOk(error, "Could not update the node.");
}

export async function deleteMindNode(nodeId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("mind_map_nodes").delete().eq("id", nodeId);
  assertOk(error, "Could not delete the node.");
}

export async function updateMindMap(mapId: string, patch: { mode?: "blank" | "task"; colorBy?: "status" | "list"; title?: string }) {
  const supabase = createClient();
  const db: Row = {};
  if (patch.mode) db.mode = patch.mode;
  if (patch.colorBy) db.color_by = patch.colorBy;
  if (patch.title) db.title = patch.title;
  const { error } = await supabase.from("mind_maps").update(db).eq("id", mapId);
  assertOk(error, "Could not update the mind map.");
}

export async function listLinkedDocs(taskId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("task_dependencies")
    .select("id, doc_ref")
    .eq("source_task_id", taskId)
    .eq("relation_type", "linked_doc");
  assertOk(error, "Could not load linked docs.");
  return (data ?? []).map((row) => ({ id: String(row.id), docId: String(row.doc_ref) }));
}
