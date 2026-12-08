"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createReminder } from "@/lib/supabase/productivity";
import { createClient } from "@/lib/supabase/client";

function defaultReminderTime() {
  const date = new Date(Date.now() + 86400000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset(), 0, 0);
  return date.toISOString().slice(0, 16);
}

export default function ReminderForm({ workspaceId, onCreated }: { workspaceId: string; onCreated?: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(defaultReminderTime);
  const [recurrence, setRecurrence] = useState("none");
  const [assignee, setAssignee] = useState("");
  const [taskId, setTaskId] = useState("");
  const [commentId, setCommentId] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const tasks = useQuery({
    queryKey: ["reminderTasks", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, lists!tasks_list_id_fkey!inner(spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId),
  });
  const comments = useQuery({
    queryKey: ["reminderComments", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("comments")
        .select("id, body_text, task_id")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId),
  });

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      if (!title.trim()) throw new Error("Name the reminder.");
      await createReminder({
        workspaceId,
        title,
        remindAt: new Date(when).toISOString(),
        recurrence,
        assigneeId: assignee.trim() || null,
        taskId: taskId || null,
        commentId: commentId || null,
        attachment,
      });
      await queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] });
      onCreated?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the reminder.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 p-4">
      <input data-testid="reminder-title" aria-label="Reminder title" value={title} onChange={(event) => setTitle(event.target.value)} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text" placeholder="Reminder" />
      <input data-testid="reminder-when" aria-label="Reminder time" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text" />
      <select aria-label="Recurrence" value={recurrence} onChange={(event) => setRecurrence(event.target.value)} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text">
        <option value="none">Does not repeat</option>
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
      </select>
      <input aria-label="Delegate to user id" value={assignee} onChange={(event) => setAssignee(event.target.value)} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text" placeholder="Assignee user id, optional" />
      <select data-testid="reminder-task" aria-label="Linked task" value={taskId} onChange={(event) => { setTaskId(event.target.value); setCommentId(""); }} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text">
        <option value="">No linked task</option>
        {(tasks.data ?? []).map((task) => <option key={String(task.id)} value={String(task.id)}>{String(task.task_name)}</option>)}
      </select>
      <select data-testid="reminder-comment" aria-label="Linked comment" value={commentId} onChange={(event) => {
        const next = event.target.value;
        setCommentId(next);
        const comment = (comments.data ?? []).find((item) => String(item.id) === next);
        if (comment) setTaskId(String(comment.task_id));
      }} disabled={!taskId} className="h-9 w-full rounded border border-cu-border bg-cu-page px-2 text-sm text-cu-text disabled:opacity-50">
        <option value="">No linked comment</option>
        {(comments.data ?? []).filter((comment) => String(comment.task_id) === taskId).map((comment) => <option key={String(comment.id)} value={String(comment.id)}>{String(comment.body_text).slice(0, 80)}</option>)}
      </select>
      <label className="block text-xs text-cu-text-secondary">
        Attachment (optional)
        <input data-testid="reminder-attachment-input" type="file" onChange={(event) => setAttachment(event.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs text-cu-text file:mr-2 file:rounded file:border-0 file:bg-cu-accent-soft file:px-2 file:py-1.5 file:text-cu-accent-text" />
      </label>
      <button type="button" data-testid="reminder-save" disabled={saving} className="h-9 rounded bg-cu-accent px-3 text-sm font-semibold text-white disabled:opacity-50" onClick={() => void save()}>{saving ? "Saving..." : "Save reminder"}</button>
      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
      <p className="text-xs text-cu-text-muted">Only the creator or the assignee can edit a delegated reminder. Files stay in private Supabase Storage.</p>
    </div>
  );
}
