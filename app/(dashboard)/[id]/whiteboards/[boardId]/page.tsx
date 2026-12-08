"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  CopyPlus,
  Download,
  FileDown,
  Globe,
  HelpCircle,
  History,
  MoreHorizontal,
  Play,
  Redo2,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import type {
  ConvertTaskPayload,
  RemoteWhiteboardCursor,
} from "../../../_components/Whiteboards/WhiteboardCanvas";
import { PermissionDeniedState } from "../../../_components/ShellStates/PermissionDeniedState";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type CanvasHistory,
  type WhiteboardItem,
  type WhiteboardViewport,
} from "@/lib/whiteboards/canvas";
import { listDocs } from "@/lib/supabase/docs";
import { listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  DEFAULT_WB_PREFS,
  addWhiteboardComment,
  currentWhiteboardAccess,
  deleteWhiteboard,
  duplicateWhiteboard,
  getWhiteboard,
  grantWhiteboardAccess,
  listWhiteboardComments,
  listWhiteboardItems,
  listWhiteboardPermissions,
  listWhiteboardVersions,
  replaceWhiteboardItems,
  resolveWhiteboardComment,
  revokeWhiteboardAccess,
  saveWhiteboardVersion,
  toggleWhiteboardPublicShare,
  updateWhiteboard,
  type WhiteboardPreferences,
  type WhiteboardRecord,
  type WhiteboardVersionRecord,
} from "@/lib/supabase/whiteboards";

const WhiteboardCanvas = dynamic(
  () => import("../../../_components/Whiteboards/WhiteboardCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-1 items-center justify-center text-xs text-cu-text-muted">
        Loading canvas…
      </div>
    ),
  }
);

async function listWorkspaceListsSimple(workspaceId: string): Promise<Array<{ id: string; name: string }>> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data: spaces } = await supabase.from("spaces").select("id").eq("workspace_id", workspaceId);
  const spaceIds = (spaces ?? []).map((s) => String(s.id));
  if (spaceIds.length === 0) return [];
  const { data: lists } = await supabase.from("lists").select("id, name").in("space_id", spaceIds).order("created_at", { ascending: true });
  return (lists ?? []).map((l) => ({ id: String(l.id), name: String(l.name ?? "List") }));
}

export default function WhiteboardEditorPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const boardId = typeof params?.boardId === "string" ? params.boardId : "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { user, userId } = useCurrentAuthUser();

  const [titleDraft, setTitleDraft] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [history, setHistory] = useState<CanvasHistory>(() => createHistory([]));
  const [hydratedBoardId, setHydratedBoardId] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [versionLabel, setVersionLabel] = useState("");
  const [grantUser, setGrantUser] = useState("");
  const [grantAccess, setGrantAccess] = useState<"view" | "comment" | "edit">("view");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [remoteCursors, setRemoteCursors] = useState<Record<string, RemoteWhiteboardCursor>>({});
  const [onlineUsers, setOnlineUsers] = useState<{ userId: string; name: string; color: string }[]>([]);

  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const lastCursorSentRef = useRef(0);
  const localSaveUntilRef = useRef(0);
  const canvasActionsRef = useRef<{
    exportPng: () => Promise<void>;
    exportPdf: () => Promise<void>;
    startPresent: () => void;
    fitToScreen: () => void;
    openShortcuts: () => void;
  } | null>(null);

  const selfColor = useMemo(() => {
    const palette = ["#5F55EE", "#EC4899", "#0EA5E9", "#10B981", "#F59E0B", "#EF4444"];
    const seed = (userId || "anon").split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return palette[seed % palette.length];
  }, [userId]);

  const selfName =
    (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    user?.email?.split("@")[0] ||
    "Collaborator";

  const boardQuery = useQuery({
    queryKey: ["whiteboard", boardId],
    queryFn: () => getWhiteboard(boardId),
    enabled: Boolean(boardId),
  });
  const accessQuery = useQuery({
    queryKey: ["whiteboardAccess", boardId],
    queryFn: () => currentWhiteboardAccess(boardId),
    enabled: Boolean(boardId),
  });
  const itemsQuery = useQuery({
    queryKey: ["whiteboardItems", boardId],
    queryFn: () => listWhiteboardItems(boardId),
    enabled: Boolean(boardId),
  });
  const versionsQuery = useQuery({
    queryKey: ["whiteboardVersions", boardId],
    queryFn: () => listWhiteboardVersions(boardId),
    enabled: Boolean(boardId && historyOpen),
  });
  const permissionsQuery = useQuery({
    queryKey: ["whiteboardPermissions", boardId],
    queryFn: () => listWhiteboardPermissions(boardId),
    enabled: Boolean(boardId && shareOpen),
  });
  const peopleQuery = useQuery({
    queryKey: ["whiteboardPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const embedTasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const embedDocs = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const listsQuery = useQuery({
    queryKey: ["whiteboardLists", workspaceId],
    queryFn: () => listWorkspaceListsSimple(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const commentsQuery = useQuery({
    queryKey: ["whiteboardComments", boardId],
    queryFn: () => listWhiteboardComments(boardId),
    enabled: Boolean(boardId),
  });

  const board = boardQuery.data ?? null;
  const canEdit = accessQuery.data === "edit";
  const prefs: WhiteboardPreferences = board?.preferences ?? DEFAULT_WB_PREFS;

  useEffect(() => {
    if (board) setTitleDraft(board.title);
  }, [board?.id, board?.title]);

  useEffect(() => {
    if (board && canEdit) {
      void updateWhiteboard(board.id, { lastViewedAt: new Date().toISOString() }).catch(() => undefined);
    }
  }, [board?.id, canEdit]);

  useEffect(() => {
    if (!boardId || itemsQuery.data === undefined) return;
    if (hydratedBoardId !== boardId) {
      setHistory(createHistory(itemsQuery.data));
      setHydratedBoardId(boardId);
    }
  }, [boardId, itemsQuery.data, hydratedBoardId]);

  // Multiplayer Realtime: postgres_changes + broadcast cursors + cursor chat + presence
  useEffect(() => {
    if (!boardId) return;
    const supabase = createClient();
    let reloadTimer: number | null = null;
    const channel = supabase.channel(`whiteboard-live:${boardId}`, {
      config: { presence: { key: userId || crypto.randomUUID() }, broadcast: { self: false } },
    });
    channelRef.current = channel;

    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "whiteboard_items", filter: `whiteboard_id=eq.${boardId}` },
        () => {
          if (Date.now() < localSaveUntilRef.current) return;
          if (reloadTimer) window.clearTimeout(reloadTimer);
          reloadTimer = window.setTimeout(() => {
            void listWhiteboardItems(boardId)
              .then((fresh) => {
                setHistory((prev) => ({ ...prev, present: fresh }));
                queryClient.setQueryData(["whiteboardItems", boardId], fresh);
              })
              .catch(() => undefined);
          }, 120);
        }
      )
      .on("broadcast", { event: "cursor" }, ({ payload }) => {
        if (!payload || typeof payload !== "object") return;
        const p = payload as Partial<RemoteWhiteboardCursor>;
        if (!p.userId || p.userId === userId) return;
        setRemoteCursors((prev) => ({
          ...prev,
          [p.userId!]: {
            userId: p.userId!,
            name: p.name || "Collaborator",
            color: p.color || "#5F55EE",
            x: Number(p.x ?? prev[p.userId!]?.x ?? 0),
            y: Number(p.y ?? prev[p.userId!]?.y ?? 0),
            chatText: p.chatText !== undefined ? p.chatText : prev[p.userId!]?.chatText,
            updatedAt: Date.now(),
          },
        }));
      })
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<{ userId?: string; name?: string; color?: string }>();
        const users: { userId: string; name: string; color: string }[] = [];
        const seen = new Set<string>();
        for (const entries of Object.values(state)) {
          for (const entry of entries) {
            const uid = entry.userId || "";
            if (!uid || seen.has(uid)) continue;
            seen.add(uid);
            users.push({ userId: uid, name: entry.name || "Member", color: entry.color || "#5F55EE" });
          }
        }
        setOnlineUsers(users);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && userId) {
          void channel.track({ userId, name: selfName, color: selfColor });
        }
      });

    const pruneInterval = window.setInterval(() => {
      const cutoff = Date.now() - 8000;
      setRemoteCursors((prev) => {
        const entries = Object.entries(prev).filter(([, c]) => c.updatedAt > cutoff);
        return entries.length === Object.keys(prev).length ? prev : Object.fromEntries(entries);
      });
    }, 3000);

    return () => {
      if (reloadTimer) window.clearTimeout(reloadTimer);
      window.clearInterval(pruneInterval);
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [boardId, userId, selfName, selfColor, queryClient]);

  const handleCursorMove = useCallback(
    (point: { x: number; y: number }) => {
      if (!userId || !channelRef.current) return;
      const now = Date.now();
      if (now - lastCursorSentRef.current < 60) return;
      lastCursorSentRef.current = now;
      void channelRef.current.send({
        type: "broadcast",
        event: "cursor",
        payload: { userId, name: selfName, color: selfColor, x: Math.round(point.x), y: Math.round(point.y) },
      });
    },
    [userId, selfName, selfColor]
  );

  const handleCursorChat = useCallback(
    (chatText: string) => {
      if (!userId || !channelRef.current) return;
      void channelRef.current.send({
        type: "broadcast",
        event: "cursor",
        payload: { userId, name: selfName, color: selfColor, chatText },
      });
    },
    [userId, selfName, selfColor]
  );

  const profileMap = useMemo(
    () => new Map((peopleQuery.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || p.id])),
    [peopleQuery.data]
  );

  const syncToDb = async (nextItems: WhiteboardItem[]) => {
    setSaving(true);
    localSaveUntilRef.current = Date.now() + 900;
    try {
      await replaceWhiteboardItems(boardId, nextItems);
      await queryClient.invalidateQueries({ queryKey: ["whiteboardItems", boardId] });
      setNotice("Saved");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save whiteboard items.");
    } finally {
      setSaving(false);
    }
  };

  const handleCommit = (nextItems: WhiteboardItem[]) => {
    setHistory((prev) => pushHistory(prev, nextItems));
    void syncToDb(nextItems);
  };

  const handleUndo = () => {
    setHistory((prev) => {
      const next = undoHistory(prev);
      if (next !== prev) void syncToDb(next.present);
      return next;
    });
  };

  const handleRedo = () => {
    setHistory((prev) => {
      const next = redoHistory(prev);
      if (next !== prev) void syncToDb(next.present);
      return next;
    });
  };

  const handleConvertNodeToTask = async (_item: WhiteboardItem, payload: ConvertTaskPayload) => {
    const supabase = createClient();
    const listId = payload.listId || listsQuery.data?.[0]?.id;
    if (!listId || !userId) throw new Error("Choose a valid target List.");
    const { data, error: taskErr } = await supabase
      .from("tasks")
      .insert({
        list_id: listId,
        creator_id: userId,
        task_name: payload.title,
        details: payload.details,
        status: payload.status || "todo",
        priority: payload.priority || "normal",
      })
      .select("id, task_name, status")
      .single();
    if (taskErr || !data) throw new Error(taskErr?.message || "Could not create task.");
    if (payload.assigneeId) {
      await supabase
        .from("task_assignees")
        .upsert({ task_id: data.id, user_id: payload.assigneeId }, { onConflict: "task_id,user_id", ignoreDuplicates: true });
    }
    await queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] });
    toast.success(`Converted to task "${data.task_name}"`);
    return { id: String(data.id), name: String(data.task_name), status: String(data.status) };
  };

  const handleSaveVersion = async () => {
    setError("");
    try {
      const created = await saveWhiteboardVersion(
        boardId,
        versionLabel || `Snapshot ${(versionsQuery.data?.length ?? 0) + 1}`,
        titleDraft || board?.title || "Whiteboard",
        history.present
      );
      setVersionLabel("");
      queryClient.setQueryData<WhiteboardVersionRecord[]>(
        ["whiteboardVersions", boardId],
        (prev = []) => [created, ...prev.filter((v) => v.id !== created.id)]
      );
      setNotice("Snapshot saved");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save snapshot.");
    }
  };

  const handleRestoreVersion = async (version: WhiteboardVersionRecord) => {
    setError("");
    const restoredItems = (version.snapshot.items ?? []).map((item) => ({ ...item, whiteboardId: boardId }));
    setHistory((prev) => pushHistory(prev, restoredItems));
    await syncToDb(restoredItems);
    if (version.snapshot.title && canEdit) {
      await updateWhiteboard(boardId, { title: version.snapshot.title });
      setTitleDraft(version.snapshot.title);
      await queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] });
    }
    setNotice("Snapshot restored");
  };

  if (boardQuery.isLoading || accessQuery.isLoading) {
    return (
      <div className="flex flex-1 flex-col bg-cu-page p-6">
        <div className="h-8 w-56 animate-pulse rounded bg-cu-surface" />
        <div className="mt-4 h-[480px] animate-pulse rounded-xl bg-cu-surface" />
      </div>
    );
  }

  if (!board || accessQuery.data === null) {
    return (
      <PermissionDeniedState
        title="Whiteboard unavailable"
        description="This whiteboard does not exist, is private, or you do not have access to open it."
        backHref={workspaceId ? `/${workspaceId}/whiteboards` : "/"}
      />
    );
  }

  const publicUrl =
    board.publicShareToken && typeof window !== "undefined"
      ? `${window.location.origin}/share/whiteboard/${board.publicShareToken}`
      : "";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col min-w-0 overflow-hidden bg-cu-page text-cu-text">
      {/* Single Clean Floating Top Chrome (Zero Duplicate Title Box, Zero Overflow/Clipping) */}
      <header
        data-testid="wb-action-bar"
        className="flex min-h-[42px] shrink-0 flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-3 py-1"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            href={`/${workspaceId}/whiteboards`}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{workspace?.name || "Whiteboards"}</span>
          </Link>
          <span className="text-cu-text-muted">/</span>

          {editingTitle && canEdit ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                setEditingTitle(false);
                if (titleDraft.trim() && titleDraft.trim() !== board.title) {
                  void updateWhiteboard(boardId, { title: titleDraft.trim() }).then(() =>
                    queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] })
                  );
                }
              }}
            >
              <input
                autoFocus
                data-testid="wb-title"
                aria-label="Whiteboard title"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  setEditingTitle(false);
                  if (titleDraft.trim() && titleDraft.trim() !== board.title) {
                    void updateWhiteboard(boardId, { title: titleDraft.trim() }).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] })
                    );
                  }
                }}
                className="h-7 w-40 rounded border border-cu-accent bg-cu-page px-2 text-xs font-semibold text-cu-text focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              data-testid="wb-title-btn"
              onClick={() => canEdit && setEditingTitle(true)}
              className="max-w-[180px] truncate rounded px-1.5 py-0.5 text-xs font-semibold text-cu-text hover:bg-cu-hover"
              title="Click to rename whiteboard"
            >
              {titleDraft || board.title}
            </button>
          )}

          <button
            type="button"
            aria-label={board.isFavorite ? "Remove from favorites" : "Add to favorites"}
            onClick={() =>
              void updateWhiteboard(boardId, { isFavorite: !board.isFavorite }).then(() => {
                void queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] });
                void queryClient.invalidateQueries({ queryKey: ["whiteboards", workspaceId] });
              })
            }
            className={`rounded p-1 hover:bg-cu-hover ${board.isFavorite ? "text-amber-500" : "text-cu-text-muted"}`}
          >
            <Star className={`h-3.5 w-3.5 ${board.isFavorite ? "fill-amber-400" : ""}`} />
          </button>

          {/* Board (...) Menu */}
          <div className="relative">
            <button
              type="button"
              data-testid="wb-board-menu"
              aria-label="Whiteboard menu"
              onClick={() => setBoardMenuOpen((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {boardMenuOpen ? (
              <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-xl border border-cu-border bg-cu-elevated p-1.5 text-xs shadow-cu-5">
                <button
                  type="button"
                  data-testid="wb-export-png"
                  onClick={() => {
                    setBoardMenuOpen(false);
                    void canvasActionsRef.current?.exportPng();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Download className="h-3.5 w-3.5" /> Export as PNG
                </button>
                <button
                  type="button"
                  data-testid="wb-export-pdf"
                  onClick={() => {
                    setBoardMenuOpen(false);
                    void canvasActionsRef.current?.exportPdf();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <FileDown className="h-3.5 w-3.5" /> Export Visual PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBoardMenuOpen(false);
                    void duplicateWhiteboard(boardId).then((copy) => {
                      toast.success("Whiteboard duplicated");
                      router.push(`/${workspaceId}/whiteboards/${copy.id}`);
                    });
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <CopyPlus className="h-3.5 w-3.5" /> Duplicate board
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBoardMenuOpen(false);
                      void updateWhiteboard(boardId, { isTemplate: !board.isTemplate }).then(() => {
                        toast.success(board.isTemplate ? "Removed from templates" : "Saved as template");
                        return queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] });
                      });
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> {board.isTemplate ? "Unmark as template" : "Save as template"}
                  </button>
                ) : null}

                <div className="my-1 border-t border-cu-border pt-1 px-2">
                  <div className="mb-1 text-[10px] font-semibold uppercase text-cu-text-muted">Board Preferences</div>
                  {(
                    [
                      ["gridSnap", "Snap to grid"],
                      ["dotGrid", "Show dot grid"],
                      ["edgeScroll", "Edge scroll"],
                      ["lockShape", "Keep tool selected"],
                      ["reduceMotion", "Reduce motion"],
                    ] as [keyof WhiteboardPreferences, string][]
                  ).map(([k, lbl]) => (
                    <label key={k} className="flex cursor-pointer items-center justify-between py-1 text-[11px] text-cu-text-secondary">
                      <span>{lbl}</span>
                      <input
                        type="checkbox"
                        checked={prefs[k]}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const nextPrefs = { ...prefs, [k]: e.target.checked };
                          void updateWhiteboard(boardId, { preferences: nextPrefs }).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] })
                          );
                        }}
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setBoardMenuOpen(false);
                    canvasActionsRef.current?.openShortcuts();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <HelpCircle className="h-3.5 w-3.5" /> Keyboard Shortcuts (?)
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBoardMenuOpen(false);
                      void deleteWhiteboard(boardId).then(() => router.push(`/${workspaceId}/whiteboards`));
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-md border-t border-cu-border px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete whiteboard
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <span className="hidden text-[11px] text-cu-text-muted lg:inline">
            {saving ? "Saving…" : notice}
          </span>
        </div>

        {/* Right Controls: Undo/Redo, Live Viewers, Present, Versions, Share */}
        <div className="flex shrink-0 items-center gap-1.5">
          {canEdit ? (
            <div className="flex items-center rounded-md border border-cu-border bg-cu-page p-0.5">
              <button
                type="button"
                data-testid="wb-undo"
                disabled={history.past.length === 0}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid="wb-redo"
                disabled={history.future.length === 0}
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          {onlineUsers.length > 0 ? (
            <div
              data-testid="wb-online-users"
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary"
              title={onlineUsers.map((u) => u.name).join(", ")}
            >
              <div className="flex -space-x-1">
                {onlineUsers.slice(0, 3).map((u) => (
                  <span
                    key={u.userId}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white ring-1 ring-cu-surface"
                    style={{ backgroundColor: u.color }}
                  >
                    {u.name.slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </div>
              <span>{onlineUsers.length} live</span>
            </div>
          ) : null}

          <button
            type="button"
            data-testid="wb-present-btn"
            onClick={() => canvasActionsRef.current?.startPresent()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
          >
            <Play className="h-3 w-3" />
            <span className="hidden sm:inline">Present</span>
          </button>

          <button
            type="button"
            data-testid="wb-history-open"
            onClick={() => setHistoryOpen((v) => !v)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs font-medium text-cu-text hover:bg-cu-hover"
            title="Version History"
          >
            <History className="h-3.5 w-3.5" />
          </button>

          <div className="relative">
            <button
              type="button"
              data-testid="wb-share-open"
              onClick={() => setShareOpen((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>

            {shareOpen ? (
              <div className="absolute right-0 top-full z-50 mt-1.5 w-80 max-w-[92vw] rounded-xl border border-cu-border bg-cu-elevated p-3.5 text-xs shadow-cu-5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="font-semibold text-cu-text">Share & Permissions</span>
                  <button type="button" onClick={() => setShareOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Public Share Link Toggle */}
                <div className="mb-3 rounded-lg border border-cu-border bg-cu-page p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-cu-text">
                      <Globe className="h-3.5 w-3.5 text-cu-accent-text" /> Public read-only link
                    </span>
                    <input
                      type="checkbox"
                      data-testid="wb-public-share-toggle"
                      disabled={!canEdit}
                      checked={board.publicShareEnabled}
                      onChange={(e) => {
                        void toggleWhiteboardPublicShare(boardId, e.target.checked)
                          .then(() => queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] }))
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not toggle public link."));
                      }}
                    />
                  </div>
                  {board.publicShareEnabled && publicUrl ? (
                    <div className="mt-2 flex items-center gap-1">
                      <input
                        readOnly
                        data-testid="wb-public-share-url"
                        value={publicUrl}
                        className="h-7 flex-1 truncate rounded border border-cu-border bg-cu-surface px-2 text-[11px] text-cu-text"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(publicUrl);
                          toast.success("Public link copied");
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded bg-cu-accent px-2 text-[11px] font-medium text-white"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                  ) : null}
                </div>

                <label className="mb-1 block text-[11px] font-medium text-cu-text-muted">Workspace visibility</label>
                <select
                  data-testid="wb-visibility"
                  disabled={!canEdit}
                  value={board.visibility}
                  onChange={(e) => {
                    const vis = e.target.value as WhiteboardRecord["visibility"];
                    void updateWhiteboard(boardId, { visibility: vis }).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["whiteboard", boardId] })
                    );
                  }}
                  className="mb-3 h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                >
                  <option value="private">Private (only granted members)</option>
                  <option value="protected">Protected (workspace can view)</option>
                  <option value="public">Workspace Public</option>
                </select>

                {canEdit ? (
                  <div className="space-y-2 border-t border-cu-border pt-2.5">
                    <label className="block text-[11px] font-medium text-cu-text-muted">Grant member access</label>
                    <div className="flex gap-1.5">
                      <select
                        aria-label="Pick workspace member"
                        value={grantUser}
                        onChange={(e) => setGrantUser(e.target.value)}
                        className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                      >
                        <option value="">Choose member…</option>
                        {(peopleQuery.data ?? []).map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.signUpFullName || member.signUpEmail || member.id}
                          </option>
                        ))}
                      </select>
                      <select
                        data-testid="wb-grant-access"
                        value={grantAccess}
                        onChange={(e) => setGrantAccess(e.target.value as "view" | "comment" | "edit")}
                        className="h-8 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
                      >
                        <option value="view">View</option>
                        <option value="comment">Comment</option>
                        <option value="edit">Edit</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      data-testid="wb-grant-save"
                      onClick={() => {
                        if (!grantUser.trim()) return;
                        void grantWhiteboardAccess(boardId, grantUser.trim(), grantAccess)
                          .then(() => {
                            toast.success("Access updated");
                            setGrantUser("");
                            return queryClient.invalidateQueries({ queryKey: ["whiteboardPermissions", boardId] });
                          })
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not grant access."));
                      }}
                      className="h-8 w-full rounded-md bg-cu-accent font-semibold text-white hover:bg-cu-accent-hover"
                    >
                      Save access
                    </button>
                  </div>
                ) : null}

                {(permissionsQuery.data ?? []).length > 0 ? (
                  <div className="mt-3 space-y-1 border-t border-cu-border pt-2">
                    {(permissionsQuery.data ?? []).map((perm) => (
                      <div key={perm.userId} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate text-cu-text">
                          {profileMap.get(perm.userId) ?? perm.userId} ({perm.access})
                        </span>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() =>
                              void revokeWhiteboardAccess(boardId, perm.userId).then(() =>
                                queryClient.invalidateQueries({ queryKey: ["whiteboardPermissions", boardId] })
                              )
                            }
                            className="text-red-500 hover:underline"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {error ? (
        <div
          data-testid="wb-error"
          role="alert"
          className="border-b border-red-300 bg-red-50 px-4 py-1.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="relative flex flex-1 min-h-0 min-w-0">
        <WhiteboardCanvas
          workspaceId={workspaceId}
          boardId={boardId}
          boardTitle={titleDraft || board.title}
          items={history.present}
          canEdit={canEdit}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          initialViewport={board.viewport}
          preferences={prefs}
          onCommit={handleCommit}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onError={setError}
          onViewportSave={(vp: WhiteboardViewport) => {
            if (!canEdit) return;
            void updateWhiteboard(boardId, { viewport: vp }).catch(() => undefined);
          }}
          embedTasks={(embedTasks.data ?? []).map((task) => ({
            id: task.id,
            name: task.name,
            status: task.status,
            priority: task.priority,
            dueDate: task.dueDate,
          }))}
          embedDocs={(embedDocs.data ?? [])
            .filter((doc) => !doc.isTemplate)
            .map((doc) => ({ id: doc.id, title: doc.title }))}
          workspaceLists={listsQuery.data ?? []}
          workspacePeople={(peopleQuery.data ?? []).map((p) => ({
            id: p.id,
            name: p.signUpFullName || p.signUpEmail || "Member",
          }))}
          comments={commentsQuery.data ?? []}
          onAddComment={async (itemId, body) => {
            await addWhiteboardComment(boardId, body, itemId);
            await queryClient.invalidateQueries({ queryKey: ["whiteboardComments", boardId] });
          }}
          onResolveComment={async (commentId, resolved) => {
            await resolveWhiteboardComment(commentId, resolved);
            await queryClient.invalidateQueries({ queryKey: ["whiteboardComments", boardId] });
          }}
          onConvertNodeToTask={handleConvertNodeToTask}
          remoteCursors={Object.values(remoteCursors)}
          onCursorMove={handleCursorMove}
          onCursorChat={handleCursorChat}
          externalActionRef={canvasActionsRef}
        />

        {historyOpen ? (
          <aside className="flex w-72 shrink-0 flex-col border-l border-cu-border bg-cu-surface p-3.5 text-xs">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold text-cu-text">Version History</span>
              <button type="button" onClick={() => setHistoryOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {canEdit ? (
              <div className="mb-3 space-y-1.5 border-b border-cu-border pb-3">
                <input
                  data-testid="wb-version-label"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="Snapshot label (optional)"
                  className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                />
                <button
                  type="button"
                  data-testid="wb-version-save"
                  onClick={() => void handleSaveVersion()}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-cu-accent font-semibold text-white hover:bg-cu-accent-hover"
                >
                  <Save className="h-3.5 w-3.5" /> Save snapshot
                </button>
              </div>
            ) : null}
            <div className="flex-1 space-y-2 overflow-y-auto">
              {(versionsQuery.data ?? []).length === 0 ? (
                <p className="text-cu-text-muted">No snapshots saved yet.</p>
              ) : (
                (versionsQuery.data ?? []).map((ver) => (
                  <div key={ver.id} data-testid="wb-version" className="rounded-lg border border-cu-border bg-cu-page p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-cu-text">{ver.label}</span>
                      <span className="text-[10px] text-cu-text-muted">{ver.snapshot.items.length} items</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-cu-text-muted">{new Date(ver.createdAt).toLocaleString()}</p>
                    {canEdit ? (
                      <button
                        type="button"
                        data-testid="wb-version-restore"
                        onClick={() => void handleRestoreVersion(ver)}
                        className="mt-2 inline-flex h-7 w-full items-center justify-center gap-1 rounded border border-cu-border bg-cu-surface font-medium text-cu-text hover:bg-cu-hover"
                      >
                        <RotateCcw className="h-3 w-3" /> Restore snapshot
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
