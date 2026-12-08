"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  MapPin,
  MessageSquare,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { findTaskLocation, listWorkspaceProfiles } from "@/lib/supabase/data";
import { attachmentKind, SIGNED_URL_TTL_SECONDS } from "@/lib/collaboration/files";
import {
  addAnnotation,
  createAttachmentSignedUrl,
  deleteAnnotation,
  deleteTaskAttachment,
  listAnnotations,
  listAttachmentVersions,
  listAttachments,
  updateAnnotation,
  uploadTaskAttachment,
  type AnnotationRecord,
  type AttachmentRecord,
} from "@/lib/supabase/collaboration";

const SIGNED_REFRESH_MS = Math.max(60_000, (SIGNED_URL_TTL_SECONDS - 60) * 1000);

async function downloadAll(files: AttachmentRecord[]) {
  for (const file of files) {
    const url = await createAttachmentSignedUrl(file.storagePath);
    const response = await fetch(url);
    if (!response.ok) throw new Error("Could not download a file.");
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = file.fileName;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  }
}

function Preview({ file }: { file: AttachmentRecord }) {
  const kind = attachmentKind(file.mimeType);
  const { data: url, refetch } = useQuery({
    queryKey: ["signedFile", file.storagePath],
    queryFn: () => createAttachmentSignedUrl(file.storagePath),
    staleTime: SIGNED_REFRESH_MS,
    refetchInterval: SIGNED_REFRESH_MS,
  });
  const { data: text } = useQuery({
    queryKey: ["fileText", file.storagePath],
    queryFn: async () => {
      if (!url || kind !== "code") return "";
      const response = await fetch(url);
      if (!response.ok) {
        await refetch();
        return "";
      }
      return (await response.text()).slice(0, 8000);
    },
    enabled: Boolean(url) && kind === "code",
  });
  if (!url) return null;
  if (kind === "image") {
    return (
      <img
        src={url}
        alt={file.fileName}
        onError={() => void refetch()}
        className="max-h-60 w-full rounded-md bg-cu-surface object-contain"
      />
    );
  }
  if (kind === "pdf") {
    return (
      <iframe
        title={file.fileName}
        src={url}
        className="h-60 w-full rounded-md border border-cu-border"
      />
    );
  }
  if (kind === "video") {
    return (
      <video
        src={url}
        controls
        onError={() => void refetch()}
        className="max-h-60 w-full rounded-md"
      />
    );
  }
  if (kind === "code") {
    return (
      <pre className="max-h-48 overflow-auto rounded-md bg-[#141414] p-2.5 text-xs text-slate-100">
        {text}
      </pre>
    );
  }
  return null;
}

export default function AttachmentsSection() {
  const params = useParams();
  const taskId = String(params.taskId ?? "");
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [note, setNote] = useState("");
  const [page, setPage] = useState(1);
  const [assigneeId, setAssigneeId] = useState("");
  const [pinTarget, setPinTarget] = useState<string | null>(null);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [openVersions, setOpenVersions] = useState<string | null>(null);

  const locationQuery = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const workspaceId = locationQuery.data?.workspaceId ?? "";

  const { data: members = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const memberNameMap = useMemo(
    () => new Map(members.map((m) => [m.id, m.signUpFullName || m.signUpEmail])),
    [members]
  );

  const { data: files = [] } = useQuery({
    queryKey: ["taskAttachments", taskId],
    queryFn: () => listAttachments(taskId),
    enabled: Boolean(taskId),
  });
  const ids = files.map((file) => file.id);
  const { data: notes = [] } = useQuery({
    queryKey: ["taskAnnotations", taskId, ids.join(",")],
    queryFn: () => listAnnotations(ids),
    enabled: ids.length > 0,
  });
  const { data: versions = [] } = useQuery({
    queryKey: ["attachmentVersions", openVersions],
    queryFn: () => listAttachmentVersions(openVersions || ""),
    enabled: Boolean(openVersions),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["taskAttachments", taskId] });
    await queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
    await queryClient.invalidateQueries({ queryKey: ["taskActivity", taskId] });
  };

  const upload = async (list: FileList | File[] | null) => {
    const file = list?.[0];
    if (!file || !locationQuery.data) return;
    setError("");
    try {
      await uploadTaskAttachment({
        workspaceId: locationQuery.data.workspaceId,
        taskId,
        file,
      });
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Upload failed.");
    }
  };

  const handlePinNote = async (fileId: string, xPct: number, yPct: number, parentAnnotationId?: string | null) => {
    const text = parentAnnotationId ? replyDraft.trim() : note.trim();
    if (!text) return;
    setError("");
    try {
      await addAnnotation({
        attachmentId: fileId,
        pageNumber: page,
        xPct: Math.min(100, Math.max(0, xPct)),
        yPct: Math.min(100, Math.max(0, yPct)),
        body: text,
        assigneeId: parentAnnotationId ? null : assigneeId || null,
        parentAnnotationId: parentAnnotationId ?? null,
      });
      if (parentAnnotationId) {
        setReplyDraft("");
      } else {
        setNote("");
      }
      await queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not pin the note.");
    }
  };

  const handleToggleResolvePin = async (pin: AnnotationRecord) => {
    setError("");
    try {
      await updateAnnotation(pin.id, {
        status: pin.status === "resolved" ? "open" : "resolved",
      });
      await queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update pin status.");
    }
  };

  const handleAssignPin = async (pin: AnnotationRecord, nextAssigneeId: string) => {
    setError("");
    try {
      await updateAnnotation(pin.id, {
        assigneeId: nextAssigneeId || null,
      });
      await queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not assign proofing pin.");
    }
  };

  return (
    <section aria-labelledby="attachments-heading" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="attachments-heading" className="text-sm font-semibold text-cu-text">
          Attachments & Proofing
        </h2>
        <button
          type="button"
          data-testid="download-all"
          className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
          onClick={() =>
            void downloadAll(files).catch((caught: unknown) =>
              setError(caught instanceof Error ? caught.message : "Download failed.")
            )
          }
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download all</span>
        </button>
      </div>

      <label
        data-testid="attachment-dropzone"
        className={`flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 text-center text-xs transition-colors ${
          dragging
            ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
            : "border-cu-border-strong bg-cu-surface/50 text-cu-text-secondary hover:bg-cu-hover"
        }`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void upload(event.dataTransfer.files);
        }}
      >
        <Upload className="h-4 w-4 shrink-0" />
        <span>Drop files here or browse. Images, PDF, video, and code up to 25 MB.</span>
        <input
          data-testid="attachment-input"
          className="sr-only"
          type="file"
          onChange={(event) => void upload(event.target.files)}
        />
      </label>

      {error ? (
        <p data-testid="attachment-error" className="text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}

      <ul className="space-y-3">
        {files.map((file) => {
          const rootPins = notes.filter(
            (item) => item.attachmentId === file.id && !item.parentAnnotationId
          );
          const repliesFor = (pinId: string) =>
            notes.filter((item) => item.parentAnnotationId === pinId);
          const isProofing = pinTarget === file.id;

          return (
            <li
              key={file.id}
              data-testid="attachment-item"
              className="rounded-lg border border-cu-border bg-cu-surface/40 p-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-cu-text break-all">{file.fileName}</span>
                <span className="text-[11px] text-cu-text-muted">
                  v{file.version} · {Math.ceil(file.sizeBytes / 1024)} KB
                </span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-cu-accent-text hover:underline"
                  onClick={() =>
                    void createAttachmentSignedUrl(file.storagePath).then((url) =>
                      window.open(url, "_blank", "noopener")
                    )
                  }
                >
                  <ExternalLink className="h-3 w-3" />
                  Open
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-cu-text-secondary hover:text-cu-text"
                  onClick={() => setOpenVersions(openVersions === file.id ? null : file.id)}
                >
                  <History className="h-3 w-3" />
                  Versions
                </button>
                <button
                  type="button"
                  data-testid={`proof-toggle-${file.fileName}`}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors ${
                    isProofing
                      ? "bg-cu-accent text-white"
                      : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                  }`}
                  onClick={() => setPinTarget(isProofing ? null : file.id)}
                >
                  <MapPin className="h-3 w-3" />
                  {isProofing ? "Click preview to pin" : "Proof"}
                </button>
                <button
                  type="button"
                  data-testid="attachment-delete"
                  className="ml-auto inline-flex items-center gap-1 text-red-500 hover:underline"
                  onClick={() =>
                    void deleteTaskAttachment(file)
                      .then(refresh)
                      .catch((caught: unknown) =>
                        setError(
                          caught instanceof Error ? caught.message : "Could not delete the file."
                        )
                      )
                  }
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </div>

              <div
                className={`relative overflow-hidden rounded-md ${
                  isProofing ? "cursor-crosshair ring-2 ring-cu-accent" : ""
                }`}
                onClick={(event) => {
                  if (!isProofing) return;
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const x = ((event.clientX - bounds.left) / bounds.width) * 100;
                  const y = ((event.clientY - bounds.top) / bounds.height) * 100;
                  void handlePinNote(file.id, x, y);
                }}
              >
                <Preview file={file} />
                {rootPins.map((pin, idx) => (
                  <button
                    key={pin.id}
                    type="button"
                    data-testid="proof-pin-marker"
                    title={`#${idx + 1}: ${pin.body}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivePinId(activePinId === pin.id ? null : pin.id);
                    }}
                    className={`absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white shadow-cu-2 transition-transform hover:scale-110 ${
                      pin.status === "resolved" ? "bg-emerald-500" : "bg-rose-500"
                    }`}
                    style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              {openVersions === file.id ? (
                <ul className="rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5 text-[11px] text-cu-text-secondary space-y-0.5">
                  <li className="font-medium text-cu-text">Current v{file.version}</li>
                  {versions.map((version) => (
                    <li key={version.id}>
                      v{version.version} · {version.createdAt.slice(0, 16).replace("T", " ")}
                    </li>
                  ))}
                </ul>
              ) : null}

              {rootPins.length > 0 && (
                <div className="space-y-2 pt-1">
                  {rootPins.map((pin, idx) => {
                    const pinReplies = repliesFor(pin.id);
                    const isOpenThread = activePinId === pin.id;
                    return (
                      <div
                        key={pin.id}
                        data-testid="proof-pin-card"
                        className={`rounded-lg border p-2 text-xs ${
                          pin.status === "resolved"
                            ? "border-emerald-500/30 bg-emerald-500/5"
                            : "border-cu-border bg-cu-page"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                              pin.status === "resolved" ? "bg-emerald-500" : "bg-rose-500"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="font-medium text-cu-text">
                            Pin p{pin.pageNumber}: {pin.body}
                          </span>
                          <span
                            data-testid="proof-pin-status"
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              pin.status === "resolved"
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                                : "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                            }`}
                          >
                            {pin.status}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <select
                            data-testid="proof-assignee-select"
                            aria-label="Assign proofing pin"
                            value={pin.assigneeId ?? ""}
                            onChange={(e) => void handleAssignPin(pin, e.target.value)}
                            className="h-6 rounded border border-cu-border bg-cu-surface px-1.5 text-[11px] text-cu-text"
                          >
                            <option value="">Unassigned</option>
                            {members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.signUpFullName || m.signUpEmail}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            data-testid="proof-resolve-btn"
                            onClick={() => void handleToggleResolvePin(pin)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-surface px-2 text-[11px] font-medium text-cu-text hover:bg-cu-hover"
                          >
                            {pin.status === "resolved" ? (
                              <>
                                <RotateCcw className="h-3 w-3" />
                                Reopen
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                Resolve
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setActivePinId(isOpenThread ? null : pin.id)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-cu-border bg-cu-surface px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                          >
                            <MessageSquare className="h-3 w-3" />
                            Reply ({pinReplies.length})
                          </button>

                          <button
                            type="button"
                            aria-label="Delete pin"
                            onClick={() =>
                              void deleteAnnotation(pin.id).then(() =>
                                queryClient.invalidateQueries({
                                  queryKey: ["taskAnnotations", taskId],
                                })
                              )
                            }
                            className="ml-auto inline-flex h-6 items-center text-red-500 hover:underline"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>

                        {pinReplies.length > 0 && (
                          <div className="mt-2 space-y-1 border-l-2 border-cu-border pl-2.5">
                            {pinReplies.map((reply) => (
                              <p key={reply.id} className="text-[11px] text-cu-text-secondary">
                                <span className="font-medium text-cu-text">
                                  {memberNameMap.get(reply.authorId ?? "") || "Teammate"}:{" "}
                                </span>
                                {reply.body}
                              </p>
                            ))}
                          </div>
                        )}

                        {isOpenThread && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              value={replyDraft}
                              onChange={(e) => setReplyDraft(e.target.value)}
                              placeholder="Reply to this pin..."
                              className="h-7 min-w-0 flex-1 rounded border border-cu-border bg-cu-surface px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handlePinNote(file.id, pin.xPct, pin.yPct, pin.id)}
                              className="h-7 rounded bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
                            >
                              Send
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          aria-label="Proofing note"
          data-testid="proof-note"
          className="h-8 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          placeholder="Pinned proofing note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <select
          aria-label="Assignee for new pin"
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          className="h-8 max-w-[130px] rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
        >
          <option value="">Assign pin...</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.signUpFullName || m.signUpEmail}
            </option>
          ))}
        </select>
        <input
          aria-label="Proofing page"
          type="number"
          min={1}
          className="h-8 w-14 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
          value={page}
          onChange={(event) => setPage(Number(event.target.value) || 1)}
        />
        <button
          type="button"
          data-testid="proof-add"
          className="h-8 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          disabled={!note.trim() || files.length === 0}
          onClick={() => {
            const file = files.find((item) => item.id === pinTarget) ?? files[0];
            if (!file) return;
            void handlePinNote(file.id, 50, 50);
          }}
        >
          Pin note
        </button>
      </div>
    </section>
  );
}
