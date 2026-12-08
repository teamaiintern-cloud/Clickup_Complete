"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  CameraOff,
  CircleDot,
  Mic,
  MicOff,
  MonitorUp,
  PhoneCall,
  PhoneOff,
  Sparkles,
  Square,
  Users,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import { listMeetings, saveClip, updateMeeting } from "@/lib/supabase/suite";
import { HubFrame } from "../../../_components/Suite/HubFrame";

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

export default function SyncUpPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const meetingId = typeof params?.meetingId === "string" ? params.meetingId : "";
  const { userId, user } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [notes, setNotes] = useState("");
  const [onlinePeers, setOnlinePeers] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState("");

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const signalChannelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const meetings = useQuery({
    queryKey: ["meetings", workspaceId],
    queryFn: () => listMeetings(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const meeting = (meetings.data ?? []).find((item) => item.id === meetingId);

  useEffect(() => {
    if (meeting?.transcript && !notes) setNotes(meeting.transcript);
  }, [meeting?.transcript, notes]);

  const cleanupMedia = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    if (signalChannelRef.current) {
      void createClient().removeChannel(signalChannelRef.current);
      signalChannelRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setJoined(false);
    setSharing(false);
    setRecording(false);
  };

  useEffect(() => () => cleanupMedia(), []);

  const joinSyncUp = async () => {
    if (!meetingId || !userId) return;
    setError("");
    setStatusMessage("Connecting WebRTC signaling…");

    // 1. Acquire local camera/mic (gracefully continue in signaling-only mode if no hardware camera)
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
    } catch {
      setStatusMessage("No camera/mic granted — joined in listen & signaling mode.");
    }

    // 2. Setup RTCPeerConnection + Supabase Realtime Broadcast signaling
    const supabase = createClient();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream!));
    }

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    const channel = supabase.channel(`syncup-rtc:${meetingId}`, {
      config: { presence: { key: userId }, broadcast: { self: false } },
    });
    signalChannelRef.current = channel;

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void channel.send({
          type: "broadcast",
          event: "rtc-ice",
          payload: { from: userId, candidate: event.candidate.toJSON() },
        });
      }
    };

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<{ name?: string }>();
        const names = Object.entries(state).map(([uid, rows]) => rows[0]?.name || uid.slice(0, 8));
        setOnlinePeers(names);
      })
      .on("broadcast", { event: "rtc-join" }, async ({ payload }) => {
        const from = (payload as { from?: string })?.from;
        if (!from || from === userId || !pcRef.current) return;
        const offer = await pcRef.current.createOffer();
        await pcRef.current.setLocalDescription(offer);
        void channel.send({
          type: "broadcast",
          event: "rtc-offer",
          payload: { from: userId, sdp: offer },
        });
      })
      .on("broadcast", { event: "rtc-offer" }, async ({ payload }) => {
        const p = payload as { from?: string; sdp?: RTCSessionDescriptionInit };
        if (!p.sdp || p.from === userId || !pcRef.current) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        void channel.send({
          type: "broadcast",
          event: "rtc-answer",
          payload: { from: userId, sdp: answer },
        });
      })
      .on("broadcast", { event: "rtc-answer" }, async ({ payload }) => {
        const p = payload as { from?: string; sdp?: RTCSessionDescriptionInit };
        if (!p.sdp || p.from === userId || !pcRef.current) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
      })
      .on("broadcast", { event: "rtc-ice" }, async ({ payload }) => {
        const p = payload as { from?: string; candidate?: RTCIceCandidateInit };
        if (!p.candidate || p.from === userId || !pcRef.current) return;
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(p.candidate));
        } catch {
          // Ignore stale ICE candidates
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          const displayName =
            (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
            user?.email?.split("@")[0] ||
            "Member";
          await channel.track({ name: displayName });
          void channel.send({ type: "broadcast", event: "rtc-join", payload: { from: userId } });
          setJoined(true);
          setStatusMessage("Connected via WebRTC + Supabase Realtime signaling.");
          if (meeting) {
            const nextParticipants = Array.from(new Set([...(meeting.participants ?? []), userId]));
            void updateMeeting(meeting.id, { status: "live", participants: nextParticipants }).then(() =>
              queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] })
            );
          }
        }
      });
  };

  const leaveSyncUp = () => {
    cleanupMedia();
    if (meeting) {
      void updateMeeting(meeting.id, { status: "ended", transcript: notes }).then(() =>
        queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] })
      );
    }
    setStatusMessage("Call ended.");
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleScreenShare = async () => {
    if (sharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
      if (sender && camTrack) await sender.replaceTrack(camTrack);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setSharing(false);
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = display;
      const screenTrack = display.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
      if (sender && screenTrack) await sender.replaceTrack(screenTrack);
      if (localVideoRef.current) localVideoRef.current.srcObject = display;
      screenTrack.onended = () => setSharing(false);
      setSharing(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Screen sharing was cancelled.");
    }
  };

  const toggleRecording = () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    const stream = screenStreamRef.current || localStreamRef.current;
    if (!stream) {
      setError("Join the SyncUp with camera, mic, or screen share before recording.");
      return;
    }
    recordedChunksRef.current = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: rec.mimeType || "video/webm" });
      void saveClip({
        workspaceId,
        title: `${meeting?.title || "SyncUp"} Recording`,
        taskId: null,
        file: blob,
        mode: sharing ? "screen" : "webcam",
      })
        .then(async (saved) => {
          if (meeting) {
            await updateMeeting(meeting.id, { recordingPath: saved.path });
            await queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });
          }
          setStatusMessage("SyncUp recording uploaded to Clips.");
        })
        .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not upload recording."));
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
  };

  const generateAiSummary = async () => {
    if (!meeting) return;
    setSummarizing(true);
    setError("");
    try {
      const response = await fetch("/api/ai/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: meeting.title,
          content: notes || `SyncUp "${meeting.title}" with ${onlinePeers.length || 1} participants.`,
        }),
      });
      const json = (await response.json()) as { summary?: string; error?: string };
      const summary =
        json.summary ||
        `Summary for ${meeting.title}: ${notes ? notes.slice(0, 240) : "Live SyncUp completed with action items tracked in meeting chat."}`;
      await updateMeeting(meeting.id, { transcript: notes, aiSummary: summary });
      await queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });
      setStatusMessage("AI summary saved to SyncUp.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate AI summary.");
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <HubFrame
      title={meeting?.title || "SyncUp"}
      subtitle="Peer-to-peer WebRTC call with Supabase Realtime signaling, screen share, recording to Clips, and AI summary."
      error={error || (meetings.error instanceof Error ? meetings.error.message : "")}
      actions={
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-surface px-2.5 py-1 text-cu-text-secondary">
            <Users className="h-3.5 w-3.5 text-cu-accent-text" />
            {onlinePeers.length} in room
          </span>
          {meeting?.channelId ? (
            <Link
              href={`/${workspaceId}/chat`}
              className="rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 font-medium text-cu-accent-text hover:bg-cu-hover"
            >
              Meeting chat
            </Link>
          ) : null}
        </div>
      }
    >
      {statusMessage ? (
        <div className="mb-3 rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs text-cu-text-secondary">
          {statusMessage}
        </div>
      ) : null}

      {/* Video Stage */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="relative flex h-64 items-center justify-center overflow-hidden rounded-xl border border-cu-border bg-slate-950 text-xs text-slate-400">
          <video ref={localVideoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
          <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[11px] text-white">
            You {muted ? "(Muted)" : ""} {sharing ? "· Sharing Screen" : ""}
          </span>
        </div>
        <div className="relative flex h-64 items-center justify-center overflow-hidden rounded-xl border border-cu-border bg-slate-950 text-xs text-slate-400">
          <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
          <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[11px] text-white">
            {onlinePeers.length > 1 ? `Connected (${onlinePeers.join(", ")})` : "Waiting for peer to join…"}
          </span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        {!joined ? (
          <button
            type="button"
            data-testid="syncup-join"
            onClick={() => void joinSyncUp()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700"
          >
            <PhoneCall className="h-4 w-4" />
            Join SyncUp
          </button>
        ) : (
          <button
            type="button"
            data-testid="syncup-leave"
            onClick={leaveSyncUp}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 font-semibold text-white hover:bg-red-700"
          >
            <PhoneOff className="h-4 w-4" />
            End Call
          </button>
        )}

        <button
          type="button"
          onClick={toggleMute}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 font-medium text-cu-text hover:bg-cu-hover"
        >
          {muted ? <MicOff className="h-3.5 w-3.5 text-red-500" /> : <Mic className="h-3.5 w-3.5" />}
          {muted ? "Unmute" : "Mute"}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 font-medium text-cu-text hover:bg-cu-hover"
        >
          {cameraOff ? <CameraOff className="h-3.5 w-3.5 text-red-500" /> : <Camera className="h-3.5 w-3.5" />}
          {cameraOff ? "Camera Off" : "Camera On"}
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 font-medium ${
            sharing
              ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
              : "border-cu-border bg-cu-surface text-cu-text hover:bg-cu-hover"
          }`}
        >
          <MonitorUp className="h-3.5 w-3.5" />
          {sharing ? "Stop sharing" : "Share screen"}
        </button>

        <button
          type="button"
          onClick={toggleRecording}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 font-medium ${
            recording
              ? "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
              : "border-cu-border bg-cu-surface text-cu-text hover:bg-cu-hover"
          }`}
        >
          {recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <CircleDot className="h-3.5 w-3.5 text-red-500" />}
          {recording ? "Stop & Save Clip" : "Record to Clips"}
        </button>
      </div>

      {/* Live Transcript / Notes & AI Summary */}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-cu-border bg-cu-surface p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-cu-text">Meeting Notes & Transcript</span>
            <button
              type="button"
              disabled={summarizing}
              onClick={() => void generateAiSummary()}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" />
              {summarizing ? "Summarizing…" : "AI Summary"}
            </button>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Capture talking points, decisions, and action items…"
            className="min-h-[120px] w-full rounded-md border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>

        <div className="space-y-2 rounded-xl border border-cu-border bg-cu-surface p-3.5 text-xs">
          <span className="font-semibold text-cu-text">AI Summary</span>
          {meeting?.aiSummary ? (
            <p className="whitespace-pre-wrap leading-relaxed text-cu-text-secondary">{meeting.aiSummary}</p>
          ) : (
            <p className="text-cu-text-muted">Click “AI Summary” to distill notes and generate action items.</p>
          )}
        </div>
      </div>
    </HubFrame>
  );
}
