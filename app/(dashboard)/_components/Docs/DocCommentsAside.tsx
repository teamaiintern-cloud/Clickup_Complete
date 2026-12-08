"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, PanelRightClose, PanelRightOpen, Send } from "lucide-react";
import { addInlineComment, listInlineComments } from "@/lib/supabase/docs";

export default function DocCommentsAside({
  pageId,
  canComment,
}: {
  pageId: string;
  canComment: boolean;
}) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState(false);

  const comments = useQuery({
    queryKey: ["docInlineComments", pageId],
    queryFn: () => listInlineComments(pageId),
    enabled: Boolean(pageId),
  });

  if (collapsed) {
    return (
      <div className="hidden lg:flex flex-col items-center border-l border-cu-border bg-cu-surface py-3 px-1.5">
        <button
          type="button"
          aria-label="Open comments sidebar"
          onClick={() => setCollapsed(false)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Doc comments"
      className="hidden lg:flex w-72 shrink-0 flex-col border-l border-cu-border bg-cu-surface p-3.5 text-xs"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-cu-border">
        <div className="flex items-center gap-1.5 font-semibold text-cu-text">
          <MessageSquare className="h-3.5 w-3.5 text-cu-accent-text" />
          <h2>Comments</h2>
          <span className="rounded-full bg-cu-page px-1.5 py-0.5 text-[10px] text-cu-text-muted">
            {(comments.data ?? []).length}
          </span>
        </div>
        <button
          type="button"
          aria-label="Collapse comments sidebar"
          onClick={() => setCollapsed(true)}
          className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
        >
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 flex-1 space-y-2 overflow-y-auto custom-scrollbar">
        {(comments.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-[11px] text-cu-text-muted">
            No page comments yet. Highlight text or add a note below.
          </p>
        ) : (
          (comments.data ?? []).map((item) => (
            <div
              key={item.id}
              data-testid="doc-inline-comment-item"
              className="rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text-secondary space-y-1"
            >
              <p className="text-[11px] font-medium text-cu-accent-text">“{item.quote}”</p>
              <p className="text-cu-text whitespace-pre-wrap">{item.body}</p>
            </div>
          ))
        )}
      </div>

      {error ? (
        <p className="mt-2 text-[11px] text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      <form
        className="mt-3 space-y-2 border-t border-cu-border pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!comment.trim() || !pageId || !canComment) return;
          void addInlineComment(pageId, "Page", comment)
            .then(() => {
              setComment("");
              return comments.refetch();
            })
            .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not add the comment."));
        }}
      >
        <input
          data-testid="doc-inline-comment"
          aria-label="Inline comment"
          value={comment}
          disabled={!canComment || !pageId}
          placeholder={canComment ? "Comment on this page…" : "Comment permission required"}
          onChange={(event) => setComment(event.target.value)}
          className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
        />
        <button
          type="submit"
          data-testid="doc-comment-add"
          disabled={!canComment || !pageId || !comment.trim()}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
        >
          <Send className="h-3 w-3" />
          <span>Add comment</span>
        </button>
      </form>
    </aside>
  );
}
