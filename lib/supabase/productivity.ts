import { createClient } from "@/lib/supabase/client";
import { requireCurrentUserId } from "@/lib/supabase/auth";

type AnyRow = Record<string, unknown>;

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

export type Reminder = {
  id: string;
  title: string;
  remindAt: string;
  recurrence: string;
  completedAt: string | null;
  snoozedUntil: string | null;
  assigneeId: string | null;
  creatorId: string;
  taskId: string | null;
  commentId: string | null;
  attachmentPath: string | null;
  attachmentName: string | null;
};

export const REMINDER_BUCKET = "reminder-attachments";

export async function listReminders(workspaceId: string): Promise<Reminder[]> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("reminders")
    .select("id, title, remind_at, recurrence, completed_at, snoozed_until, assignee_id, creator_id, task_id, comment_id, attachment_path, attachment_name")
    .eq("workspace_id", workspaceId)
    .order("remind_at", { ascending: true });
  assertOk(error, "Could not load reminders.");
  return (data ?? []).map((row) => {
    const item = row as AnyRow;
    return {
      id: String(item.id),
      title: String(item.title),
      remindAt: String(item.remind_at),
      recurrence: String(item.recurrence),
      completedAt: item.completed_at ? String(item.completed_at) : null,
      snoozedUntil: item.snoozed_until ? String(item.snoozed_until) : null,
      assigneeId: item.assignee_id ? String(item.assignee_id) : null,
      creatorId: String(item.creator_id),
      taskId: item.task_id ? String(item.task_id) : null,
      commentId: item.comment_id ? String(item.comment_id) : null,
      attachmentPath: item.attachment_path ? String(item.attachment_path) : null,
      attachmentName: item.attachment_name ? String(item.attachment_name) : null,
    };
  });
}

export async function createReminder(input: {
  workspaceId: string;
  title: string;
  remindAt: string;
  recurrence?: string;
  assigneeId?: string | null;
  taskId?: string | null;
  commentId?: string | null;
  attachment?: File | null;
}) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase.from("reminders").insert({
    workspace_id: input.workspaceId,
    creator_id: userId,
    assignee_id: input.assigneeId || null,
    title: input.title.trim(),
    remind_at: input.remindAt,
    recurrence: input.recurrence || "none",
    task_id: input.taskId || null,
    comment_id: input.commentId || null,
  }).select("id").single();
  assertOk(error, "Could not create the reminder.");
  const reminderId = String(data?.id ?? "");
  if (!reminderId) throw new Error("Could not create the reminder.");

  if (input.attachment) {
    const { validateAttachment, safeStorageFileName } = await import("@/lib/collaboration/files");
    const valid = validateAttachment(input.attachment);
    if (!valid.ok) {
      await supabase.from("reminders").delete().eq("id", reminderId);
      throw new Error(valid.error);
    }
    const path = `${input.workspaceId}/${reminderId}/${crypto.randomUUID()}-${safeStorageFileName(input.attachment.name)}`;
    const { error: uploadError } = await supabase.storage.from(REMINDER_BUCKET).upload(path, input.attachment, {
      contentType: input.attachment.type,
      upsert: false,
    });
    if (uploadError) {
      await supabase.from("reminders").delete().eq("id", reminderId);
      throw new Error(uploadError.message || "Could not store the reminder attachment.");
    }
    const { error: linkError } = await supabase.from("reminders").update({
      attachment_path: path,
      attachment_name: input.attachment.name,
    }).eq("id", reminderId);
    if (linkError) {
      await supabase.storage.from(REMINDER_BUCKET).remove([path]);
      await supabase.from("reminders").delete().eq("id", reminderId);
      throw new Error(linkError.message || "Could not link the reminder attachment.");
    }
  }
  return reminderId;
}

export async function downloadReminderAttachment(reminder: Reminder) {
  if (!reminder.attachmentPath || !reminder.attachmentName) throw new Error("This reminder has no attachment.");
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(REMINDER_BUCKET).createSignedUrl(reminder.attachmentPath, 120);
  assertOk(error, "Could not open the reminder attachment.");
  if (!data?.signedUrl) throw new Error("Could not open the reminder attachment.");
  const response = await fetch(data.signedUrl);
  if (!response.ok) throw new Error("Could not download the reminder attachment.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = reminder.attachmentName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function updateReminder(
  id: string,
  patch: { title?: string; remindAt?: string; completedAt?: string | null; snoozedUntil?: string | null; recurrence?: string }
) {
  const db: AnyRow = {};
  if (patch.title !== undefined) db.title = patch.title.trim();
  if (patch.remindAt !== undefined) db.remind_at = patch.remindAt;
  if (patch.completedAt !== undefined) db.completed_at = patch.completedAt;
  if (patch.snoozedUntil !== undefined) db.snoozed_until = patch.snoozedUntil;
  if (patch.recurrence !== undefined) db.recurrence = patch.recurrence;
  const supabase = createClient();
  const { error } = await supabase.from("reminders").update(db).eq("id", id);
  assertOk(error, "Could not update the reminder.");
}

export async function listPersonalPriorities(workspaceId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("personal_priorities")
    .select("task_id, position, tasks(task_name)")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load personal priorities.");
  return (data ?? []).map((row) => {
    const task = row.tasks as { task_name?: string } | { task_name?: string }[] | null;
    const name = Array.isArray(task) ? task[0]?.task_name : task?.task_name;
    return { taskId: String(row.task_id), position: Number(row.position), taskName: name || "Task" };
  });
}

export async function savePersonalPriorityOrder(workspaceId: string, taskIds: string[]) {
  const userId = await requireCurrentUserId();
  const uniqueIds = Array.from(new Set(taskIds.filter(Boolean)));
  const supabase = createClient();
  if (uniqueIds.length === 0) return;
  const { error } = await supabase.from("personal_priorities").upsert(
    uniqueIds.map((task_id, position) => ({ workspace_id: workspaceId, user_id: userId, task_id, position })),
    { onConflict: "user_id,task_id" }
  );
  assertOk(error, "Could not save personal priorities.");
}

export async function removePersonalPriority(workspaceId: string, taskId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase
    .from("personal_priorities")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("task_id", taskId);
  assertOk(error, "Could not remove personal priority.");
}

export async function ensurePersonalList(workspaceId: string) {
  await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase.rpc("ensure_personal_list", {
    p_workspace_id: workspaceId,
  });
  assertOk(error, "Could not load or create your Personal List.");
  if (!data) throw new Error("Could not load or create your Personal List.");
  return String(data);
}

export async function loadFocusMode(workspaceId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data } = await supabase
    .from("user_workspace_settings")
    .select("focus_mode")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  return Boolean(data?.focus_mode);
}

export async function saveFocusMode(workspaceId: string, focusMode: boolean) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_workspace_settings").upsert({
    workspace_id: workspaceId,
    user_id: userId,
    focus_mode: focusMode,
  });
  assertOk(error, "Could not save focus mode.");
}

export async function muteInboxTask(workspaceId: string, taskId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("inbox_mutes").insert({
    workspace_id: workspaceId,
    user_id: userId,
    task_id: taskId,
  });
  assertOk(error, "Could not mute the task.");
}

export async function deleteReminder(id: string, attachmentPath?: string | null) {
  const supabase = createClient();
  if (attachmentPath) {
    const { error: storageError } = await supabase.storage.from(REMINDER_BUCKET).remove([attachmentPath]);
    assertOk(storageError, "Could not remove the reminder attachment.");
  }
  const { error } = await supabase.from("reminders").delete().eq("id", id);
  assertOk(error, "Could not delete the reminder.");
}

export const HOME_CARDS = [
  "recents",
  "my-work",
  "assigned",
  "favorites",
  "priorities",
  "personal-list",
  "assigned-comments",
  "agenda",
  "reminders",
] as const;

export type HomeCardKey = (typeof HOME_CARDS)[number];

export async function listHomeCardOrder(workspaceId: string): Promise<HomeCardKey[]> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("home_card_orders")
    .select("card_key, position")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load the home layout.");
  const saved = (data ?? []).map((row) => String(row.card_key) as HomeCardKey);
  return [...saved, ...HOME_CARDS.filter((key) => !saved.includes(key))];
}

export async function saveHomeCardOrder(workspaceId: string, keys: HomeCardKey[]) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("home_card_orders").upsert(
    keys.map((card_key, position) => ({
      workspace_id: workspaceId,
      user_id: userId,
      card_key,
      position,
    })),
    { onConflict: "workspace_id,user_id,card_key" }
  );
  assertOk(error, "Could not save the home layout.");
}

export async function listRecentSearches(workspaceId: string): Promise<string[]> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("recent_searches")
    .select("query")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .order("searched_at", { ascending: false })
    .limit(8);
  assertOk(error, "Could not load recent searches.");
  return (data ?? []).map((row) => String(row.query));
}

export async function rememberSearch(workspaceId: string, query: string) {
  const trimmed = query.trim();
  if (!workspaceId || trimmed.length < 2) return;
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("recent_searches").insert({
    workspace_id: workspaceId,
    user_id: userId,
    query: trimmed.slice(0, 120),
  });
  assertOk(error, "Could not save the search.");
}

export async function issueViewShare(viewId: string) {
  const token = crypto.randomUUID().replace(/-/g, "");
  const supabase = createClient();
  const { error } = await supabase
    .from("saved_views")
    .update({ share_token: token, share_revoked: false })
    .eq("id", viewId);
  assertOk(error, "Could not create the share link.");
  return token;
}

export async function revokeViewShare(viewId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("saved_views").update({ share_revoked: true }).eq("id", viewId);
  assertOk(error, "Could not revoke the share link.");
}

export type NotificationPrefs = {
  notifyInApp: boolean;
  notifyEmail: boolean;
  notifyPush: boolean;
};

export async function loadNotificationPrefs(workspaceId: string): Promise<NotificationPrefs> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data } = await supabase
    .from("user_workspace_settings")
    .select("notify_in_app, notify_email, notify_push")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  return {
    notifyInApp: data?.notify_in_app ?? true,
    notifyEmail: Boolean(data?.notify_email),
    notifyPush: Boolean(data?.notify_push),
  };
}

export async function saveNotificationPrefs(workspaceId: string, prefs: NotificationPrefs) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_workspace_settings").upsert(
    {
      workspace_id: workspaceId,
      user_id: userId,
      notify_in_app: prefs.notifyInApp,
      notify_email: prefs.notifyEmail,
      notify_push: prefs.notifyPush,
    },
    { onConflict: "workspace_id,user_id" }
  );
  assertOk(error, "Could not save notification preferences.");
}

