"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Copy, Mic, Monitor, Play, Send, Square, Trash2, Video } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  addClipComment,
  attachClipToTask,
  deleteClip,
  listClipComments,
  listClips,
  listWorkspaceTasks,
  saveClip,
  signedClip,
} from "@/lib/supabase/suite";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

function formatSecs(total: number) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ClipsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [mode, setMode] = useState<"screen" | "webcam" | "voice">("screen");
  const [taskId, setTaskId] = useState("");
  const [recording, setRecording] = useState(false);
  const [activeClipId, setActiveClipId] = useState<string>("");
  const [activeUrl, setActiveUrl] = useState<string>("");
  const [commentDraft, setCommentDraft] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const mediaRef = useRef<HTMLVideoElement | null>(null);

  const clips = useQuery({
    queryKey: ["clips", workspaceId],
    queryFn: () => listClips(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const activeClip = (clips.data ?? []).find((c) => c.id === activeClipId) ?? clips.data?.[0] ?? null;

  const comments = useQuery({
    queryKey: ["clipComments", activeClip?.id],
    queryFn: () => listClipComments(activeClip?.id || ""),
    enabled: Boolean(activeClip?.id),
  });

  useEffect(() => {
    if (!activeClip?.storagePath) {
      setActiveUrl("");
      return;
    }
    let alive = true;
    void signedClip(activeClip.storagePath)
      .then((url) => {
        if (alive) setActiveUrl(url);
      })
      .catch(() => {
        if (alive) setActiveUrl("");
      });
    return () => {
      alive = false;
    };
  }, [activeClip?.storagePath]);

  const start = async () => {
    setError("");
    try {
      const stream =
        mode === "screen"
          ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
          : mode === "webcam"
            ? await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
            : await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const media = new MediaRecorder(stream);
      chunks.current = [];
      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks.current, {
          type: media.mimeType || (mode === "voice" ? "audio/webm" : "video/webm"),
        });
        void saveClip({
          workspaceId,
          title: titleDraft.trim() || `${mode.charAt(0).toUpperCase() + mode.slice(1)} Clip`,
          taskId: taskId || null,
          file: blob,
          mode,
        })
          .then((created) => {
            setTitleDraft("");
            setActiveClipId(created.id);
            return queryClient.invalidateQueries({ queryKey: ["clips", workspaceId] });
          })
          .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not upload the clip."));
      };
      recorder.current = media;
      media.start();
      setRecording(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The browser did not allow recording.");
    }
  };

  return (
    <HubFrame
      title="Clips"
      subtitle="Record Screen, Webcam, or Voice Clips, play inline with timestamped comments, and attach to tasks."
      error={error || (clips.error instanceof Error ? clips.error.message : "")}
    >
      {/* Recording Bar */}
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3 text-xs">
        <input
          className={`${fieldClass} min-w-[180px] flex-1`}
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          placeholder="Custom clip title (e.g. Sprint Demo Walkthrough)"
          aria-label="Clip title"
        />
        <div className="inline-flex rounded-md border border-cu-border bg-cu-page p-0.5">
          {(
            [
              ["screen", Monitor, "Screen"],
              ["webcam", Camera, "Webcam"],
              ["voice", Mic, "Voice"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 font-medium ${
                mode === id ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:text-cu-text"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <select
          className={fieldClass}
          value={taskId}
          onChange={(event) => setTaskId(event.target.value)}
          aria-label="Attach to task"
        >
          <option value="">Attach to task…</option>
          {(tasks.data ?? []).map((task) => (
            <option key={task.id} value={task.id}>
              {task.name}
            </option>
          ))}
        </select>
        {recording ? (
          <PrimaryButton
            onClick={() => {
              recorder.current?.stop();
              setRecording(false);
            }}
          >
            <span className="inline-flex items-center gap-1">
              <Square className="h-3 w-3 fill-current" /> Stop & upload
            </span>
          </PrimaryButton>
        ) : (
          <PrimaryButton onClick={() => void start()}>
            <span className="inline-flex items-center gap-1">
              <Video className="h-3.5 w-3.5" /> Record
            </span>
          </PrimaryButton>
        )}
      </div>

      {(clips.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No clips"
          body="Record a screen, webcam, or voice clip into your private workspace bucket."
          label="Record clip"
          onClick={() => void start()}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          {/* Inline Player & Timestamped Comments */}
          {activeClip ? (
            <div className="space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-cu-text">{activeClip.title}</h2>
                  <p className="text-[11px] text-cu-text-muted capitalize">
                    {activeClip.mode} clip · {new Date(activeClip.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeUrl) {
                        void navigator.clipboard?.writeText(activeUrl);
                        setCopiedId(activeClip.id);
                        setTimeout(() => setCopiedId(""), 1500);
                      }
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-cu-text-secondary hover:bg-cu-hover"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedId === activeClip.id ? "Link copied" : "Share link"}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete clip"
                    onClick={() =>
                      void deleteClip(activeClip.id, activeClip.storagePath)
                        .then(() => {
                          setActiveClipId("");
                          return queryClient.invalidateQueries({ queryKey: ["clips", workspaceId] });
                        })
                        .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not delete clip."))
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-red-200 bg-red-50 px-2 text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
              </div>

              {activeUrl ? (
                activeClip.mode === "voice" ? (
                  <audio controls src={activeUrl} className="w-full" />
                ) : (
                  <video
                    ref={mediaRef}
                    controls
                    src={activeUrl}
                    className="max-h-72 w-full rounded-lg border border-cu-border bg-black"
                  />
                )
              ) : (
                <div className="flex h-48 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted">
                  Loading signed playback URL…
                </div>
              )}

              {/* Timestamped Comments */}
              <div className="space-y-2 border-t border-cu-border pt-3">
                <p className="font-semibold text-cu-text">
                  Timestamped Comments ({(comments.data ?? []).length})
                </p>
                <form
                  className="flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!commentDraft.trim()) return;
                    const ts = Math.floor(mediaRef.current?.currentTime ?? 0);
                    void addClipComment(workspaceId, activeClip.id, ts, commentDraft.trim())
                      .then(() => {
                        setCommentDraft("");
                        return queryClient.invalidateQueries({ queryKey: ["clipComments", activeClip.id] });
                      })
                      .catch((caught) =>
                        setError(caught instanceof Error ? caught.message : "Could not add comment.")
                      );
                  }}
                >
                  <input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="Comment at current timestamp…"
                    aria-label="Clip comment"
                    className={`${fieldClass} flex-1`}
                  />
                  <button
                    type="submit"
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 font-semibold text-white"
                  >
                    <Send className="h-3 w-3" /> Post
                  </button>
                </form>
                <ul className="space-y-1">
                  {(comments.data ?? []).map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center gap-2 rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (mediaRef.current) {
                            mediaRef.current.currentTime = c.timestampSeconds;
                            void mediaRef.current.play().catch(() => undefined);
                          }
                        }}
                        className="rounded bg-cu-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cu-accent-text"
                      >
                        {formatSecs(c.timestampSeconds)}
                      </button>
                      <span className="text-cu-text">{c.body}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {/* Clip Library List */}
          <ul className="space-y-2">
            {(clips.data ?? []).map((clip) => (
              <li
                key={clip.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs transition-colors ${
                  activeClip?.id === clip.id
                    ? "border-cu-accent bg-cu-accent-soft/25"
                    : "border-cu-border bg-cu-surface"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveClipId(clip.id)}
                  className="inline-flex items-center gap-2 text-left font-medium text-cu-text hover:text-cu-accent-text"
                >
                  <Play className="h-3.5 w-3.5 text-cu-accent-text" />
                  <span>{clip.title}</span>
                </button>
                <select
                  className={fieldClass}
                  defaultValue={clip.taskId ?? ""}
                  aria-label={`Task for ${clip.title}`}
                  onChange={(event) =>
                    void attachClipToTask(clip.id, event.target.value).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["clips", workspaceId] })
                    )
                  }
                >
                  <option value="">Attach task…</option>
                  {(tasks.data ?? []).map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </HubFrame>
  );
}
