"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, MessageSquare, Send } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listInbox, setInboxRead } from "@/lib/supabase/inbox";
import { createComment } from "@/lib/supabase/collaboration";
import { HubFrame, fieldClass } from "../../_components/Suite/HubFrame";

export default function RepliesPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [sentId, setSentId] = useState("");

  const inbox = useQuery({
    queryKey: ["inbox", workspaceId],
    queryFn: () => listInbox(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const replies = (inbox.data ?? []).filter((item) => {
    if (item.clearedAt) return false;
    if (item.kind !== "mention" && item.kind !== "reply") return false;
    if (filter === "unread" && item.readAt) return false;
    return true;
  });

  return (
    <HubFrame
      title="Replies"
      subtitle="Mentions and comment threads waiting for your response."
      error={error || (inbox.error instanceof Error ? inbox.error.message : "")}
      actions={
        <div className="flex items-center gap-1">
          {(["all", "unread"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilter(mode)}
              className={`h-7 rounded-md border px-2.5 text-xs capitalize ${
                filter === mode
                  ? "border-cu-accent bg-cu-accent-soft font-semibold text-cu-accent-text"
                  : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      }
    >
      <ul className="space-y-2.5">
        {replies.length === 0 ? (
          <li className="rounded-lg border border-dashed border-cu-border bg-cu-surface p-8 text-center text-xs text-cu-text-muted">
            No {filter === "unread" ? "unread " : ""}replies or mentions right now.
          </li>
        ) : null}
        {replies.map((item) => (
          <li key={item.id} className="rounded-lg border border-cu-border bg-cu-surface p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-cu-accent-text" />
                {item.taskId ? (
                  <Link
                    href={item.commentId ? `/t/${item.taskId}#comment-${item.commentId}` : `/t/${item.taskId}`}
                    className="truncate text-sm font-medium text-cu-accent-text hover:underline"
                  >
                    {item.title}
                  </Link>
                ) : (
                  <span className="truncate text-sm font-medium text-cu-text">{item.title}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  void setInboxRead(item.id, !item.readAt).then(() =>
                    queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] })
                  )
                }
                className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
              >
                <Check className="h-3 w-3" />
                {item.readAt ? "Mark unread" : "Mark read"}
              </button>
            </div>

            {item.taskId ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = (replyDrafts[item.id] ?? "").trim();
                  if (!text || !item.taskId) return;
                  setError("");
                  void createComment({
                    workspaceId,
                    taskId: item.taskId,
                    bodyHtml: `<p>${text}</p>`,
                  })
                    .then(async () => {
                      await setInboxRead(item.id, true);
                      setReplyDrafts((prev) => ({ ...prev, [item.id]: "" }));
                      setSentId(item.id);
                      setTimeout(() => setSentId(""), 1500);
                      await queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
                    })
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not send reply."));
                }}
              >
                <input
                  value={replyDrafts[item.id] ?? ""}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  placeholder="Write an inline reply…"
                  aria-label={`Reply to ${item.title}`}
                  className={`${fieldClass} flex-1`}
                />
                <button
                  type="submit"
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-2.5 font-semibold text-white hover:bg-cu-accent-hover"
                >
                  <Send className="h-3 w-3" />
                  {sentId === item.id ? "Sent" : "Reply"}
                </button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </HubFrame>
  );
}
