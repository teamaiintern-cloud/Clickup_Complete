"use client";

import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, RotateCcw, Save, Wifi, WifiOff } from "lucide-react";
import { applyLocalText, base64ToBytes, bytesToBase64, diffText, MEETING_TEMPLATE } from "@/lib/docs/collab";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { appendYjsUpdate, listCollabVersions, listYjsUpdates, saveCollabSnapshot } from "@/lib/supabase/collabDocs";

type Peer = { userId: string; name: string; caret: number };
type VersionRow = { id: string; body: string; createdAt: string };

export default function DocCollab({
  pageId,
  workspaceId,
  canEdit,
  docKind,
}: {
  pageId: string;
  workspaceId: string;
  canEdit: boolean;
  docKind: string;
}) {
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [connected, setConnected] = useState(true);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [historyOpen, setHistoryOpen] = useState(true);
  const [error, setError] = useState("");
  const textRef = useRef("");
  const docRef = useRef<Y.Doc | null>(null);
  const pageRef = useRef(pageId);
  const nameRef = useRef("Teammate");
  const caretRef = useRef(0);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const pullRef = useRef<() => Promise<void>>(async () => undefined);
  const connectRef = useRef<() => Promise<void>>(async () => undefined);
  const timerRef = useRef(0);

  const people = useQuery({
    queryKey: ["docCollabPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const viewerName = people.data?.find((person) => person.id === userId)?.signUpFullName || "Teammate";
  nameRef.current = viewerName;
  pageRef.current = pageId;

  const setCollabText = (value: string) => {
    textRef.current = value;
    setText(value);
  };

  const refreshVersions = () => {
    if (!pageId) return;
    void listCollabVersions(pageId)
      .then(setVersions)
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not load history."));
  };

  useEffect(() => {
    if (!pageId) return;
    const supabase = createClient();
    const doc = new Y.Doc();
    docRef.current = doc;
    let active = true;
    let timer = 0;
    let compactTimer = 0;
    let dirtyForCompact = false;

    const flushCompactedSnapshot = () => {
      if (!dirtyForCompact || !pageRef.current) return;
      dirtyForCompact = false;
      const compacted = bytesToBase64(Y.encodeStateAsUpdate(doc));
      void appendYjsUpdate(pageRef.current, compacted).catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not persist Yjs snapshot.");
      });
    };

    const publish = (update: Uint8Array, origin: unknown) => {
      if (origin !== "local" || !pageRef.current) return;
      const encoded = bytesToBase64(update);
      // 1. Sub-100ms live Broadcast delta over Supabase Realtime
      const ch = channelRef.current;
      if (ch) {
        void ch.send({
          type: "broadcast",
          event: "yjs-update",
          payload: { updateB64: encoded, senderId: userId || "" },
        });
      }
      // 2. Compacted Postgres snapshot persistence (debounced 2s + flushed on unmount/blur)
      dirtyForCompact = true;
      if (compactTimer) window.clearTimeout(compactTimer);
      compactTimer = window.setTimeout(flushCompactedSnapshot, 2000);
    };

    const show = () => {
      const next = doc.getText("body").toString();
      if (next !== textRef.current) setCollabText(next);
    };

    doc.on("update", publish);

    const load = async () => {
      const rows = await listYjsUpdates(pageId);
      if (!active || docRef.current !== doc) return;
      for (const row of rows) Y.applyUpdate(doc, base64ToBytes(row.updateB64), "load");
      if (docKind === "meeting_notes" && doc.getText("body").toString() === "" && canEdit) {
        doc.transact(() => applyLocalText(doc.getText("body"), MEETING_TEMPLATE), "local");
      }
      show();
      refreshVersions();
    };

    const pull = async () => {
      const rows = await listYjsUpdates(pageId);
      if (!active || docRef.current !== doc) return;
      for (const row of rows) Y.applyUpdate(doc, base64ToBytes(row.updateB64), "remote");
      show();
    };
    pullRef.current = pull;

    const track = async () => {
      const channel = channelRef.current;
      if (!channel || !userId) return;
      await channel.track({ userId, name: nameRef.current, caret: caretRef.current });
    };

    const readPeers = () => {
      const channel = channelRef.current;
      if (!channel) return;
      const state = channel.presenceState() as Record<string, Peer[]>;
      const next = Object.values(state).flat().filter((peer) => peer.userId && peer.userId !== userId);
      setPeers(next);
    };

    const connect = async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session?.access_token) await supabase.realtime.setAuth(data.session.access_token);
      if (!active) return;
      const channel = supabase.channel(`doc-page-${pageId}`, {
        config: { presence: { key: userId || pageId }, broadcast: { self: false } },
      });
      if (channelRef.current) void supabase.removeChannel(channelRef.current);
      channelRef.current = channel;
      channel
        .on("broadcast", { event: "yjs-update" }, ({ payload }) => {
          const rec = payload as { updateB64?: string; senderId?: string } | null;
          if (!rec?.updateB64 || (userId && rec.senderId === userId)) return;
          Y.applyUpdate(doc, base64ToBytes(rec.updateB64), "remote");
          show();
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "doc_yjs_updates", filter: `page_id=eq.${pageId}` }, (payload) => {
          const encoded = String((payload.new as { update_b64?: string }).update_b64 ?? "");
          if (!encoded) return;
          Y.applyUpdate(doc, base64ToBytes(encoded), "remote");
          show();
        })
        .on("presence", { event: "sync" }, readPeers)
        .on("presence", { event: "join" }, readPeers)
        .on("presence", { event: "leave" }, readPeers)
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void track();
        });
    };
    connectRef.current = connect;

    void load()
      .then(() => {
        if (!active) return;
        void connect();
        timer = window.setInterval(() => {
          void pull().catch(() => undefined);
        }, 2000);
        timerRef.current = timer;
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not load the document.");
      });

    return () => {
      if (compactTimer) window.clearTimeout(compactTimer);
      flushCompactedSnapshot();
      active = false;
      window.clearInterval(timer);
      window.clearInterval(timerRef.current);
      doc.off("update", publish);
      const channel = channelRef.current;
      channelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
      doc.destroy();
      if (docRef.current === doc) docRef.current = null;
    };
  }, [pageId, canEdit, docKind, userId]);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !userId) return;
    void channel.track({ userId, name: viewerName, caret: caretRef.current });
  }, [viewerName, userId]);

  const selected = versions.find((version) => version.id === selectedId) ?? null;
  const diff = selected ? diffText(text, selected.body) : { added: [], removed: [] };

  return (
    <div className="space-y-3 rounded-xl border border-cu-border bg-cu-surface/60 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              connected
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
            }`}
          >
            {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {connected ? "Connected" : "Disconnected"}
          </span>

          {peers.map((peer) => (
            <span
              key={peer.userId}
              data-testid="doc-caret"
              data-name={peer.name}
              className="inline-flex items-center gap-1 rounded-full bg-cu-accent-soft px-2 py-0.5 text-[11px] font-medium text-cu-accent-text"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-cu-accent animate-pulse" />
              {peer.name} (caret {peer.caret})
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            data-testid="doc-collab-disconnect"
            onClick={() => {
              setConnected(false);
              window.clearInterval(timerRef.current);
              const channel = channelRef.current;
              channelRef.current = null;
              if (channel) void createClient().removeChannel(channel);
            }}
            className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
          >
            Disconnect
          </button>
          <button
            type="button"
            data-testid="doc-collab-reconnect"
            onClick={() => {
              setConnected(true);
              void pullRef.current();
              void connectRef.current();
              window.clearInterval(timerRef.current);
              timerRef.current = window.setInterval(() => {
                void pullRef.current().catch(() => undefined);
              }, 2000);
            }}
            className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
          >
            Reconnect
          </button>
          <button
            type="button"
            data-testid="doc-version-save"
            disabled={!canEdit}
            onClick={() => {
              void saveCollabSnapshot(pageId, textRef.current)
                .then(() => {
                  void queryClient.invalidateQueries({ queryKey: ["docVersions", pageId] });
                  refreshVersions();
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the snapshot."));
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
          >
            <Save className="h-3 w-3" />
            Save snapshot
          </button>
        </div>
      </div>

      <textarea
        data-testid="doc-collab"
        aria-label="Collaborative page text"
        value={text}
        disabled={!canEdit}
        placeholder="Collaborative notes synced in real time across editors..."
        onChange={(event) => {
          const next = event.target.value;
          setCollabText(next);
          const doc = docRef.current;
          if (!doc || !canEdit) return;
          doc.transact(() => applyLocalText(doc.getText("body"), next), "local");
        }}
        onBlur={() => {
          const doc = docRef.current;
          if (!doc || !canEdit || !pageRef.current) return;
          void appendYjsUpdate(pageRef.current, bytesToBase64(Y.encodeStateAsUpdate(doc))).catch(() => undefined);
        }}
        onSelect={(event) => {
          caretRef.current = event.currentTarget.selectionStart ?? 0;
          const channel = channelRef.current;
          if (channel && userId) void channel.track({ userId, name: nameRef.current, caret: caretRef.current });
        }}
        className="min-h-[112px] w-full rounded-lg border border-cu-border bg-cu-page p-3 text-sm leading-relaxed text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none disabled:opacity-60"
      />

      {docKind === "meeting_notes" ? (
        <div data-testid="meeting-template" className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs">
          <div className="rounded-md bg-cu-surface p-2">
            <h3 data-testid="meeting-attendees" className="font-semibold text-cu-text">Attendees</h3>
            <p className="mt-0.5 text-[11px] text-cu-text-muted">Tag meeting participants above</p>
          </div>
          <div className="rounded-md bg-cu-surface p-2">
            <h3 data-testid="meeting-agenda" className="font-semibold text-cu-text">Agenda</h3>
            <p className="mt-0.5 text-[11px] text-cu-text-muted">Outline discussion topics</p>
          </div>
          <div className="rounded-md bg-cu-surface p-2">
            <h3 data-testid="meeting-action" className="font-semibold text-cu-text">Action items</h3>
            <p className="mt-0.5 text-[11px] text-cu-text-muted">Convert items into tasks below</p>
          </div>
        </div>
      ) : null}

      {/* Version History Drawer / Panel */}
      {versions.length > 0 && (
        <div className="rounded-lg border border-cu-border bg-cu-page p-2.5 space-y-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-semibold text-cu-text-secondary hover:text-cu-text"
          >
            <span className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-cu-accent" />
              Version History ({versions.length})
            </span>
            <span className="text-[11px] text-cu-text-muted">{historyOpen ? "Hide" : "Show"}</span>
          </button>

          {historyOpen && (
            <div className="space-y-1.5">
              <div className="max-h-36 space-y-1 overflow-y-auto custom-scrollbar">
                {versions.map((version) => (
                  <button
                    key={version.id}
                    type="button"
                    data-testid="doc-version"
                    data-body={version.body}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selectedId === version.id
                        ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                        : "border-cu-border bg-cu-surface text-cu-text hover:bg-cu-hover"
                    }`}
                    onClick={() => setSelectedId(version.id)}
                  >
                    <span className="truncate font-medium">{version.body.slice(0, 80) || "(Empty snapshot)"}</span>
                    <span className="shrink-0 text-[10px] text-cu-text-muted">{version.createdAt.slice(11, 19)}</span>
                  </button>
                ))}
              </div>

              {selected ? (
                <div className="rounded-md border border-cu-border bg-cu-surface p-2.5 space-y-2 text-xs">
                  <p data-testid="doc-version-diff" className="font-mono text-[11px] text-cu-text-secondary">
                    <span className="text-emerald-600 dark:text-emerald-400">added: {diff.added.join(", ") || "—"}</span>
                    {" · "}
                    <span className="text-rose-600 dark:text-rose-400">removed: {diff.removed.join(", ") || "—"}</span>
                  </p>
                  <button
                    type="button"
                    data-testid="doc-version-restore"
                    disabled={!canEdit}
                    onClick={() => {
                      const doc = docRef.current;
                      if (!doc) return;
                      doc.transact(() => applyLocalText(doc.getText("body"), selected.body), "local");
                      setCollabText(selected.body);
                      void saveCollabSnapshot(pageId, selected.body)
                        .then(refreshVersions)
                        .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not restore the snapshot."));
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore this version
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
    </div>
  );
}
