"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckSquare,
  ExternalLink,
  FileText,
  Globe,
  List as ListIcon,
  Network,
  Plus,
  Trash2,
} from "lucide-react";
import { findTaskLocation } from "@/lib/supabase/data";
import { listDocs } from "@/lib/supabase/docs";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import {
  createTaskRelationship,
  deleteTaskRelationship,
  listTaskRelationships,
  listTaskSummaries,
  type TaskRelationshipTargetType,
  type TaskRelationshipType,
} from "@/lib/supabase/collaboration";

const RELATION_LABELS: Record<TaskRelationshipType, string> = {
  relates_to: "Relates to",
  duplicates: "Duplicates",
  duplicated_by: "Duplicated by",
  parent_of: "Parent of",
  child_of: "Child of",
  linked_doc: "Linked Doc",
  linked_list: "Linked List",
  external_link: "External Link",
};

export default function RelationshipTask({ compact = false }: { compact?: boolean }) {
  const params = useParams();
  const taskId = String(params?.taskId ?? "");
  const queryClient = useQueryClient();
  const [targetType, setTargetType] = useState<TaskRelationshipTargetType>("task");
  const [relationType, setRelationType] = useState<TaskRelationshipType>("relates_to");
  const [targetId, setTargetId] = useState("");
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
  const listId = locationQuery.data?.listId ?? "";

  const { data: relationships = [] } = useQuery({
    queryKey: ["taskRelationships", taskId],
    queryFn: () => listTaskRelationships(taskId),
    enabled: Boolean(taskId),
  });
  const { data: siblingTasks = [] } = useQuery({
    queryKey: ["taskSummaries", listId],
    queryFn: () => listTaskSummaries(listId),
    enabled: Boolean(listId),
  });
  const { data: docs = [] } = useQuery({
    queryKey: ["taskRelDocs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { data: hierarchy } = useWorkspaceHierarchy(workspaceId);

  const taskChoices = siblingTasks.filter((t) => t.id !== taskId);
  const docChoices = docs.filter((d) => !d.isTemplate);
  const listChoices = hierarchy?.lists ?? [];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !taskId) return;
    setBusy(true);
    setError("");
    try {
      if (targetType === "url") {
        const url = urlDraft.trim();
        if (!/^https?:\/\//i.test(url)) {
          throw new Error("URL must start with https:// or http://");
        }
        await createTaskRelationship({
          workspaceId,
          sourceTaskId: taskId,
          targetType: "url",
          targetUrl: url,
          targetTitle: titleDraft.trim() || url.replace(/^https?:\/\//i, "").slice(0, 60),
          relationType: "external_link",
        });
      } else if (targetType === "task") {
        const chosen = taskChoices.find((t) => t.id === (targetId || taskChoices[0]?.id));
        if (!chosen) throw new Error("Choose a task to relate.");
        await createTaskRelationship({
          workspaceId,
          sourceTaskId: taskId,
          targetType: "task",
          targetTaskId: chosen.id,
          targetTitle: chosen.taskName,
          relationType,
        });
      } else if (targetType === "doc") {
        const chosen = docChoices.find((d) => d.id === (targetId || docChoices[0]?.id));
        if (!chosen) throw new Error("Choose a Doc to link.");
        await createTaskRelationship({
          workspaceId,
          sourceTaskId: taskId,
          targetType: "doc",
          targetDocId: chosen.id,
          targetTitle: chosen.title,
          relationType: "linked_doc",
        });
      } else if (targetType === "list") {
        const chosen = listChoices.find((l) => l.id === (targetId || listChoices[0]?.id));
        if (!chosen) throw new Error("Choose a List to link.");
        await createTaskRelationship({
          workspaceId,
          sourceTaskId: taskId,
          targetType: "list",
          targetListId: chosen.id,
          targetTitle: chosen.name,
          relationType: "linked_list",
        });
      }

      setUrlDraft("");
      setTitleDraft("");
      setTargetId("");
      await queryClient.invalidateQueries({ queryKey: ["taskRelationships", taskId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add relationship.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-col bg-cu-page text-cu-text ${compact ? "" : "h-full min-h-0"}`}>
      {!compact && (
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-cu-border bg-cu-surface px-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-cu-text">
            <Network className="h-3.5 w-3.5 text-cu-accent" />
            <span>Relationships ({relationships.length})</span>
          </div>
        </div>
      )}

      <div className={`${compact ? "space-y-3" : "min-h-0 flex-1 overflow-y-auto p-3 space-y-3"}`}>
        <form onSubmit={handleAdd} className="space-y-2 rounded-lg border border-cu-border bg-cu-surface p-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <select
              data-testid="relationship-type-select"
              aria-label="Relationship target type"
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value as TaskRelationshipTargetType);
                setTargetId("");
              }}
              className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
            >
              <option value="task">Task</option>
              <option value="doc">Doc</option>
              <option value="list">List</option>
              <option value="url">External URL</option>
            </select>

            {targetType === "task" ? (
              <select
                aria-label="Relation kind"
                value={relationType}
                onChange={(e) => setRelationType(e.target.value as TaskRelationshipType)}
                className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                <option value="relates_to">Relates to</option>
                <option value="duplicates">Duplicates</option>
                <option value="duplicated_by">Duplicated by</option>
                <option value="parent_of">Parent of</option>
                <option value="child_of">Child of</option>
              </select>
            ) : (
              <span className="inline-flex h-7 items-center rounded-md border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-muted capitalize">
                {targetType === "url" ? "External URL" : `Linked ${targetType}`}
              </span>
            )}
          </div>

          {targetType === "url" ? (
            <div className="space-y-1.5">
              <input
                data-testid="relationship-url-input"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://..."
                className="h-7 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="Link title (optional)"
                className="h-7 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
            </div>
          ) : (
            <select
              data-testid="relationship-target-select"
              aria-label="Target item"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="h-7 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
            >
              {targetType === "task" &&
                (taskChoices.length === 0 ? (
                  <option value="">No other tasks in this list</option>
                ) : (
                  taskChoices.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.taskName}
                    </option>
                  ))
                ))}
              {targetType === "doc" &&
                (docChoices.length === 0 ? (
                  <option value="">No Docs in workspace</option>
                ) : (
                  docChoices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))
                ))}
              {targetType === "list" &&
                (listChoices.length === 0 ? (
                  <option value="">No Lists in workspace</option>
                ) : (
                  listChoices.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))
                ))}
            </select>
          )}

          <button
            type="submit"
            data-testid="relationship-add-btn"
            disabled={busy || !workspaceId}
            className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Relationship</span>
          </button>

          {error && (
            <p className="text-[11px] text-red-500" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="space-y-1.5">
          {relationships.length === 0 ? (
            <p className="text-xs text-cu-text-muted">No relationships linked to this task yet.</p>
          ) : (
            relationships.map((rel) => {
              const otherTaskId =
                rel.targetType === "task"
                  ? rel.sourceTaskId === taskId
                    ? rel.targetTaskId
                    : rel.sourceTaskId
                  : null;
              return (
                <div
                  key={rel.id}
                  data-testid="relationship-item"
                  className="flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface px-2.5 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {rel.targetType === "task" && <CheckSquare className="h-3.5 w-3.5 shrink-0 text-cu-accent" />}
                    {rel.targetType === "doc" && <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-500" />}
                    {rel.targetType === "list" && <ListIcon className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                    {rel.targetType === "url" && <Globe className="h-3.5 w-3.5 shrink-0 text-sky-500" />}
                    <div className="min-w-0">
                      <span className="block text-[10px] font-medium uppercase tracking-wide text-cu-text-muted">
                        {RELATION_LABELS[rel.relationType]}
                      </span>
                      {rel.targetType === "url" && rel.targetUrl ? (
                        <a
                          href={rel.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 truncate font-medium text-cu-text hover:text-cu-accent-text hover:underline"
                        >
                          <span className="truncate">{rel.targetTitle || rel.targetUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : otherTaskId ? (
                        <Link
                          href={`/t/${otherTaskId}`}
                          className="block truncate font-medium text-cu-text hover:text-cu-accent-text"
                        >
                          {rel.targetTitle || `Task ${otherTaskId.slice(0, 8)}`}
                        </Link>
                      ) : rel.targetType === "doc" && rel.targetDocId && workspaceId ? (
                        <Link
                          href={`/${workspaceId}/docs/${rel.targetDocId}`}
                          className="block truncate font-medium text-cu-text hover:text-cu-accent-text"
                        >
                          {rel.targetTitle || "Linked Doc"}
                        </Link>
                      ) : rel.targetType === "list" && rel.targetListId && workspaceId ? (
                        <Link
                          href={`/${workspaceId}/l/${rel.targetListId}`}
                          className="block truncate font-medium text-cu-text hover:text-cu-accent-text"
                        >
                          {rel.targetTitle || "Linked List"}
                        </Link>
                      ) : (
                        <span className="block truncate font-medium text-cu-text">{rel.targetTitle}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label="Remove relationship"
                    onClick={() =>
                      void deleteTaskRelationship(rel.id).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["taskRelationships", taskId] })
                      )
                    }
                    className="shrink-0 rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
