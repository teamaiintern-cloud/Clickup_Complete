"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, ExternalLink } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listAssignedComments, setAssignedCommentResolved } from "@/lib/supabase/shell";
import { HubFrame } from "../../_components/Suite/HubFrame";

export default function AssignedCommentsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [error, setError] = useState("");

  const comments = useQuery({
    queryKey: ["assignedComments", workspaceId],
    queryFn: () => listAssignedComments(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const rows = (comments.data ?? []).filter((c) => {
    if (filter === "open") return !c.resolvedAt;
    if (filter === "resolved") return Boolean(c.resolvedAt);
    return true;
  });

  return (
    <HubFrame
      title="Assigned Comments"
      subtitle="Resolve or reopen comments assigned to you across workspace tasks."
      error={error || (comments.error instanceof Error ? comments.error.message : "")}
      actions={
        <div className="flex items-center gap-1">
          {(["open", "resolved", "all"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`h-7 rounded-md border px-2.5 text-xs capitalize ${
                filter === tab
                  ? "border-cu-accent bg-cu-accent-soft font-semibold text-cu-accent-text"
                  : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      }
    >
      <ul className="space-y-2">
        {rows.length === 0 ? (
          <li className="rounded-lg border border-dashed border-cu-border bg-cu-surface p-8 text-center text-xs text-cu-text-muted">
            No {filter === "all" ? "" : `${filter} `}assigned comments.
          </li>
        ) : null}
        {rows.map((comment) => {
          const isResolved = Boolean(comment.resolvedAt);
          return (
            <li
              key={comment.id}
              data-testid="assigned-comment-row"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface px-3 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className={`text-sm ${isResolved ? "line-through text-cu-text-muted" : "text-cu-text"}`}>
                  {comment.body || "Comment"}
                </p>
                <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
                  <Link
                    href={`/t/${comment.taskId}#comment-${comment.id}`}
                    className="inline-flex items-center gap-1 text-cu-accent-text hover:underline"
                  >
                    {comment.taskName}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                  <span>·</span>
                  <span>{new Date(comment.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
              <button
                type="button"
                data-testid="assigned-comment-toggle"
                onClick={() => {
                  setError("");
                  void setAssignedCommentResolved(comment.id, !isResolved)
                    .then(() => queryClient.invalidateQueries({ queryKey: ["assignedComments", workspaceId] }))
                    .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not update."));
                }}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 font-medium transition-colors ${
                  isResolved
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                {isResolved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                <span>{isResolved ? "Reopen" : "Resolve"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </HubFrame>
  );
}
