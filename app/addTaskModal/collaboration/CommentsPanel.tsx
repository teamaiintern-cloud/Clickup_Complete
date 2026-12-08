"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AtSign, CheckCircle2, Clock, FileText, ListTodo, Send, User } from "lucide-react";
import { findTaskLocation, listWorkspaceProfiles } from "@/lib/supabase/data";
import { listDocs } from "@/lib/supabase/docs";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { canScheduleComments, mentionToken } from "@/lib/collaboration/mentions";
import { renderCommentHtml } from "@/lib/collaboration/sanitize";
import {
  convertCommentToTask,
  createComment,
  getWorkspacePlan,
  listActivity,
  listComments,
  listReactions,
  listTaskSummaries,
  toggleReaction,
  updateComment,
  type CommentRecord,
} from "@/lib/supabase/collaboration";

const REACTIONS = ["👍", "❤️", "✅", "👀"];

function stamp(iso: string) {
  return iso.replace("T", " ").slice(0, 16);
}

function wrapSelection(value: string, start: number, end: number, tag: string) {
  const selected = value.slice(start, end) || "text";
  return `${value.slice(0, start)}<${tag}>${selected}</${tag}>${value.slice(end)}`;
}

export default function CommentsPanel() {
  const params = useParams();
  const router = useRouter();
  const taskId = String(params.taskId ?? "");
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [parentId, setParentId] = useState<string | null>(null);
  const [assigneeId, setAssigneeId] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [message, setMessage] = useState("");
  const [docNotice, setDocNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [commentFilter, setCommentFilter] = useState<"all" | "assigned" | "open">("all");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  const locationQuery = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const workspaceId = locationQuery.data?.workspaceId ?? "";
  const listId = locationQuery.data?.listId ?? "";

  const { data: plan = "free" } = useQuery({
    queryKey: ["workspacePlan", workspaceId],
    queryFn: () => getWorkspacePlan(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { data: members = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { data: docs = [] } = useQuery({
    queryKey: ["taskMentionDocs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { data: siblingTasks = [] } = useQuery({
    queryKey: ["taskSummaries", listId],
    queryFn: () => listTaskSummaries(listId),
    enabled: Boolean(listId),
  });
  const { data: comments = [] } = useQuery({
    queryKey: ["taskComments", taskId],
    queryFn: () => listComments(taskId),
    enabled: Boolean(taskId),
  });
  const commentIds = comments.map((comment) => comment.id);
  const { data: reactions = [] } = useQuery({
    queryKey: ["taskReactions", taskId, commentIds.join(",")],
    queryFn: () => listReactions(commentIds),
    enabled: commentIds.length > 0,
  });
  const { data: activity = [] } = useQuery({
    queryKey: ["taskActivity", taskId],
    queryFn: () => listActivity(taskId),
    enabled: Boolean(taskId),
  });
  const { data: live = "connecting" } = useQuery({
    queryKey: ["taskLive", taskId],
    queryFn: async () => "connecting",
    enabled: false,
    initialData: "connecting",
  });

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of members) map.set(member.id, member.signUpFullName || member.signUpEmail);
    return map;
  }, [members]);

  const schedulingEnabled = canScheduleComments(plan);

  const roots = useMemo(() => {
    return comments
      .filter((comment) => !comment.parentCommentId)
      .filter((comment) => {
        if (commentFilter === "assigned") return Boolean(comment.assigneeId);
        if (commentFilter === "open") return Boolean(comment.assigneeId) && !comment.resolvedAt;
        return true;
      });
  }, [comments, commentFilter]);

  const repliesOf = (id: string) => comments.filter((comment) => comment.parentCommentId === id);

  const mentionOptions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const items: Array<{ kind: "user" | "task" | "doc"; id: string; label: string }> = [
      ...members.map((m) => ({
        kind: "user" as const,
        id: m.id,
        label: m.signUpFullName || m.signUpEmail,
      })),
      ...siblingTasks.map((t) => ({
        kind: "task" as const,
        id: t.id,
        label: t.taskName,
      })),
      ...docs
        .filter((d) => !d.isTemplate)
        .map((d) => ({
          kind: "doc" as const,
          id: d.id,
          label: d.title,
        })),
    ];
    return items.filter((item) => !q || item.label.toLowerCase().includes(q)).slice(0, 10);
  }, [mentionQuery, members, siblingTasks, docs]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["taskComments", taskId] });
    await queryClient.invalidateQueries({ queryKey: ["taskActivity", taskId] });
    await queryClient.invalidateQueries({ queryKey: ["taskReactions", taskId] });
  };

  const send = async () => {
    if (!workspaceId) return;
    setBusy(true);
    setMessage("");
    try {
      await createComment({
        workspaceId,
        taskId,
        parentCommentId: parentId,
        bodyHtml: draft,
        assigneeId: assigneeId || null,
        scheduledSendAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
      });
      setDraft("");
      setParentId(null);
      setScheduleAt("");
      setMentionQuery(null);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not post the comment.");
    } finally {
      setBusy(false);
    }
  };

  const applyMentionChoice = (item: { kind: "user" | "task" | "doc"; id: string; label: string }) => {
    const token = mentionToken(item);
    setDraft((prev) => {
      const idx = prev.lastIndexOf("@");
      if (idx >= 0 && mentionQuery !== null) {
        return `${prev.slice(0, idx)}${token} `;
      }
      return `${prev} ${token} `.trimStart();
    });
    setMentionQuery(null);
  };

  const insertMention = (kind: "user" | "task" | "doc") => {
    if (kind === "user") {
      const member = members.find((item) => item.id !== userId) ?? members[0];
      if (!member) return;
      setDraft((value) =>
        `${value} ${mentionToken({ kind: "user", id: member.id, label: member.signUpFullName || "Teammate" })}`.trim()
      );
      return;
    }
    if (kind === "task") {
      setDraft((value) =>
        `${value} ${mentionToken({ kind: "task", id: taskId, label: "This task" })}`.trim()
      );
      return;
    }
    const doc = docs.find((item) => !item.isTemplate) ?? docs[0];
    if (!doc) {
      setDocNotice("Create a Doc in this workspace before mentioning one.");
      return;
    }
    setDocNotice("");
    setDraft((value) =>
      `${value} ${mentionToken({ kind: "doc", id: doc.id, label: doc.title })}`.trim()
    );
  };

  const handleDraftChange = (nextValue: string) => {
    setDraft(nextValue);
    const match = nextValue.match(/(?:^|\s)@([a-zA-Z0-9 _-]{0,30})$/);
    setMentionQuery(match ? match[1] : null);
  };

  const renderComment = (comment: CommentRecord, nested = false) => {
    const mine = comment.authorId === userId;
    const assigned = Boolean(comment.assigneeId);
    return (
      <article
        key={comment.id}
        id={`comment-${comment.id}`}
        data-testid="comment-body"
        className={`scroll-mt-20 rounded-lg border p-2.5 text-cu-text transition-colors ${
          comment.resolvedAt
            ? "border-emerald-500/30 bg-emerald-500/5"
            : "border-cu-border bg-cu-surface/50"
        } ${nested ? "ml-4 mt-2" : "mt-2"}`}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (target.dataset.mention === "doc" && target.dataset.id && workspaceId) {
            router.push(`/${workspaceId}/docs/${target.dataset.id}`);
          }
          if (target.dataset.mention === "task" && target.dataset.id) {
            router.push(`/t/${target.dataset.id}`);
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-cu-text-muted">
          <span className="font-semibold text-cu-text">
            {names.get(comment.authorId) || "Teammate"}
          </span>
          <time dateTime={comment.createdAt}>{stamp(comment.createdAt)}</time>
          {comment.scheduledSendAt && !comment.sentAt ? (
            <span
              data-testid="comment-scheduled"
              className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300"
            >
              <Clock className="h-2.5 w-2.5" />
              Scheduled for {stamp(comment.scheduledSendAt)}
            </span>
          ) : null}
          {assigned ? (
            <span
              data-testid="comment-assigned-badge"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                comment.resolvedAt
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                  : "bg-cu-accent-soft text-cu-accent-text"
              }`}
            >
              {comment.resolvedAt && <CheckCircle2 className="h-2.5 w-2.5" />}
              Assigned to {names.get(comment.assigneeId || "") || "teammate"}
              {comment.resolvedAt ? " · Resolved" : " · Open"}
            </span>
          ) : null}
        </div>
        {editingId === comment.id ? (
          <textarea
            aria-label="Edit comment"
            className="mt-2 w-full rounded-md border border-cu-border bg-cu-page p-2 text-xs text-cu-text"
            value={editDraft}
            onChange={(event) => setEditDraft(event.target.value)}
          />
        ) : (
          <div
            className="mt-1 text-xs text-cu-text break-words [&_.mention-chip]:font-medium [&_.mention-chip]:text-cu-accent-text"
            dangerouslySetInnerHTML={{ __html: renderCommentHtml(comment.bodyHtml) }}
          />
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {REACTIONS.map((emoji) => {
            const existing = reactions.find(
              (reaction) =>
                reaction.commentId === comment.id &&
                reaction.emoji === emoji &&
                reaction.userId === userId
            );
            const count = reactions.filter(
              (reaction) => reaction.commentId === comment.id && reaction.emoji === emoji
            ).length;
            return (
              <button
                key={emoji}
                type="button"
                className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                  existing
                    ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                    : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                }`}
                onClick={() => {
                  if (!userId) return;
                  void toggleReaction(comment.id, emoji, userId, existing?.id).then(refresh);
                }}
              >
                {emoji} {count || ""}
              </button>
            );
          })}
          <button
            type="button"
            className="px-1 text-[11px] text-cu-text-secondary hover:text-cu-text"
            onClick={() => setParentId(comment.id)}
          >
            Reply
          </button>
          {mine ? (
            <>
              <button
                type="button"
                className="px-1 text-[11px] text-cu-text-secondary hover:text-cu-text"
                onClick={() => {
                  setEditingId(comment.id);
                  setEditDraft(comment.bodyHtml);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="px-1 text-[11px] text-red-500 hover:underline"
                onClick={() =>
                  void updateComment(comment.id, { deletedAt: new Date().toISOString() }).then(
                    refresh
                  )
                }
              >
                Delete
              </button>
            </>
          ) : null}
          {assigned && userId ? (
            <button
              type="button"
              data-testid="comment-resolve-btn"
              className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] font-medium text-cu-text hover:bg-cu-hover"
              onClick={() =>
                void updateComment(comment.id, {
                  resolvedAt: comment.resolvedAt ? null : new Date().toISOString(),
                  resolvedBy: comment.resolvedAt ? null : userId,
                }).then(refresh)
              }
            >
              {comment.resolvedAt ? "Reopen" : "Resolve"}
            </button>
          ) : null}
          <button
            type="button"
            className="px-1 text-[11px] text-cu-text-secondary hover:text-cu-text"
            onClick={() => {
              if (!listId || !workspaceId) return;
              void convertCommentToTask({ comment, listId, workspaceId })
                .then((created) => setMessage(`Created task ${created.taskName}`))
                .then(refresh)
                .catch((error: unknown) =>
                  setMessage(
                    error instanceof Error ? error.message : "Could not convert the comment."
                  )
                );
            }}
          >
            Convert to task
          </button>
        </div>
        {editingId === comment.id ? (
          <button
            type="button"
            className="mt-1 text-xs font-semibold text-cu-accent-text hover:underline"
            onClick={() =>
              void updateComment(comment.id, { bodyHtml: editDraft })
                .then(() => setEditingId(null))
                .then(refresh)
            }
          >
            Save edit
          </button>
        ) : null}
        {repliesOf(comment.id).map((reply) => renderComment(reply, true))}
      </article>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-cu-page text-cu-text">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-3 py-2">
        <h2 className="text-xs font-semibold text-cu-text">Activity & Comments</h2>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-cu-border bg-cu-page p-0.5 text-[10px]">
            {(["all", "assigned", "open"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCommentFilter(mode)}
                className={`rounded px-1.5 py-0.5 capitalize ${
                  commentFilter === mode
                    ? "bg-cu-accent-soft font-semibold text-cu-accent-text"
                    : "text-cu-text-muted hover:text-cu-text"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <span
            data-testid="realtime-status"
            className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400"
          >
            {live === "live" ? "Live" : "Connecting"}
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 custom-scrollbar">
        {roots.map((comment) => renderComment(comment))}
        {roots.length === 0 ? (
          <p className="text-xs text-cu-text-muted">No matching comments yet.</p>
        ) : null}
        <h3 className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">
          Activity
        </h3>
        <ol className="mt-1 space-y-1" data-testid="task-activity">
          {activity.map((item) => (
            <li key={item.id} className="text-[11px] text-cu-text-secondary break-words">
              <time dateTime={item.createdAt}>{stamp(item.createdAt)}</time> {item.action}
            </li>
          ))}
        </ol>
      </div>

      <div className="relative border-t border-cu-border bg-cu-surface/60 p-2.5">
        {/* Live @ Mention Popover (People / Tasks / Docs) */}
        {mentionQuery !== null && mentionOptions.length > 0 && (
          <div
            data-testid="mention-popover"
            className="absolute bottom-full left-2.5 right-2.5 z-40 mb-1 max-h-48 overflow-y-auto rounded-lg border border-cu-border bg-cu-elevated p-1 shadow-cu-4"
          >
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
              Mention People, Tasks, or Docs
            </p>
            {mentionOptions.map((item) => (
              <button
                key={`${item.kind}:${item.id}`}
                type="button"
                onClick={() => applyMentionChoice(item)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-cu-text hover:bg-cu-hover"
              >
                {item.kind === "user" && <User className="h-3.5 w-3.5 text-cu-accent" />}
                {item.kind === "task" && <ListTodo className="h-3.5 w-3.5 text-sky-500" />}
                {item.kind === "doc" && <FileText className="h-3.5 w-3.5 text-emerald-500" />}
                <span className="truncate font-medium">{item.label}</span>
                <span className="ml-auto text-[10px] uppercase text-cu-text-muted">
                  {item.kind}
                </span>
              </button>
            ))}
          </div>
        )}

        {parentId ? (
          <div className="mb-1 flex items-center justify-between text-[11px] text-cu-text-muted">
            <span>Replying in thread</span>
            <button
              type="button"
              onClick={() => setParentId(null)}
              className="text-cu-accent-text hover:underline"
            >
              Cancel
            </button>
          </div>
        ) : null}

        <div className="mb-1.5 flex flex-wrap gap-1">
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              setDraft((value) => wrapSelection(value, selection.start, selection.end, "b"))
            }
          >
            Bold
          </button>
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              setDraft((value) => wrapSelection(value, selection.start, selection.end, "i"))
            }
          >
            Italic
          </button>
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              setDraft((value) => wrapSelection(value, selection.start, selection.end, "code"))
            }
          >
            Code
          </button>
          <button
            type="button"
            title="Open @ mention picker"
            className="inline-flex items-center gap-0.5 rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => setMentionQuery((q) => (q === null ? "" : null))}
          >
            <AtSign className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => insertMention("user")}
          >
            Mention
          </button>
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => insertMention("task")}
          >
            Task
          </button>
          <button
            type="button"
            className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => insertMention("doc")}
          >
            Doc
          </button>
        </div>

        <textarea
          aria-label="Write a comment"
          data-testid="comment-composer"
          className="h-16 w-full resize-none rounded-md border border-cu-border bg-cu-page p-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          placeholder="Write a comment... Type @ to mention people, tasks, or docs"
          value={draft}
          onSelect={(event) => {
            const target = event.currentTarget;
            setSelection({ start: target.selectionStart ?? 0, end: target.selectionEnd ?? 0 });
          }}
          onChange={(event) => handleDraftChange(event.target.value)}
        />

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Assign comment"
            data-testid="comment-assignee-select"
            className="h-7 max-w-[130px] rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
            value={assigneeId}
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.signUpFullName || member.signUpEmail}
              </option>
            ))}
          </select>
          <input
            aria-label="Schedule comment"
            data-testid="comment-schedule"
            type="datetime-local"
            className="h-7 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text disabled:opacity-50"
            disabled={!schedulingEnabled}
            title={
              schedulingEnabled
                ? "Schedule this comment"
                : "Scheduled comments require an Unlimited plan or higher"
            }
            value={scheduleAt}
            onChange={(event) => setScheduleAt(event.target.value)}
          />
          <button
            type="button"
            data-testid="comment-send"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
            disabled={busy || !draft.trim()}
            onClick={() => void send()}
          >
            <Send className="h-3 w-3" />
            <span>{scheduleAt ? "Schedule" : "Send"}</span>
          </button>
        </div>

        {!schedulingEnabled ? (
          <p className="mt-1 text-[11px] text-cu-text-muted">
            Scheduled comments require an Unlimited plan or higher.
          </p>
        ) : null}
        {message ? (
          <p className="mt-1 text-xs text-cu-text-secondary" role="status">
            {message}
          </p>
        ) : null}
        {docNotice ? (
          <p className="mt-1 text-xs text-cu-text-secondary" role="status">
            {docNotice}
          </p>
        ) : null}
      </div>
    </div>
  );
}
