"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, Megaphone, Trash2 } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { createPost, deletePost, listPosts } from "@/lib/supabase/shell";
import { createQuickTask } from "@/lib/supabase/suite";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function PostsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<"Announcement" | "Update" | "Idea">("Update");
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);
  const [error, setError] = useState("");

  const posts = useQuery({
    queryKey: ["posts", workspaceId],
    queryFn: () => listPosts(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["peopleProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const names = new Map(
    (people.data ?? []).map((person) => [person.id, person.signUpFullName || person.signUpEmail || "Member"])
  );

  return (
    <HubFrame
      title="Posts"
      subtitle="Workspace announcements, updates, and discussions."
      error={error || (posts.error instanceof Error ? posts.error.message : "")}
    >
      {notice ? (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>
            {notice.text}{" "}
            {notice.href ? (
              <Link href={notice.href} className="font-semibold underline">
                Open task
              </Link>
            ) : null}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </div>
      ) : null}

      <form
        className="mb-4 flex flex-wrap gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!body.trim()) return;
          setError("");
          void createPost(workspaceId, `[${category}] ${body.trim()}`)
            .then(() => {
              setBody("");
              return queryClient.invalidateQueries({ queryKey: ["posts", workspaceId] });
            })
            .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not publish."));
        }}
      >
        <select
          className={fieldClass}
          value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}
          aria-label="Post type"
        >
          <option value="Announcement">Announcement</option>
          <option value="Update">Update</option>
          <option value="Idea">Idea</option>
        </select>
        <input
          className={`${fieldClass} min-w-[200px] flex-1`}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Share an update with your workspace…"
          aria-label="Post"
        />
        <PrimaryButton type="submit">Post</PrimaryButton>
      </form>

      {(posts.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No posts"
          body="Write the first post for this workspace."
          label="Refresh"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ["posts", workspaceId] })}
        />
      ) : (
        <ul className="space-y-2.5">
          {(posts.data ?? []).map((post) => (
            <li key={post.id} className="rounded-xl border border-cu-border bg-cu-surface p-3.5 text-sm space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-cu-text-muted">
                <span className="inline-flex items-center gap-1.5 font-semibold text-cu-text">
                  <Megaphone className="h-3.5 w-3.5 text-cu-accent-text" />
                  {names.get(post.authorId) ?? "Member"}
                </span>
                <span>{new Date(post.createdAt).toLocaleString()}</span>
              </div>
              <p className="whitespace-pre-wrap text-cu-text">{post.body}</p>
              <div className="flex items-center gap-3 pt-1 text-[11px] text-cu-text-secondary">
                <button
                  type="button"
                  onClick={() =>
                    void createQuickTask(workspaceId, post.body.slice(0, 100), post.body)
                      .then((t) => setNotice({ text: "Task created from post.", href: `/t/${t.id}` }))
                      .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create task."))
                  }
                  className="inline-flex items-center gap-1 hover:text-cu-accent-text"
                >
                  <CheckSquare className="h-3 w-3" /> Convert to task
                </button>
                {post.authorId === userId ? (
                  <button
                    type="button"
                    onClick={() =>
                      void deletePost(post.id)
                        .then(() => queryClient.invalidateQueries({ queryKey: ["posts", workspaceId] }))
                        .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not delete post."))
                    }
                    className="inline-flex items-center gap-1 hover:text-red-500"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </HubFrame>
  );
}
