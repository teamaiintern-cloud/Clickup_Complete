"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  FileText,
  Globe,
  LayoutGrid,
  Link2,
  List as ListIcon,
  Paperclip,
  Plus,
  Trash2,
} from "lucide-react";
import { findTaskLocation } from "@/lib/supabase/data";
import {
  createAttachmentSignedUrl,
  createTaskRelationship,
  deleteTaskRelationship,
  listAttachments,
  listTaskRelationships,
} from "@/lib/supabase/collaboration";

export default function LinksTask() {
  const params = useParams();
  const taskId = String(params?.taskId ?? "");
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<"squares" | "list">("list");
  const [urlDraft, setUrlDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const locationQuery = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const workspaceId = locationQuery.data?.workspaceId ?? "";

  const { data: relationships = [] } = useQuery({
    queryKey: ["taskRelationships", taskId],
    queryFn: () => listTaskRelationships(taskId),
    enabled: Boolean(taskId),
  });

  const { data: attachments = [] } = useQuery({
    queryKey: ["taskAttachments", taskId],
    queryFn: () => listAttachments(taskId),
    enabled: Boolean(taskId),
  });

  const urlLinks = relationships.filter(
    (rel) => rel.targetType === "url" || rel.targetType === "doc" || rel.targetType === "list"
  );

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlDraft.trim();
    if (!trimmed || !workspaceId) return;
    if (!/^https?:\/\//i.test(trimmed)) {
      setError("URL must start with https:// or http://");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await createTaskRelationship({
        workspaceId,
        sourceTaskId: taskId,
        targetType: "url",
        targetUrl: trimmed,
        targetTitle: titleDraft.trim() || trimmed.replace(/^https?:\/\//i, "").slice(0, 60),
        relationType: "external_link",
      });
      setUrlDraft("");
      setTitleDraft("");
      await queryClient.invalidateQueries({ queryKey: ["taskRelationships", taskId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-cu-page text-cu-text">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-cu-border bg-cu-surface px-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-cu-text">
          <Link2 className="h-3.5 w-3.5 text-cu-accent" />
          <span>Links & Files ({urlLinks.length + attachments.length})</span>
        </div>
        <div className="inline-flex overflow-hidden rounded-md border border-cu-border bg-cu-page">
          <button
            type="button"
            aria-label="Grid view"
            onClick={() => setViewMode("squares")}
            className={`inline-flex h-6 w-7 items-center justify-center ${
              viewMode === "squares"
                ? "bg-cu-accent-soft text-cu-accent-text"
                : "text-cu-text-muted hover:bg-cu-hover"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="List view"
            onClick={() => setViewMode("list")}
            className={`inline-flex h-6 w-7 items-center justify-center ${
              viewMode === "list"
                ? "bg-cu-accent-soft text-cu-accent-text"
                : "text-cu-text-muted hover:bg-cu-hover"
            }`}
          >
            <ListIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <form onSubmit={handleAddUrl} className="space-y-1.5 border-b border-cu-border bg-cu-surface/50 p-3">
        <input
          data-testid="links-url-input"
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          placeholder="https://example.com/spec"
          className="h-7 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
        />
        <div className="flex items-center gap-1.5">
          <input
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            placeholder="Label (optional)"
            className="h-7 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          />
          <button
            type="submit"
            data-testid="links-url-add"
            disabled={busy || !urlDraft.trim() || !workspaceId}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          >
            <Plus className="h-3 w-3" />
            <span>Add</span>
          </button>
        </div>
        {error && (
          <p className="text-[11px] text-red-500" role="alert">
            {error}
          </p>
        )}
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {urlLinks.length === 0 && attachments.length === 0 ? (
          <p className="text-xs text-cu-text-muted">No links or attachments on this task yet.</p>
        ) : (
          <div className={viewMode === "squares" ? "grid grid-cols-2 gap-2" : "space-y-1.5"}>
            {urlLinks.map((rel) => (
              <div
                key={rel.id}
                className="group flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface p-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {rel.targetType === "doc" ? (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-cu-accent" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                  )}
                  {rel.targetType === "url" && rel.targetUrl ? (
                    <a
                      href={rel.targetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate font-medium text-cu-text hover:text-cu-accent-text hover:underline"
                    >
                      {rel.targetTitle || rel.targetUrl}
                    </a>
                  ) : rel.targetType === "doc" && rel.targetDocId && workspaceId ? (
                    <Link
                      href={`/${workspaceId}/docs/${rel.targetDocId}`}
                      className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                    >
                      {rel.targetTitle || "Linked Doc"}
                    </Link>
                  ) : rel.targetType === "list" && rel.targetListId && workspaceId ? (
                    <Link
                      href={`/${workspaceId}/l/${rel.targetListId}`}
                      className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                    >
                      {rel.targetTitle || "Linked List"}
                    </Link>
                  ) : (
                    <span className="truncate font-medium text-cu-text">{rel.targetTitle}</span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Remove link"
                  onClick={() =>
                    void deleteTaskRelationship(rel.id).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["taskRelationships", taskId] })
                    )
                  }
                  className="shrink-0 rounded p-1 text-cu-text-muted opacity-70 hover:bg-cu-hover hover:text-red-500 group-hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}

            {attachments.map((file) => (
              <div
                key={file.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface p-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
                  <span className="truncate font-medium text-cu-text">{file.fileName}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Open ${file.fileName}`}
                  onClick={() =>
                    void createAttachmentSignedUrl(file.storagePath).then((url) =>
                      window.open(url, "_blank", "noopener")
                    )
                  }
                  className="shrink-0 rounded p-1 text-cu-accent-text hover:bg-cu-hover"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
