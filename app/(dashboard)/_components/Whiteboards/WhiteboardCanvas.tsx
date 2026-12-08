"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Bold,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Frame,
  Globe,
  Group,
  Hand,
  HelpCircle,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Layers,
  Link2,
  List,
  Lock,
  Map as MapIcon,
  MessageSquare,
  Minus,
  MousePointer2,
  Network,
  Pen,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  Unlock,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { canvasToVisualPdf } from "@/lib/pdf/visualPdf";
import {
  SHAPE_CATALOG,
  SHAPE_COLORS,
  STICKY_COLORS,
  WHITEBOARD_TEMPLATES,
  alignItems,
  bringForward,
  buildConnectorSvgPath,
  buildTemplateItems,
  isShapeKind,
  orderedFrames,
  resolveConnectorPoints,
  sendBackward,
  toggleGroupItems,
  validateWhiteboardItemInput,
  type WhiteboardItem,
  type WhiteboardItemKind,
  type WhiteboardItemStyle,
  type WhiteboardPoint,
  type WhiteboardShapeKind,
  type WhiteboardTemplateId,
  type WhiteboardViewport,
} from "@/lib/whiteboards/canvas";
import {
  signedWhiteboardImage,
  uploadWhiteboardImage,
  type WhiteboardCommentRecord,
  type WhiteboardPreferences,
} from "@/lib/supabase/whiteboards";

type ToolId =
  | "select"
  | "pan"
  | "sticky"
  | "shape"
  | "freehand"
  | "highlighter"
  | "eraser"
  | "text"
  | "frame"
  | "connector"
  | "comment_pin";

function buildFreehandPath(points: WhiteboardPoint[]): string {
  if (points.length === 0) return "";
  return points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
}

function loadCanvasImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image could not be loaded for export."));
    image.src = src;
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shapeClipClass(kind: WhiteboardItemKind): string {
  if (kind === "ellipse" || kind === "pill") return "rounded-full";
  if (kind === "rounded_rect" || kind === "callout" || kind === "mindmap") return "rounded-xl";
  return "rounded-md";
}

function renderShapeSvg(item: WhiteboardItem) {
  const fill = item.color || "#FFFFFF";
  const stroke = item.style?.borderColor || "#CBD5E1";
  const sw = item.style?.strokeWidth ?? 1.5;
  const dash =
    item.style?.strokeStyle === "dashed"
      ? "6 4"
      : item.style?.strokeStyle === "dotted"
        ? "2 3"
        : undefined;

  if (item.kind === "diamond") {
    return (
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <polygon points="50,2 98,50 50,98 2,50" fill={fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
      </svg>
    );
  }
  if (item.kind === "triangle") {
    return (
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <polygon points="50,4 96,96 4,96" fill={fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
      </svg>
    );
  }
  if (item.kind === "star") {
    return (
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <polygon
          points="50,4 63,36 97,38 71,60 79,94 50,75 21,94 29,60 3,38 37,36"
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      </svg>
    );
  }
  if (item.kind === "parallelogram") {
    return (
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <polygon points="18,4 98,4 82,96 2,96" fill={fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
      </svg>
    );
  }
  if (item.kind === "cylinder") {
    return (
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <path
          d="M 8 18 A 42 12 0 1 0 92 18 A 42 12 0 1 0 8 18 M 8 18 L 8 82 A 42 12 0 0 0 92 82 L 92 18"
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      </svg>
    );
  }
  return null;
}

export type RemoteWhiteboardCursor = {
  userId: string;
  name: string;
  color: string;
  x: number;
  y: number;
  chatText?: string;
  updatedAt: number;
};

export type ConvertTaskPayload = {
  title: string;
  details: string;
  listId: string;
  status: string;
  priority: string;
  assigneeId?: string;
};

export default function WhiteboardCanvas({
  workspaceId = "",
  boardId,
  boardTitle,
  items,
  canEdit,
  canUndo,
  canRedo,
  initialViewport,
  preferences,
  onCommit,
  onUndo,
  onRedo,
  onError,
  onViewportSave,
  embedTasks = [],
  embedDocs = [],
  workspaceLists = [],
  workspacePeople = [],
  comments = [],
  onAddComment,
  onResolveComment,
  onConvertNodeToTask,
  remoteCursors = [],
  onCursorMove,
  onCursorChat,
  externalActionRef,
}: {
  workspaceId?: string;
  boardId: string;
  boardTitle: string;
  items: WhiteboardItem[];
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  initialViewport: WhiteboardViewport;
  preferences: WhiteboardPreferences;
  onCommit: (next: WhiteboardItem[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onError: (msg: string) => void;
  onViewportSave: (vp: WhiteboardViewport) => void;
  embedTasks?: Array<{ id: string; name: string; status?: string; priority?: string; dueDate?: string }>;
  embedDocs?: Array<{ id: string; title: string }>;
  workspaceLists?: Array<{ id: string; name: string }>;
  workspacePeople?: Array<{ id: string; name: string }>;
  comments?: WhiteboardCommentRecord[];
  onAddComment?: (itemId: string, body: string) => Promise<void>;
  onResolveComment?: (commentId: string, resolved: boolean) => Promise<void>;
  onConvertNodeToTask?: (item: WhiteboardItem, payload: ConvertTaskPayload) => Promise<{ id: string; name: string; status?: string }>;
  remoteCursors?: RemoteWhiteboardCursor[];
  onCursorMove?: (point: { x: number; y: number }) => void;
  onCursorChat?: (text: string) => void;
  externalActionRef?: React.MutableRefObject<{
    exportPng: () => Promise<void>;
    exportPdf: () => Promise<void>;
    startPresent: () => void;
    fitToScreen: () => void;
    openShortcuts: () => void;
  } | null>;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tool, setTool] = useState<ToolId>("select");
  const [activeShape, setActiveShape] = useState<WhiteboardShapeKind>("rounded_rect");
  const [activeStickyColor, setActiveStickyColor] = useState<string>(STICKY_COLORS[0]);
  const [stickyWide, setStickyWide] = useState(false);
  const [activePenColor, setActivePenColor] = useState("#5F55EE");
  const [activePenWidth, setActivePenWidth] = useState(3);
  const [activeFrameRatio, setActiveFrameRatio] = useState<"16:9" | "4:3" | "custom">("16:9");

  // Flyouts & Modals
  const [openFlyout, setOpenFlyout] = useState<"shapes" | "sticky" | "draw" | "frame" | "more" | "zoom" | null>(null);
  const [cardsModalOpen, setCardsModalOpen] = useState(false);
  const [cardsTab, setCardsTab] = useState<"tasks" | "docs">("tasks");
  const [cardsSearch, setCardsSearch] = useState("");
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [embedUrlDraft, setEmbedUrlDraft] = useState("");
  const [convertItem, setConvertItem] = useState<WhiteboardItem | null>(null);
  const [convertTitle, setConvertTitle] = useState("");
  const [convertDetails, setConvertDetails] = useState("");
  const [convertListId, setConvertListId] = useState("");
  const [convertStatus, setConvertStatus] = useState("todo");
  const [convertPriority, setConvertPriority] = useState("normal");
  const [convertAssignee, setConvertAssignee] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [commentDrawerItemId, setCommentDrawerItemId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");

  // Cursor chat (/)
  const [cursorChatActive, setCursorChatActive] = useState(false);
  const [cursorChatDraft, setCursorChatDraft] = useState("");
  const [localCursor, setLocalCursor] = useState<{ x: number; y: number }>({ x: 300, y: 200 });

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; canvasX: number; canvasY: number } | null>(null);

  // Viewport & Selection
  const [viewport, setViewport] = useState<WhiteboardViewport>(initialViewport);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [draftStroke, setDraftStroke] = useState<WhiteboardPoint[] | null>(null);
  const [dragState, setDragState] = useState<{
    mode: "move" | "resize" | "pan" | "rotate";
    startX: number;
    startY: number;
    handle?: string;
    initialItems: Map<string, WhiteboardItem>;
    initialViewport: WhiteboardViewport;
    center?: { x: number; y: number };
  } | null>(null);
  const [liveItems, setLiveItems] = useState<WhiteboardItem[] | null>(null);
  const [clipboard, setClipboard] = useState<WhiteboardItem[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [presentingIndex, setPresentingIndex] = useState<number | null>(null);

  const displayItems = liveItems ?? items;
  const itemsById = useMemo(() => new Map(displayItems.map((i) => [i.id, i])), [displayItems]);
  const frames = useMemo(() => orderedFrames(displayItems), [displayItems]);
  const selectedItems = useMemo(
    () => displayItems.filter((i) => selectedIds.includes(i.id)),
    [displayItems, selectedIds]
  );
  const singleSelected = selectedItems.length === 1 ? selectedItems[0] : null;
  const taskMap = useMemo(() => new Map(embedTasks.map((t) => [t.id, t])), [embedTasks]);
  const docMap = useMemo(() => new Map(embedDocs.map((d) => [d.id, d])), [embedDocs]);

  // Resolve signed image URLs
  useEffect(() => {
    const missing = displayItems.filter((i) => i.imagePath && !signedUrls[i.imagePath]);
    if (missing.length === 0) return;
    let active = true;
    for (const item of missing) {
      if (!item.imagePath) continue;
      const p = item.imagePath;
      void signedWhiteboardImage(p)
        .then((url) => {
          if (active && url) setSignedUrls((prev) => ({ ...prev, [p]: url }));
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [displayItems, signedUrls]);

  const toCanvasPoint = (clientX: number, clientY: number): WhiteboardPoint => {
    const rect = stageRef.current?.getBoundingClientRect();
    const x = ((clientX - (rect?.left ?? 0)) - viewport.x) / viewport.zoom;
    const y = ((clientY - (rect?.top ?? 0)) - viewport.y) / viewport.zoom;
    return { x, y };
  };

  const snap = (val: number) => (preferences.gridSnap ? Math.round(val / 10) * 10 : val);

  const commit = (next: WhiteboardItem[]) => {
    setLiveItems(null);
    onCommit(next);
  };

  const updateSelected = (updater: (item: WhiteboardItem) => WhiteboardItem) => {
    if (!canEdit || selectedIds.length === 0) return;
    const set = new Set(selectedIds);
    commit(displayItems.map((i) => (set.has(i.id) && !i.locked ? updater(i) : i)));
  };

  const updateSelectedStyle = (patch: Partial<WhiteboardItemStyle>) => {
    updateSelected((item) => ({
      ...item,
      style: { ...(item.style ?? {}), ...patch },
    }));
  };

  const addNodeAt = (
    kind: WhiteboardItemKind,
    x: number,
    y: number,
    overrides: Partial<WhiteboardItem> = {}
  ): WhiteboardItem => {
    const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
    const defaults: Record<string, { w: number; h: number; color: string; text: string }> = {
      sticky: { w: stickyWide ? 240 : 170, h: 150, color: activeStickyColor, text: "New sticky note" },
      text: { w: 220, h: 52, color: "transparent", text: "Double-click to edit text" },
      frame: {
        w: activeFrameRatio === "4:3" ? 640 : activeFrameRatio === "16:9" ? 800 : 600,
        h: activeFrameRatio === "4:3" ? 480 : activeFrameRatio === "16:9" ? 450 : 400,
        color: "var(--cu-frame-surface)",
        text: `Frame ${frames.length + 1}`,
      },
      comment_pin: { w: 32, h: 32, color: "#5F55EE", text: "Comment" },
      mindmap: { w: 180, h: 56, color: "#EEEDFD", text: "Mind map idea" },
      embed: { w: 360, h: 240, color: "#FFFFFF", text: "Web Embed" },
    };
    const d = defaults[kind] ?? { w: 170, h: 100, color: "#FFFFFF", text: kind === "callout" ? "Callout" : "Shape" };
    const created: WhiteboardItem = {
      id: crypto.randomUUID(),
      whiteboardId: boardId,
      kind,
      x: snap(x),
      y: snap(y),
      width: overrides.width ?? d.w,
      height: overrides.height ?? d.h,
      zIndex: kind === "frame" ? 0 : maxZ + 1,
      groupId: null,
      textContent: overrides.textContent ?? d.text,
      color: overrides.color ?? d.color,
      points: overrides.points ?? [],
      fromItemId: overrides.fromItemId ?? null,
      toItemId: overrides.toItemId ?? null,
      imagePath: overrides.imagePath ?? null,
      imageUrl: overrides.imageUrl ?? null,
      frameOrder: kind === "frame" ? frames.length + 1 : 0,
      rotation: 0,
      locked: false,
      embedKind: overrides.embedKind ?? null,
      embedId: overrides.embedId ?? null,
      style: overrides.style ?? {},
    };
    commit([...displayItems, created]);
    setSelectedIds([created.id]);
    if (!preferences.lockShape) setTool("select");
    return created;
  };

  // Quick-connect (+) on 4 sides of selected node
  const handleQuickConnect = (source: WhiteboardItem, dir: "top" | "right" | "bottom" | "left") => {
    if (!canEdit) return;
    const gap = 90;
    const nx = dir === "right" ? source.x + source.width + gap : dir === "left" ? source.x - source.width - gap : source.x;
    const ny = dir === "bottom" ? source.y + source.height + gap : dir === "top" ? source.y - source.height - gap : source.y;
    const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
    const newNode: WhiteboardItem = {
      ...source,
      id: crypto.randomUUID(),
      x: snap(nx),
      y: snap(ny),
      zIndex: maxZ + 1,
      textContent: source.kind === "sticky" ? "Follow-up idea" : "Next step",
      embedKind: null,
      embedId: null,
    };
    const connector: WhiteboardItem = {
      id: crypto.randomUUID(),
      whiteboardId: boardId,
      kind: "connector",
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      zIndex: maxZ + 2,
      groupId: null,
      textContent: "",
      color: "#5F55EE",
      points: [],
      fromItemId: source.id,
      toItemId: newNode.id,
      imagePath: null,
      imageUrl: null,
      frameOrder: 0,
      style: { connectorStyle: "straight", arrowEnd: true },
    };
    commit([...displayItems, newNode, connector]);
    setSelectedIds([newNode.id]);
  };

  const duplicateSelected = () => {
    if (!canEdit || selectedItems.length === 0) return;
    const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
    const clones = selectedItems
      .filter((i) => i.kind !== "connector")
      .map((i, idx) => ({
        ...i,
        id: crypto.randomUUID(),
        x: i.x + 28,
        y: i.y + 28,
        zIndex: maxZ + idx + 1,
      }));
    commit([...displayItems, ...clones]);
    setSelectedIds(clones.map((c) => c.id));
  };

  const deleteSelected = () => {
    if (!canEdit || selectedIds.length === 0) return;
    const delSet = new Set(selectedIds);
    const next = displayItems.filter(
      (i) => !delSet.has(i.id) && !(i.kind === "connector" && ((i.fromItemId && delSet.has(i.fromItemId)) || (i.toItemId && delSet.has(i.toItemId))))
    );
    commit(next);
    setSelectedIds([]);
  };

  const fitToScreen = () => {
    const rect = stageRef.current?.getBoundingClientRect();
    const nodes = displayItems.filter((i) => i.kind !== "connector");
    if (!rect || nodes.length === 0) {
      setViewport({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const minX = Math.min(...nodes.map((i) => i.x));
    const minY = Math.min(...nodes.map((i) => i.y));
    const maxX = Math.max(...nodes.map((i) => i.x + i.width));
    const maxY = Math.max(...nodes.map((i) => i.y + i.height));
    const bw = Math.max(120, maxX - minX + 120);
    const bh = Math.max(120, maxY - minY + 140);
    const zoom = Math.max(0.25, Math.min(1.5, Math.min(rect.width / bw, rect.height / bh)));
    const next = {
      x: Math.round((rect.width - (maxX - minX) * zoom) / 2 - minX * zoom),
      y: Math.round((rect.height - (maxY - minY) * zoom) / 2 - minY * zoom),
      zoom,
    };
    setViewport(next);
    onViewportSave(next);
  };

  const focusFrame = (frame: WhiteboardItem) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const zoom = Math.max(0.3, Math.min(1.4, Math.min((rect.width - 80) / Math.max(200, frame.width), (rect.height - 120) / Math.max(200, frame.height))));
    setViewport({
      x: Math.round((rect.width - frame.width * zoom) / 2 - frame.x * zoom),
      y: Math.round((rect.height - frame.height * zoom) / 2 - frame.y * zoom),
      zoom,
    });
  };

  // Visual PNG & PDF Export (renders crisp canvas graphics)
  const renderBoardToCanvas = async (): Promise<HTMLCanvasElement> => {
    const nodes = displayItems.filter((i) => i.kind !== "connector");
    const minX = nodes.length > 0 ? Math.min(...nodes.map((i) => i.x)) - 48 : 0;
    const minY = nodes.length > 0 ? Math.min(...nodes.map((i) => i.y)) - 48 : 0;
    const maxX = nodes.length > 0 ? Math.max(...nodes.map((i) => i.x + i.width)) + 48 : 960;
    const maxY = nodes.length > 0 ? Math.max(...nodes.map((i) => i.y + i.height)) + 48 : 640;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(800, Math.min(3200, Math.ceil(maxX - minX)));
    canvas.height = Math.max(540, Math.min(2400, Math.ceil(maxY - minY)));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw connectors
    for (const c of displayItems.filter((i) => i.kind === "connector")) {
      const pts = resolveConnectorPoints(c, itemsById);
      if (!pts) continue;
      ctx.strokeStyle = c.color || "#5F55EE";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pts.x1 - minX, pts.y1 - minY);
      ctx.lineTo(pts.x2 - minX, pts.y2 - minY);
      ctx.stroke();
    }

    // Draw items sorted by zIndex
    for (const item of [...nodes].sort((a, b) => a.zIndex - b.zIndex)) {
      const ix = item.x - minX;
      const iy = item.y - minY;
      if (item.kind === "freehand" || item.kind === "highlighter") {
        if (item.points.length > 1) {
          ctx.save();
          ctx.strokeStyle = item.color || "#5F55EE";
          ctx.lineWidth = item.kind === "highlighter" ? 12 : (item.style?.strokeWidth ?? 3);
          ctx.globalAlpha = item.kind === "highlighter" ? 0.35 : 1;
          ctx.beginPath();
          item.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x - minX, p.y - minY) : ctx.lineTo(p.x - minX, p.y - minY)));
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }

      if (item.kind === "image" && (item.imageUrl || (item.imagePath && signedUrls[item.imagePath]))) {
        try {
          const img = await loadCanvasImage(item.imageUrl || signedUrls[item.imagePath!]);
          ctx.drawImage(img, ix, iy, item.width, item.height);
        } catch {
          // fallback box
        }
        continue;
      }

      ctx.save();
      ctx.fillStyle = item.kind === "frame" ? "#F8FAFC" : item.color === "transparent" ? "rgba(0,0,0,0)" : (item.color || "#FFFFFF");
      ctx.strokeStyle = item.kind === "frame" ? "#94A3B8" : (item.style?.borderColor || "#CBD5E1");
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (item.kind === "ellipse" || item.kind === "pill") {
        ctx.ellipse(ix + item.width / 2, iy + item.height / 2, item.width / 2, item.height / 2, 0, 0, Math.PI * 2);
      } else {
        ctx.rect(ix, iy, item.width, item.height);
      }
      if (item.color !== "transparent") ctx.fill();
      if (item.kind !== "text") ctx.stroke();
      ctx.fillStyle = "#1E293B";
      ctx.font = "13px sans-serif";
      const label = item.textContent || (item.embedKind === "task" ? taskMap.get(item.embedId ?? "")?.name : "") || "";
      if (label) {
        ctx.fillText(label.slice(0, 48), ix + 12, iy + (item.kind === "frame" ? 22 : item.height / 2 + 4), Math.max(40, item.width - 24));
      }
      ctx.restore();
    }
    return canvas;
  };

  const handleExportPng = async () => {
    try {
      const canvas = await renderBoardToCanvas();
      canvas.toBlob((blob) => {
        if (blob) triggerDownload(blob, `${boardTitle || "whiteboard"}.png`);
      }, "image/png");
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "Could not export PNG.");
    }
  };

  const handleExportPdf = async () => {
    try {
      const canvas = await renderBoardToCanvas();
      const bytes = await canvasToVisualPdf(canvas, boardTitle || "Whiteboard");
      const safeBytes = new Uint8Array(bytes.byteLength);
      safeBytes.set(bytes);
      triggerDownload(new Blob([safeBytes], { type: "application/pdf" }), `${boardTitle || "whiteboard"}.pdf`);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "Could not export visual PDF.");
    }
  };

  // Expose actions to top header menu
  useEffect(() => {
    if (!externalActionRef) return;
    externalActionRef.current = {
      exportPng: handleExportPng,
      exportPdf: handleExportPdf,
      startPresent: () => {
        if (frames.length === 0) {
          onError("Add at least one Frame (F) to start Presentation Mode.");
          return;
        }
        setPresentingIndex(0);
        focusFrame(frames[0]);
      },
      fitToScreen,
      openShortcuts: () => setShortcutsOpen(true),
    };
  });

  // Keyboard shortcuts (V, H, S, N, A/L, D, T, F, C, Shift+T, /, ?, Ctrl+Z/Y/D/A, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        if (e.key === "Escape") {
          setEditingId(null);
          setCursorChatActive(false);
        }
        return;
      }

      if (e.key === "Escape") {
        setOpenFlyout(null);
        setCtxMenu(null);
        setConnectFromId(null);
        setPresentingIndex(null);
        setShortcutsOpen(false);
        setCursorChatActive(false);
        return;
      }

      if (presentingIndex !== null) {
        if (e.key === "ArrowRight" || e.key === " ") {
          e.preventDefault();
          const nextIdx = Math.min(frames.length - 1, presentingIndex + 1);
          setPresentingIndex(nextIdx);
          if (frames[nextIdx]) focusFrame(frames[nextIdx]);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          const prevIdx = Math.max(0, presentingIndex - 1);
          setPresentingIndex(prevIdx);
          if (frames[prevIdx]) focusFrame(frames[prevIdx]);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        onRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(displayItems.filter((i) => i.kind !== "connector").map((i) => i.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (selectedItems.length > 0) setClipboard(selectedItems);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && clipboard.length > 0 && canEdit) {
        e.preventDefault();
        const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
        const pasted = clipboard.map((c, idx) => ({
          ...c,
          id: crypto.randomUUID(),
          x: c.x + 32,
          y: c.y + 32,
          zIndex: maxZ + idx + 1,
        }));
        commit([...displayItems, ...pasted]);
        setSelectedIds(pasted.map((p) => p.id));
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelected();
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        setCardsModalOpen(true);
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        e.stopPropagation();
        setCursorChatActive(true);
        setCursorChatDraft("");
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "h") setTool("pan");
      else if (k === "s") setTool("shape");
      else if (k === "n") setTool("sticky");
      else if (k === "a" || k === "l") setTool("connector");
      else if (k === "d") setTool("freehand");
      else if (k === "t") setTool("text");
      else if (k === "f") setTool("frame");
      else if (k === "c") setTool("comment_pin");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // AI Diagram Generator
  const runAiDiagram = async () => {
    const cleanPrompt = aiPrompt.trim() || "Product launch workflow with QA approval";
    setAiBusy(true);
    try {
      let steps = ["Idea & Spec", "Design Review", "Implementation", "QA Gate", "Production Launch"];
      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            workspaceId,
            message: `Return 4 to 5 concise flowchart step labels separated by pipes (|) for: ${cleanPrompt}`,
          }),
        });
        const data = (await res.json()) as { reply?: string };
        if (data.reply && data.reply.includes("|") && !data.reply.includes("demo mode")) {
          const parsed = data.reply
            .split("|")
            .map((s) => s.replace(/^[-*\d.\s]+/, "").trim())
            .filter(Boolean)
            .slice(0, 5);
          if (parsed.length >= 3) steps = parsed;
        }
      } catch {
        // use structured local steps cleanly
      }
      const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
      const baseX = Math.round((120 - viewport.x) / viewport.zoom);
      const baseY = Math.round((140 - viewport.y) / viewport.zoom);
      const frameId = crypto.randomUUID();
      const created: WhiteboardItem[] = [
        {
          id: frameId,
          whiteboardId: boardId,
          kind: "frame",
          x: baseX - 30,
          y: baseY - 50,
          width: steps.length * 220 + 60,
          height: 240,
          zIndex: 0,
          groupId: null,
          textContent: `AI Diagram: ${cleanPrompt.slice(0, 42)}`,
          color: "var(--cu-frame-surface)",
          points: [],
          fromItemId: null,
          toItemId: null,
          imagePath: null,
          imageUrl: null,
          frameOrder: frames.length + 1,
          style: {},
        },
      ];
      let prevId: string | null = null;
      steps.forEach((label, idx) => {
        const nodeId = crypto.randomUUID();
        created.push({
          id: nodeId,
          whiteboardId: boardId,
          kind: idx === 0 || idx === steps.length - 1 ? "pill" : idx === 2 ? "diamond" : "rounded_rect",
          x: baseX + idx * 220,
          y: baseY + 35,
          width: 170,
          height: 90,
          zIndex: maxZ + idx + 1,
          groupId: null,
          textContent: label.slice(0, 80),
          color: SHAPE_COLORS[(idx + 1) % SHAPE_COLORS.length],
          points: [],
          fromItemId: null,
          toItemId: null,
          imagePath: null,
          imageUrl: null,
          frameOrder: 0,
          style: {},
        });
        if (prevId) {
          created.push({
            id: crypto.randomUUID(),
            whiteboardId: boardId,
            kind: "connector",
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            zIndex: maxZ + steps.length + idx + 2,
            groupId: null,
            textContent: "",
            color: "#5F55EE",
            points: [],
            fromItemId: prevId,
            toItemId: nodeId,
            imagePath: null,
            imageUrl: null,
            frameOrder: 0,
            style: { connectorStyle: "straight", arrowEnd: true },
          });
        }
        prevId = nodeId;
      });
      commit([...displayItems, ...created]);
      setAiModalOpen(false);
      setAiPrompt("");
    } finally {
      setAiBusy(false);
    }
  };

  // Pointer handlers
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setCtxMenu(null);
    setOpenFlyout(null);
    if (e.button === 2) return;
    const pt = toCanvasPoint(e.clientX, e.clientY);

    if (tool === "pan" || e.button === 1) {
      setDragState({
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        initialItems: new Map(),
        initialViewport: viewport,
      });
      return;
    }

    if (!canEdit) {
      setSelectedIds([]);
      return;
    }

    if (tool === "freehand" || tool === "highlighter") {
      setDraftStroke([pt]);
      return;
    }
    if (tool === "sticky") {
      addNodeAt("sticky", pt.x - 85, pt.y - 75);
      return;
    }
    if (tool === "shape") {
      addNodeAt(activeShape, pt.x - 85, pt.y - 50);
      return;
    }
    if (tool === "text") {
      const node = addNodeAt("text", pt.x - 100, pt.y - 24);
      setEditingId(node.id);
      return;
    }
    if (tool === "frame") {
      addNodeAt("frame", pt.x - 200, pt.y - 120);
      return;
    }
    if (tool === "comment_pin") {
      const pin = addNodeAt("comment_pin", pt.x - 16, pt.y - 16);
      setCommentDrawerItemId(pin.id);
      return;
    }
    setSelectedIds([]);
    setEditingId(null);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = toCanvasPoint(e.clientX, e.clientY);
    setLocalCursor(pt);
    onCursorMove?.(pt);

    if (draftStroke) {
      setDraftStroke((prev) => (prev ? [...prev, pt] : [pt]));
      return;
    }

    if (!dragState) return;
    if (dragState.mode === "pan") {
      setViewport({
        ...dragState.initialViewport,
        x: dragState.initialViewport.x + (e.clientX - dragState.startX),
        y: dragState.initialViewport.y + (e.clientY - dragState.startY),
      });
      return;
    }

    const dx = (e.clientX - dragState.startX) / viewport.zoom;
    const dy = (e.clientY - dragState.startY) / viewport.zoom;

    if (dragState.mode === "move") {
      const next = items.map((item) => {
        const init = dragState.initialItems.get(item.id);
        if (!init || init.locked) return item;
        return { ...item, x: snap(init.x + dx), y: snap(init.y + dy) };
      });
      setLiveItems(next);
    } else if (dragState.mode === "resize" && dragState.handle) {
      const h = dragState.handle;
      const next = items.map((item) => {
        const init = dragState.initialItems.get(item.id);
        if (!init || init.locked) return item;
        let { x, y, width, height } = init;
        if (h.includes("e")) width = Math.max(48, snap(init.width + dx));
        if (h.includes("s")) height = Math.max(36, snap(init.height + dy));
        if (h.includes("w")) {
          const nw = Math.max(48, snap(init.width - dx));
          x = init.x + (init.width - nw);
          width = nw;
        }
        if (h.includes("n")) {
          const nh = Math.max(36, snap(init.height - dy));
          y = init.y + (init.height - nh);
          height = nh;
        }
        return { ...item, x, y, width, height };
      });
      setLiveItems(next);
    } else if (dragState.mode === "rotate" && dragState.center) {
      const angle = Math.round((Math.atan2(pt.y - dragState.center.y, pt.x - dragState.center.x) * 180) / Math.PI + 90);
      const next = items.map((item) => {
        const init = dragState.initialItems.get(item.id);
        if (!init || init.locked) return item;
        return { ...item, rotation: angle };
      });
      setLiveItems(next);
    }
  };

  const handleStagePointerUp = () => {
    if (draftStroke && draftStroke.length > 1) {
      const xs = draftStroke.map((p) => p.x);
      const ys = draftStroke.map((p) => p.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);
      const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
      const strokeItem: WhiteboardItem = {
        id: crypto.randomUUID(),
        whiteboardId: boardId,
        kind: tool === "highlighter" ? "highlighter" : "freehand",
        x: minX,
        y: minY,
        width: Math.max(4, maxX - minX),
        height: Math.max(4, maxY - minY),
        zIndex: maxZ + 1,
        groupId: null,
        textContent: "",
        color: tool === "highlighter" ? "#FEF08A" : activePenColor,
        points: draftStroke,
        fromItemId: null,
        toItemId: null,
        imagePath: null,
        imageUrl: null,
        frameOrder: 0,
        style: { strokeWidth: tool === "highlighter" ? 14 : activePenWidth },
      };
      commit([...displayItems, strokeItem]);
    }
    setDraftStroke(null);

    if (dragState) {
      if (dragState.mode === "pan") {
        onViewportSave(viewport);
      } else if (liveItems) {
        commit(liveItems);
      }
      setDragState(null);
    }
  };

  const startMoveNode = (e: React.PointerEvent, item: WhiteboardItem) => {
    e.stopPropagation();
    if (tool === "eraser" && canEdit) {
      commit(displayItems.filter((i) => i.id !== item.id));
      return;
    }
    if (tool === "connector" && canEdit) {
      if (!connectFromId) {
        setConnectFromId(item.id);
        setSelectedIds([item.id]);
      } else if (connectFromId !== item.id) {
        const maxZ = displayItems.reduce((m, i) => Math.max(m, i.zIndex), 0);
        const conn: WhiteboardItem = {
          id: crypto.randomUUID(),
          whiteboardId: boardId,
          kind: "connector",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          zIndex: maxZ + 1,
          groupId: null,
          textContent: "",
          color: "#5F55EE",
          points: [],
          fromItemId: connectFromId,
          toItemId: item.id,
          imagePath: null,
          imageUrl: null,
          frameOrder: 0,
          style: { connectorStyle: "straight", arrowEnd: true },
        };
        commit([...displayItems, conn]);
        setConnectFromId(null);
        setTool("select");
        setSelectedIds([conn.id]);
      }
      return;
    }

    const nextSelection = e.shiftKey
      ? selectedIds.includes(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id]
      : item.groupId
        ? displayItems.filter((i) => i.groupId === item.groupId).map((i) => i.id)
        : selectedIds.includes(item.id)
          ? selectedIds
          : [item.id];
    setSelectedIds(nextSelection);

    if (item.kind === "comment_pin") {
      setCommentDrawerItemId(item.id);
      return;
    }

    if (!canEdit || item.locked || tool === "pan") return;

    // Frame auto-grouping: moving a frame automatically moves all contained items!
    const moveIds = new Set(nextSelection);
    for (const id of nextSelection) {
      const candidate = itemsById.get(id);
      if (candidate?.kind === "frame") {
        for (const child of displayItems) {
          if (
            child.id !== candidate.id &&
            child.kind !== "connector" &&
            child.kind !== "frame" &&
            child.x >= candidate.x &&
            child.y >= candidate.y &&
            child.x + child.width <= candidate.x + candidate.width &&
            child.y + child.height <= candidate.y + candidate.height
          ) {
            moveIds.add(child.id);
          }
        }
      }
    }

    const initMap = new Map<string, WhiteboardItem>();
    for (const i of displayItems) {
      if (moveIds.has(i.id)) initMap.set(i.id, i);
    }
    setDragState({
      mode: "move",
      startX: e.clientX,
      startY: e.clientY,
      initialItems: initMap,
      initialViewport: viewport,
    });
  };

  const connectors = displayItems.filter((i) => i.kind === "connector");
  const freehands = displayItems.filter((i) => i.kind === "freehand" || i.kind === "highlighter");
  const nodes = displayItems
    .filter((i) => i.kind !== "connector" && i.kind !== "freehand" && i.kind !== "highlighter")
    .sort((a, b) => a.zIndex - b.zIndex);

  const filteredModalTasks = useMemo(() => {
    const q = cardsSearch.trim().toLowerCase();
    return embedTasks.filter((t) => !q || t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  }, [embedTasks, cardsSearch]);

  const filteredModalDocs = useMemo(() => {
    const q = cardsSearch.trim().toLowerCase();
    return embedDocs.filter((d) => !q || d.title.toLowerCase().includes(q));
  }, [embedDocs, cardsSearch]);

  const itemComments = useMemo(
    () => comments.filter((c) => c.itemId === commentDrawerItemId),
    [comments, commentDrawerItemId]
  );

  return (
    <div
      ref={stageRef}
      data-testid="wb-stage"
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          setViewport((v) => ({ ...v, zoom: Math.max(0.2, Math.min(3, v.zoom * factor)) }));
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const pt = toCanvasPoint(e.clientX, e.clientY);
        setCtxMenu({ x: e.clientX, y: e.clientY, canvasX: pt.x, canvasY: pt.y });
      }}
      className={`relative flex-1 min-h-0 min-w-0 overflow-hidden select-none bg-cu-page ${
        tool === "pan" ? "cursor-grab active:cursor-grabbing" : tool === "freehand" || tool === "highlighter" ? "cursor-crosshair" : "cursor-default"
      }`}
      style={
        preferences.dotGrid
          ? {
              backgroundImage: "radial-gradient(var(--cu-border-strong) 1px, transparent 1px)",
              backgroundSize: `${Math.max(12, Math.round(20 * viewport.zoom))}px ${Math.max(12, Math.round(20 * viewport.zoom))}px`,
              backgroundPosition: `${viewport.x}px ${viewport.y}px`,
            }
          : undefined
      }
    >
      {/* Hidden File Uploader */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file || !canEdit) return;
          void uploadWhiteboardImage(boardId, file)
            .then((path) => {
              addNodeAt("image", (220 - viewport.x) / viewport.zoom, (180 - viewport.y) / viewport.zoom, {
                width: 280,
                height: 200,
                imagePath: path,
                textContent: file.name,
                color: "#FFFFFF",
              });
            })
            .catch((c) => onError(c instanceof Error ? c.message : "Could not upload image."));
          e.target.value = "";
        }}
      />

      {/* Contextual Floating Rich-Text & Object Styling Toolbar */}
      {canEdit && singleSelected && presentingIndex === null ? (
        <div
          data-testid="wb-context-toolbar"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute left-1/2 top-3 z-30 flex max-w-[95vw] -translate-x-1/2 flex-wrap items-center gap-1 rounded-xl border border-cu-border bg-cu-elevated px-2 py-1.5 text-xs shadow-cu-4"
        >
          {/* Rich Text Formatting */}
          {singleSelected.kind !== "connector" && singleSelected.kind !== "image" ? (
            <>
              <button
                type="button"
                title="Bold"
                aria-label="Bold"
                onClick={() => updateSelectedStyle({ bold: !singleSelected.style?.bold })}
                className={`rounded p-1 ${singleSelected.style?.bold ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Italic"
                aria-label="Italic"
                onClick={() => updateSelectedStyle({ italic: !singleSelected.style?.italic })}
                className={`rounded p-1 ${singleSelected.style?.italic ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              >
                <Italic className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Underline"
                aria-label="Underline"
                onClick={() => updateSelectedStyle({ underline: !singleSelected.style?.underline })}
                className={`rounded p-1 ${singleSelected.style?.underline ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              >
                <Underline className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Strikethrough"
                aria-label="Strikethrough"
                onClick={() => updateSelectedStyle({ strike: !singleSelected.style?.strike })}
                className={`rounded p-1 ${singleSelected.style?.strike ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              >
                <Strikethrough className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Bulleted list"
                onClick={() =>
                  updateSelectedStyle({
                    listMode: singleSelected.style?.listMode === "bullet" ? "none" : "bullet",
                  })
                }
                className={`rounded p-1 ${singleSelected.style?.listMode === "bullet" ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Align Left / Center / Right"
                onClick={() => {
                  const order: Array<"left" | "center" | "right"> = ["left", "center", "right"];
                  const cur = singleSelected.style?.alignH ?? "center";
                  updateSelectedStyle({ alignH: order[(order.indexOf(cur) + 1) % 3] });
                }}
                className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
              >
                {singleSelected.style?.alignH === "left" ? (
                  <AlignLeft className="h-3.5 w-3.5" />
                ) : singleSelected.style?.alignH === "right" ? (
                  <AlignRight className="h-3.5 w-3.5" />
                ) : (
                  <AlignCenter className="h-3.5 w-3.5" />
                )}
              </button>
              <span className="mx-0.5 h-4 w-px bg-cu-border" />
            </>
          ) : null}

          {/* Connector Controls */}
          {singleSelected.kind === "connector" ? (
            <>
              {(["straight", "elbow", "curved"] as const).map((cs) => (
                <button
                  key={cs}
                  type="button"
                  onClick={() => updateSelectedStyle({ connectorStyle: cs })}
                  className={`rounded px-1.5 py-0.5 text-[11px] capitalize ${
                    (singleSelected.style?.connectorStyle ?? "straight") === cs
                      ? "bg-cu-accent-soft text-cu-accent-text font-semibold"
                      : "text-cu-text-secondary hover:bg-cu-hover"
                  }`}
                >
                  {cs}
                </button>
              ))}
              <input
                className="h-6 w-24 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                placeholder="Label…"
                value={singleSelected.style?.connectorLabel ?? ""}
                onChange={(e) => updateSelectedStyle({ connectorLabel: e.target.value })}
              />
              <span className="mx-0.5 h-4 w-px bg-cu-border" />
            </>
          ) : null}

          {/* Fill Swatches */}
          <div className="flex items-center gap-1">
            {(singleSelected.kind === "sticky" ? STICKY_COLORS : SHAPE_COLORS).slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => updateSelected((i) => ({ ...i, color: c }))}
                className={`h-4 w-4 rounded-full border ${singleSelected.color === c ? "border-cu-accent ring-1 ring-cu-accent" : "border-cu-border-strong"}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          {/* Swap Shape */}
          {isShapeKind(singleSelected.kind) ? (
            <select
              aria-label="Swap shape"
              value={singleSelected.kind}
              onChange={(e) => updateSelected((i) => ({ ...i, kind: e.target.value as WhiteboardShapeKind }))}
              className="h-6 rounded border border-cu-border bg-cu-page px-1 text-[11px] text-cu-text"
            >
              {SHAPE_CATALOG.map((s) => (
                <option key={s.kind} value={s.kind}>
                  {s.label}
                </option>
              ))}
            </select>
          ) : null}

          <span className="mx-0.5 h-4 w-px bg-cu-border" />

          {/* Convert to Task */}
          {onConvertNodeToTask && singleSelected.kind !== "connector" && !singleSelected.embedKind ? (
            <button
              type="button"
              data-testid="wb-convert-to-task"
              onClick={() => {
                setConvertItem(singleSelected);
                setConvertTitle(singleSelected.textContent || "Whiteboard task");
                setConvertDetails("");
                setConvertListId(workspaceLists[0]?.id ?? "");
                setConvertStatus("todo");
                setConvertPriority("normal");
                setConvertAssignee("");
              }}
              className="inline-flex h-6 items-center gap-1 rounded bg-cu-accent px-2 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Sparkles className="h-3 w-3" /> Convert to Task
            </button>
          ) : null}

          <button
            type="button"
            title="Bring to front"
            onClick={() => commit(bringForward(displayItems, selectedIds))}
            className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Send to back"
            onClick={() => commit(sendBackward(displayItems, selectedIds))}
            className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={singleSelected.locked ? "Unlock" : "Lock"}
            onClick={() =>
              commit(displayItems.map((i) => (i.id === singleSelected.id ? { ...i, locked: !i.locked } : i)))
            }
            className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
          >
            {singleSelected.locked ? <Lock className="h-3.5 w-3.5 text-amber-500" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Duplicate (Ctrl+D)"
            onClick={duplicateSelected}
            className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Delete"
            data-testid="wb-delete-selected"
            onClick={deleteSelected}
            className="rounded p-1 text-cu-text-secondary hover:bg-red-500/10 hover:text-red-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Multi-select Group / Align Bar */}
      {canEdit && selectedItems.length >= 2 && presentingIndex === null ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-cu-border bg-cu-elevated px-2.5 py-1.5 text-xs shadow-cu-4"
        >
          <span className="pr-1 font-semibold text-cu-text">{selectedItems.length} selected</span>
          <button
            type="button"
            onClick={() => commit(alignItems(displayItems, selectedIds, "left"))}
            className="rounded px-1.5 py-0.5 hover:bg-cu-hover"
          >
            Align L
          </button>
          <button
            type="button"
            onClick={() => commit(alignItems(displayItems, selectedIds, "center"))}
            className="rounded px-1.5 py-0.5 hover:bg-cu-hover"
          >
            Center
          </button>
          <button
            type="button"
            onClick={() => commit(toggleGroupItems(displayItems, selectedIds, crypto.randomUUID()))}
            className="inline-flex items-center gap-1 rounded bg-cu-accent-soft px-2 py-0.5 font-medium text-cu-accent-text"
          >
            <Group className="h-3 w-3" /> Group
          </button>
          <button
            type="button"
            onClick={deleteSelected}
            className="rounded p-1 text-red-500 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Presentation Mode Overlay */}
      {presentingIndex !== null ? (
        <div
          data-testid="wb-present-bar"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-cu-border bg-cu-elevated px-4 py-2 text-xs shadow-cu-5"
        >
          <span className="font-semibold text-cu-text">
            Slide {presentingIndex + 1} / {frames.length}: {frames[presentingIndex]?.textContent || "Frame"}
          </span>
          <button
            type="button"
            disabled={presentingIndex <= 0}
            onClick={() => {
              const p = Math.max(0, presentingIndex - 1);
              setPresentingIndex(p);
              if (frames[p]) focusFrame(frames[p]);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-cu-border hover:bg-cu-hover disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={presentingIndex >= frames.length - 1}
            onClick={() => {
              const n = Math.min(frames.length - 1, presentingIndex + 1);
              setPresentingIndex(n);
              if (frames[n]) focusFrame(frames[n]);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-cu-border hover:bg-cu-hover disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="wb-present-exit"
            onClick={() => setPresentingIndex(null)}
            className="ml-1 rounded-full bg-cu-accent px-3 py-1 font-semibold text-white hover:bg-cu-accent-hover"
          >
            Exit
          </button>
        </div>
      ) : null}

      {/* Transformed Infinite World Layer */}
      <div
        className="pointer-events-none absolute inset-0 origin-top-left"
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
      >
        {/* Connectors & Freehand SVG Layer */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <marker id="cu-arrow-end" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">
              <path d="M0,0 L8,3 L0,6 Z" fill="#5F55EE" />
            </marker>
            <marker id="cu-arrow-start" markerWidth="10" markerHeight="10" refX="2" refY="3" orient="auto-start-reverse">
              <path d="M0,0 L8,3 L0,6 Z" fill="#5F55EE" />
            </marker>
          </defs>

          {connectors.map((c) => {
            const pts = resolveConnectorPoints(c, itemsById);
            if (!pts) return null;
            const d = buildConnectorSvgPath(pts, c.style?.connectorStyle ?? "straight");
            const selected = selectedIds.includes(c.id);
            const dash =
              c.style?.strokeStyle === "dashed"
                ? "6 4"
                : c.style?.strokeStyle === "dotted"
                  ? "2 4"
                  : undefined;
            return (
              <g key={c.id} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => { e.stopPropagation(); setSelectedIds([c.id]); }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={d}
                  fill="none"
                  stroke={selected ? "#5F55EE" : c.color || "#5F55EE"}
                  strokeWidth={selected ? 3 : c.style?.strokeWidth ?? 2}
                  strokeDasharray={dash}
                  markerEnd={c.style?.arrowEnd === false ? undefined : "url(#cu-arrow-end)"}
                  markerStart={c.style?.arrowStart ? "url(#cu-arrow-start)" : undefined}
                />
                {c.style?.connectorLabel ? (
                  <g transform={`translate(${pts.mx}, ${pts.my})`}>
                    <rect x={-36} y={-10} width={72} height={20} rx={6} fill="var(--cu-elevated)" stroke="var(--cu-border)" />
                    <text textAnchor="middle" dominantBaseline="central" fontSize={10} fill="var(--cu-text)">
                      {c.style.connectorLabel}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {freehands.map((f) => (
            <path
              key={f.id}
              d={buildFreehandPath(f.points)}
              fill="none"
              stroke={f.color || "#5F55EE"}
              strokeWidth={f.kind === "highlighter" ? 14 : f.style?.strokeWidth ?? 3}
              strokeOpacity={f.kind === "highlighter" ? 0.35 : 1}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-auto cursor-pointer"
              onPointerDown={(e) => {
                e.stopPropagation();
                if (tool === "eraser" && canEdit) {
                  commit(displayItems.filter((i) => i.id !== f.id));
                } else {
                  setSelectedIds([f.id]);
                }
              }}
            />
          ))}

          {draftStroke && draftStroke.length > 1 ? (
            <path
              d={buildFreehandPath(draftStroke)}
              fill="none"
              stroke={tool === "highlighter" ? "#FEF08A" : activePenColor}
              strokeWidth={tool === "highlighter" ? 14 : activePenWidth}
              strokeOpacity={tool === "highlighter" ? 0.4 : 1}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
        </svg>

        {/* Interactive Nodes */}
        {nodes.map((item) => {
          const selected = selectedIds.includes(item.id);
          const isEditing = editingId === item.id;
          const customSvg = renderShapeSvg(item);
          const linkedTask = item.embedKind === "task" && item.embedId ? taskMap.get(item.embedId) : null;
          const linkedDoc = item.embedKind === "doc" && item.embedId ? docMap.get(item.embedId) : null;
          const imgSrc = item.imageUrl || (item.imagePath ? signedUrls[item.imagePath] : "");
          const pinCount = item.kind === "comment_pin" ? comments.filter((c) => c.itemId === item.id && !c.resolvedAt).length : 0;

          const textStyle: React.CSSProperties = {
            fontWeight: item.style?.bold ? 700 : undefined,
            fontStyle: item.style?.italic ? "italic" : undefined,
            textDecoration: [item.style?.underline ? "underline" : "", item.style?.strike ? "line-through" : ""].filter(Boolean).join(" ") || undefined,
            fontSize: item.style?.fontSize ? `${item.style.fontSize}px` : undefined,
            color: item.style?.textColor || undefined,
            textAlign: item.style?.alignH ?? (item.kind === "sticky" || item.kind === "frame" ? "left" : "center"),
          };

          const formattedText =
            item.style?.listMode === "bullet" && item.textContent
              ? item.textContent
                  .split("\n")
                  .map((line) => (line.startsWith("• ") ? line : `• ${line}`))
                  .join("\n")
              : item.textContent;

          return (
            <div
              key={item.id}
              data-testid="wb-node"
              data-node-kind={item.kind}
              onPointerDown={(e) => startMoveNode(e, item)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (canEdit && !item.locked && item.kind !== "image" && item.kind !== "comment_pin") {
                  setEditingId(item.id);
                }
              }}
              style={{
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                zIndex: item.zIndex,
                opacity: item.style?.opacity ?? 1,
                transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                backgroundColor: customSvg
                  ? "transparent"
                  : item.kind === "frame"
                    ? "var(--cu-frame-surface)"
                    : item.kind === "text" || item.kind === "comment_pin"
                      ? "transparent"
                      : item.color,
                borderColor: customSvg ? "transparent" : selected ? "var(--cu-accent)" : item.style?.borderColor || "var(--cu-border-strong)",
              }}
              className={`pointer-events-auto absolute flex flex-col transition-shadow ${
                item.kind === "comment_pin"
                  ? "items-center justify-center"
                  : item.kind === "frame"
                    ? "rounded-xl border-2 border-dashed p-3"
                    : item.kind === "text"
                      ? `rounded border p-1.5 ${selected ? "border-cu-accent" : "border-transparent hover:border-cu-border"}`
                      : customSvg
                        ? "items-center justify-center p-3"
                        : `${shapeClipClass(item.kind)} border p-3 shadow-cu-2`
              } ${selected ? "ring-2 ring-cu-accent/50" : ""}`}
            >
              {customSvg}

              {/* Comment Pin */}
              {item.kind === "comment_pin" ? (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-cu-accent text-white shadow-cu-3">
                  <MessageSquare className="h-4 w-4" />
                  {pinCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white">
                      {pinCount}
                    </span>
                  ) : null}
                </div>
              ) : item.embedKind === "task" && item.embedId ? (
                /* Live Interactive ClickUp Task Card */
                <div className="relative z-10 flex h-full w-full flex-col justify-between text-left text-cu-text">
                  <div className="flex items-center justify-between gap-1">
                    <span className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cu-accent-text">
                      Task · {linkedTask?.status || "todo"}
                    </span>
                    <Link
                      href={`/t/${item.embedId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-cu-accent-text hover:underline"
                    >
                      Open <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs font-semibold text-slate-900">
                    {linkedTask?.name || item.textContent || "ClickUp Task"}
                  </div>
                  <div className="mt-auto flex items-center justify-between text-[10px] text-slate-500">
                    <span className="capitalize">{linkedTask?.priority || "normal"} priority</span>
                    {linkedTask?.dueDate ? <span>{linkedTask.dueDate.slice(0, 10)}</span> : null}
                  </div>
                </div>
              ) : item.embedKind === "doc" && item.embedId ? (
                /* Live Interactive ClickUp Doc Card */
                <div className="relative z-10 flex h-full w-full flex-col justify-between text-left">
                  <div className="flex items-center justify-between gap-1">
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                      ClickUp Doc
                    </span>
                    <Link
                      href={`/${workspaceId}/docs/${item.embedId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-cu-accent-text hover:underline"
                    >
                      Open <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs font-semibold text-slate-900">
                    {linkedDoc?.title || item.textContent || "Untitled Doc"}
                  </div>
                </div>
              ) : item.kind === "image" ? (
                imgSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imgSrc} alt={item.textContent || "Whiteboard image"} className="h-full w-full rounded object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-cu-text-muted">Loading image…</div>
                )
              ) : item.kind === "embed" ? (
                <div className="flex h-full w-full flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                    <span className="truncate">{item.style?.embedUrl || "Web Embed"}</span>
                    {item.style?.embedUrl ? (
                      <a href={item.style.embedUrl} target="_blank" rel="noreferrer" className="text-cu-accent-text">
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                  {item.style?.embedUrl && /^https:\/\//i.test(item.style.embedUrl) ? (
                    <iframe
                      src={item.style.embedUrl}
                      sandbox="allow-scripts allow-same-origin"
                      className="flex-1 rounded border border-cu-border"
                      title={item.textContent || "Embed"}
                    />
                  ) : (
                    <div className="flex flex-1 items-center justify-center text-xs text-slate-400">HTTPS URL required</div>
                  )}
                </div>
              ) : isEditing ? (
                <textarea
                  autoFocus
                  data-testid="wb-node-editor"
                  value={item.textContent}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setLiveItems(displayItems.map((i) => (i.id === item.id ? { ...i, textContent: nextVal } : i)));
                  }}
                  onBlur={() => {
                    const validated = validateWhiteboardItemInput(item);
                    setEditingId(null);
                    if (!validated.ok) {
                      onError(validated.error);
                      setLiveItems(null);
                      return;
                    }
                    commit(displayItems.map((i) => (i.id === item.id ? { ...i, textContent: validated.textContent } : i)));
                  }}
                  style={textStyle}
                  className="relative z-10 h-full w-full resize-none bg-transparent text-xs text-slate-900 focus:outline-none dark:text-inherit"
                />
              ) : (
                <div
                  style={textStyle}
                  className={`relative z-10 flex h-full w-full whitespace-pre-wrap break-words text-xs ${
                    item.kind === "frame"
                      ? "items-start justify-start font-semibold text-cu-text-secondary"
                      : item.kind === "text"
                        ? "items-center justify-start font-medium text-cu-text"
                        : "items-center justify-center text-slate-900"
                  }`}
                >
                  {formattedText}
                </div>
              )}

              {/* Selection Handles: 4 Corner Resize + Rotation + 4 Outer Blue Quick-Connect (+) Dots */}
              {selected && canEdit && !item.locked && item.kind !== "comment_pin" ? (
                <>
                  {(["nw", "ne", "sw", "se"] as const).map((handle) => (
                    <div
                      key={handle}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragState({
                          mode: "resize",
                          handle,
                          startX: e.clientX,
                          startY: e.clientY,
                          initialItems: new Map([[item.id, item]]),
                          initialViewport: viewport,
                        });
                      }}
                      className={`absolute h-2.5 w-2.5 rounded-full border border-cu-accent bg-white ${
                        handle === "nw"
                          ? "-left-1.5 -top-1.5 cursor-nwse-resize"
                          : handle === "ne"
                            ? "-right-1.5 -top-1.5 cursor-nesw-resize"
                            : handle === "sw"
                              ? "-bottom-1.5 -left-1.5 cursor-nesw-resize"
                              : "-bottom-1.5 -right-1.5 cursor-nwse-resize"
                      }`}
                    />
                  ))}

                  {/* Rotation Handle */}
                  <button
                    type="button"
                    title="Drag to rotate"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({
                        mode: "rotate",
                        startX: e.clientX,
                        startY: e.clientY,
                        initialItems: new Map([[item.id, item]]),
                        initialViewport: viewport,
                        center: { x: item.x + item.width / 2, y: item.y + item.height / 2 },
                      });
                    }}
                    className="absolute -top-7 left-1/2 flex h-5 w-5 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-cu-border bg-cu-elevated text-cu-text-secondary shadow-sm hover:text-cu-accent-text"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>

                  {/* 4 Outer Blue Quick-Connect (+) Dots */}
                  {item.kind !== "frame" ? (
                    (["top", "right", "bottom", "left"] as const).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        data-testid={`wb-quick-connect-${dir}`}
                        title={`Quick connect & add ${dir}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickConnect(item, dir);
                        }}
                        className={`group/dot absolute flex h-4 w-4 items-center justify-center rounded-full bg-blue-500 text-white shadow transition-transform hover:scale-125 ${
                          dir === "top"
                            ? "-top-5 left-1/2 -translate-x-1/2"
                            : dir === "right"
                              ? "-right-5 top-1/2 -translate-y-1/2"
                              : dir === "bottom"
                                ? "-bottom-5 left-1/2 -translate-x-1/2"
                                : "-left-5 top-1/2 -translate-y-1/2"
                        }`}
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    ))
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}

        {/* Remote Multiplayer Cursors + Live Cursor Chat Speech Bubbles */}
        {remoteCursors.map((cursor) => (
          <div
            key={cursor.userId}
            data-testid="wb-remote-cursor"
            style={{ left: cursor.x, top: cursor.y }}
            className="pointer-events-none absolute z-50 transition-transform duration-75"
          >
            <div className="h-3 w-3 -translate-x-0.5 -translate-y-0.5 rounded-full border-2 border-white shadow" style={{ backgroundColor: cursor.color }} />
            <div className="mt-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow" style={{ backgroundColor: cursor.color }}>
              {cursor.name}
            </div>
            {cursor.chatText ? (
              <div className="mt-1 max-w-[180px] rounded-lg rounded-tl-none border border-cu-border bg-cu-elevated px-2.5 py-1 text-[11px] text-cu-text shadow-cu-3">
                {cursor.chatText}
              </div>
            ) : null}
          </div>
        ))}

        {/* Local Cursor Chat Input (/) */}
        {cursorChatActive ? (
          <div
            style={{ left: localCursor.x + 14, top: localCursor.y + 14 }}
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute z-50 rounded-xl rounded-tl-none border border-cu-accent bg-cu-elevated px-2.5 py-1.5 shadow-cu-4"
          >
            <input
              autoFocus
              value={cursorChatDraft}
              onChange={(e) => {
                setCursorChatDraft(e.target.value);
                onCursorChat?.(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  setCursorChatActive(false);
                  if (e.key === "Escape") onCursorChat?.("");
                }
              }}
              placeholder="Say something…"
              className="w-40 bg-transparent text-xs text-cu-text focus:outline-none"
            />
          </div>
        ) : null}
      </div>

      {/* Bottom-Center ClickUp 4.0 Floating Pill Dock */}
      {presentingIndex === null ? (
        <div
          data-testid="wb-tool-dock"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-1/2 z-30 flex max-w-[94vw] -translate-x-1/2 items-center gap-1 rounded-2xl border border-cu-border bg-cu-elevated px-2 py-1.5 shadow-cu-4"
        >
          <DockBtn active={tool === "select"} title="Select (V)" testId="wb-tool-select" onClick={() => { setTool("select"); setOpenFlyout(null); }}>
            <MousePointer2 className="h-4 w-4" />
          </DockBtn>
          <DockBtn active={tool === "pan"} title="Hand / Pan (H)" testId="wb-tool-pan" onClick={() => { setTool("pan"); setOpenFlyout(null); }}>
            <Hand className="h-4 w-4" />
          </DockBtn>

          <span className="mx-0.5 h-5 w-px bg-cu-border" />

          {/* Shapes (S) Flyout */}
          <div className="relative">
            <DockBtn
              active={tool === "shape"}
              title="Shapes (S)"
              testId="wb-tool-rect"
              onClick={() => {
                setTool("shape");
                setOpenFlyout(openFlyout === "shapes" ? null : "shapes");
              }}
            >
              <Shapes className="h-4 w-4" />
            </DockBtn>
            {openFlyout === "shapes" ? (
              <div className="absolute bottom-12 left-1/2 z-40 grid w-64 -translate-x-1/2 grid-cols-2 gap-1 rounded-xl border border-cu-border bg-cu-elevated p-2 shadow-cu-5">
                {SHAPE_CATALOG.map((sh) => (
                  <button
                    key={sh.kind}
                    type="button"
                    data-testid={`wb-shape-${sh.kind}`}
                    onClick={() => {
                      setActiveShape(sh.kind);
                      setTool("shape");
                      setOpenFlyout(null);
                    }}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                      activeShape === sh.kind ? "bg-cu-accent-soft font-semibold text-cu-accent-text" : "text-cu-text hover:bg-cu-hover"
                    }`}
                  >
                    <Square className="h-3.5 w-3.5 shrink-0" />
                    {sh.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Sticky Notes (N) Flyout */}
          <div className="relative">
            <DockBtn
              active={tool === "sticky"}
              title="Sticky Note (N)"
              testId="wb-tool-sticky"
              onClick={() => {
                setTool("sticky");
                setOpenFlyout(openFlyout === "sticky" ? null : "sticky");
              }}
            >
              <StickyNote className="h-4 w-4" />
            </DockBtn>
            {openFlyout === "sticky" ? (
              <div className="absolute bottom-12 left-1/2 z-40 w-52 -translate-x-1/2 rounded-xl border border-cu-border bg-cu-elevated p-2.5 shadow-cu-5">
                <div className="mb-2 flex gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setStickyWide(false)}
                    className={`flex-1 rounded py-1 ${!stickyWide ? "bg-cu-accent text-white" : "border border-cu-border text-cu-text"}`}
                  >
                    Square
                  </button>
                  <button
                    type="button"
                    onClick={() => setStickyWide(true)}
                    className={`flex-1 rounded py-1 ${stickyWide ? "bg-cu-accent text-white" : "border border-cu-border text-cu-text"}`}
                  >
                    Wide
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {STICKY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setActiveStickyColor(c);
                        setTool("sticky");
                        setOpenFlyout(null);
                      }}
                      className={`h-7 rounded-md border ${activeStickyColor === c ? "border-cu-accent ring-1 ring-cu-accent" : "border-cu-border"}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Arrow / Connector (A/L) */}
          <DockBtn
            active={tool === "connector"}
            title="Smart Arrow / Connector (A)"
            testId="wb-tool-connector"
            onClick={() => {
              setTool("connector");
              setConnectFromId(null);
              setOpenFlyout(null);
            }}
          >
            <ArrowRight className="h-4 w-4" />
          </DockBtn>

          {/* Draw (D) Flyout */}
          <div className="relative">
            <DockBtn
              active={tool === "freehand" || tool === "highlighter" || tool === "eraser"}
              title="Draw / Highlighter / Eraser (D)"
              testId="wb-tool-freehand"
              onClick={() => {
                setTool("freehand");
                setOpenFlyout(openFlyout === "draw" ? null : "draw");
              }}
            >
              <Pen className="h-4 w-4" />
            </DockBtn>
            {openFlyout === "draw" ? (
              <div className="absolute bottom-12 left-1/2 z-40 w-48 -translate-x-1/2 space-y-2 rounded-xl border border-cu-border bg-cu-elevated p-2.5 text-xs shadow-cu-5">
                <div className="flex gap-1">
                  <button type="button" onClick={() => setTool("freehand")} className={`flex-1 rounded py-1 ${tool === "freehand" ? "bg-cu-accent text-white" : "hover:bg-cu-hover"}`}>
                    <Pen className="mx-auto h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => setTool("highlighter")} className={`flex-1 rounded py-1 ${tool === "highlighter" ? "bg-cu-accent text-white" : "hover:bg-cu-hover"}`}>
                    <Highlighter className="mx-auto h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => setTool("eraser")} className={`flex-1 rounded py-1 ${tool === "eraser" ? "bg-cu-accent text-white" : "hover:bg-cu-hover"}`}>
                    <Eraser className="mx-auto h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1">
                  {["#5F55EE", "#1F2024", "#EF4444", "#10B981", "#F59E0B"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setActivePenColor(c)}
                      className={`h-5 w-5 rounded-full border ${activePenColor === c ? "ring-2 ring-cu-accent" : "border-cu-border"}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={activePenWidth}
                  onChange={(e) => setActivePenWidth(Number(e.target.value))}
                  className="w-full accent-cu-accent"
                />
              </div>
            ) : null}
          </div>

          <DockBtn active={tool === "text"} title="Text (T)" testId="wb-tool-text" onClick={() => { setTool("text"); setOpenFlyout(null); }}>
            <Type className="h-4 w-4" />
          </DockBtn>

          {/* Frame (F) Flyout */}
          <div className="relative">
            <DockBtn
              active={tool === "frame"}
              title="Frame (F)"
              testId="wb-tool-frame"
              onClick={() => {
                setTool("frame");
                setOpenFlyout(openFlyout === "frame" ? null : "frame");
              }}
            >
              <Frame className="h-4 w-4" />
            </DockBtn>
            {openFlyout === "frame" ? (
              <div className="absolute bottom-12 left-1/2 z-40 w-36 -translate-x-1/2 space-y-1 rounded-xl border border-cu-border bg-cu-elevated p-1.5 text-xs shadow-cu-5">
                {(["16:9", "4:3", "custom"] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => {
                      setActiveFrameRatio(ratio);
                      setTool("frame");
                      setOpenFlyout(null);
                    }}
                    className={`w-full rounded px-2 py-1 text-left ${activeFrameRatio === ratio ? "bg-cu-accent-soft font-semibold text-cu-accent-text" : "hover:bg-cu-hover"}`}
                  >
                    Frame ({ratio})
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* ClickUp Cards (Shift+T) */}
          <DockBtn
            active={cardsModalOpen}
            title="ClickUp Task & Doc Cards (Shift+T)"
            testId="wb-tool-cards"
            onClick={() => {
              setOpenFlyout(null);
              setCardsModalOpen(true);
            }}
          >
            <Layers className="h-4 w-4" />
          </DockBtn>

          {/* More Tools (+) Flyout */}
          <div className="relative">
            <DockBtn
              active={openFlyout === "more"}
              title="More Tools (+)"
              testId="wb-tool-more"
              onClick={() => setOpenFlyout(openFlyout === "more" ? null : "more")}
            >
              <Plus className="h-4 w-4" />
            </DockBtn>
            {openFlyout === "more" ? (
              <div className="absolute bottom-12 right-0 z-40 w-56 space-y-0.5 rounded-xl border border-cu-border bg-cu-elevated p-1.5 text-xs shadow-cu-5">
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    setAiModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Wand2 className="h-3.5 w-3.5 text-cu-accent-text" /> AI Diagram Generator
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    const tplItems = buildTemplateItems("flowchart", boardId, undefined, { x: 80, y: 80 });
                    commit([...displayItems, ...tplItems]);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" /> Insert Flowchart Template
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Upload className="h-3.5 w-3.5" /> Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    setEmbedModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Globe className="h-3.5 w-3.5" /> Embed Website URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    setTool("comment_pin");
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Comment Pin (C)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    addNodeAt("mindmap", (260 - viewport.x) / viewport.zoom, (200 - viewport.y) / viewport.zoom);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
                >
                  <Network className="h-3.5 w-3.5" /> Mind Map Node
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Bottom-Right Collapsible Minimap & Zoom Controls */}
      {presentingIndex === null ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-4 right-4 z-30 flex flex-col items-end gap-2"
        >
          {minimapOpen ? (
            <div
              data-testid="wb-minimap"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const rx = (e.clientX - r.left) / r.width;
                const ry = (e.clientY - r.top) / r.height;
                setViewport((v) => ({ ...v, x: Math.round(-rx * 1200 + 300), y: Math.round(-ry * 800 + 200) }));
              }}
              className="relative h-28 w-44 cursor-pointer overflow-hidden rounded-xl border border-cu-border bg-cu-elevated/95 p-1 shadow-cu-4"
            >
              {nodes.map((n) => (
                <span
                  key={n.id}
                  style={{
                    left: `${Math.max(2, Math.min(92, (n.x / 1600) * 100))}%`,
                    top: `${Math.max(2, Math.min(88, (n.y / 1000) * 100))}%`,
                    width: `${Math.max(4, Math.min(30, (n.width / 1600) * 100))}%`,
                    height: `${Math.max(4, Math.min(30, (n.height / 1000) * 100))}%`,
                    backgroundColor: n.kind === "frame" ? "var(--cu-border-strong)" : n.color || "#5F55EE",
                  }}
                  className="absolute rounded-[2px] opacity-85"
                />
              ))}
            </div>
          ) : null}

          <div className="flex items-center gap-0.5 rounded-xl border border-cu-border bg-cu-elevated px-1.5 py-1 text-xs shadow-cu-3">
            <button
              type="button"
              title="Toggle Minimap"
              onClick={() => setMinimapOpen((v) => !v)}
              className={`rounded p-1 ${minimapOpen ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"}`}
            >
              <MapIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Zoom Out"
              onClick={() => setViewport((v) => ({ ...v, zoom: Math.max(0.25, Math.round((v.zoom - 0.1) * 100) / 100) }))}
              className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenFlyout(openFlyout === "zoom" ? null : "zoom")}
                className="min-w-[44px] rounded px-1.5 py-0.5 text-center font-medium text-cu-text hover:bg-cu-hover"
              >
                {Math.round(viewport.zoom * 100)}%
              </button>
              {openFlyout === "zoom" ? (
                <div className="absolute bottom-9 right-0 z-40 w-36 rounded-lg border border-cu-border bg-cu-elevated p-1 text-xs shadow-cu-4">
                  {[0.5, 1, 2].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => {
                        setViewport((v) => ({ ...v, zoom: z }));
                        setOpenFlyout(null);
                      }}
                      className="block w-full rounded px-2 py-1 text-left hover:bg-cu-hover"
                    >
                      Zoom {Math.round(z * 100)}%
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      fitToScreen();
                      setOpenFlyout(null);
                    }}
                    className="block w-full rounded px-2 py-1 text-left hover:bg-cu-hover"
                  >
                    Fit to Screen
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              title="Zoom In"
              onClick={() => setViewport((v) => ({ ...v, zoom: Math.min(3, Math.round((v.zoom + 0.1) * 100) / 100) }))}
              className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Keyboard Shortcuts (?)"
              onClick={() => setShortcutsOpen(true)}
              className="rounded p-1 text-cu-text-secondary hover:bg-cu-hover"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Right-Click Canvas Context Menu */}
      {ctxMenu ? (
        <div
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 260) }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 rounded-xl border border-cu-border bg-cu-elevated p-1 text-xs shadow-cu-5"
        >
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              setCursorChatActive(true);
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-1.5 hover:bg-cu-hover"
          >
            <span>Cursor Chat</span>
            <kbd className="text-[10px] text-cu-text-muted">/</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              addNodeAt("sticky", ctxMenu.canvasX, ctxMenu.canvasY);
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-1.5 hover:bg-cu-hover"
          >
            <span>Add Sticky Here</span>
            <kbd className="text-[10px] text-cu-text-muted">N</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              setSelectedIds(displayItems.filter((i) => i.kind !== "connector").map((i) => i.id));
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-1.5 hover:bg-cu-hover"
          >
            <span>Select All</span>
            <kbd className="text-[10px] text-cu-text-muted">Ctrl+A</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              fitToScreen();
            }}
            className="block w-full rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
          >
            Fit to Screen
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              void handleExportPng();
            }}
            className="block w-full rounded px-2.5 py-1.5 text-left hover:bg-cu-hover"
          >
            Export Canvas PNG
          </button>
        </div>
      ) : null}

      {/* ClickUp Cards Modal (Tasks & Docs Tabs) */}
      {cardsModalOpen ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cu-text">Insert ClickUp Card</h3>
              <button type="button" onClick={() => setCardsModalOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-2.5 flex gap-1 rounded-lg border border-cu-border bg-cu-surface p-0.5">
              <button
                type="button"
                onClick={() => setCardsTab("tasks")}
                className={`flex-1 rounded-md py-1 font-medium ${cardsTab === "tasks" ? "bg-cu-accent text-white" : "text-cu-text-secondary"}`}
              >
                Tasks ({embedTasks.length})
              </button>
              <button
                type="button"
                onClick={() => setCardsTab("docs")}
                className={`flex-1 rounded-md py-1 font-medium ${cardsTab === "docs" ? "bg-cu-accent text-white" : "text-cu-text-secondary"}`}
              >
                Docs ({embedDocs.length})
              </button>
            </div>
            <input
              value={cardsSearch}
              onChange={(e) => setCardsSearch(e.target.value)}
              placeholder={`Search ${cardsTab} by name or ID…`}
              className="mb-2.5 h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
            <div className="max-h-64 divide-y divide-cu-border overflow-y-auto rounded-lg border border-cu-border">
              {cardsTab === "tasks"
                ? filteredModalTasks.slice(0, 25).map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => {
                        addNodeAt("rounded_rect", (240 - viewport.x) / viewport.zoom, (180 - viewport.y) / viewport.zoom, {
                          width: 240,
                          height: 110,
                          color: "#FFFFFF",
                          textContent: task.name,
                          embedKind: "task",
                          embedId: task.id,
                        });
                        setCardsModalOpen(false);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-cu-hover"
                    >
                      <span className="truncate font-medium text-cu-text">{task.name}</span>
                      <span className="ml-2 shrink-0 rounded bg-cu-hover px-1.5 py-0.5 text-[10px] capitalize text-cu-text-muted">
                        {task.status || "todo"}
                      </span>
                    </button>
                  ))
                : filteredModalDocs.slice(0, 25).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        addNodeAt("rounded_rect", (240 - viewport.x) / viewport.zoom, (180 - viewport.y) / viewport.zoom, {
                          width: 240,
                          height: 96,
                          color: "#FFFFFF",
                          textContent: doc.title,
                          embedKind: "doc",
                          embedId: doc.id,
                        });
                        setCardsModalOpen(false);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-cu-hover"
                    >
                      <span className="truncate font-medium text-cu-text">{doc.title}</span>
                      <span className="ml-2 shrink-0 text-[10px] text-emerald-600">Doc</span>
                    </button>
                  ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Convert to Task Modal */}
      {convertItem ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            data-testid="wb-convert-modal"
            className="w-full max-w-md space-y-3 rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!onConvertNodeToTask) return;
              void onConvertNodeToTask(convertItem, {
                title: convertTitle.trim() || "Whiteboard task",
                details: convertDetails,
                listId: convertListId,
                status: convertStatus,
                priority: convertPriority,
                assigneeId: convertAssignee || undefined,
              })
                .then((created) => {
                  commit(
                    displayItems.map((i) =>
                      i.id === convertItem.id
                        ? {
                            ...i,
                            kind: "rounded_rect",
                            width: Math.max(220, i.width),
                            height: Math.max(105, i.height),
                            color: "#FFFFFF",
                            textContent: created.name,
                            embedKind: "task",
                            embedId: created.id,
                          }
                        : i
                    )
                  );
                  setConvertItem(null);
                })
                .catch((c) => onError(c instanceof Error ? c.message : "Could not convert to task."));
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cu-text">Convert to ClickUp Task</h3>
              <button type="button" onClick={() => setConvertItem(null)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Target List *</label>
              <select
                required
                value={convertListId}
                onChange={(e) => setConvertListId(e.target.value)}
                className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                {workspaceLists.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Task Title *</label>
              <input
                required
                data-testid="wb-convert-title"
                value={convertTitle}
                onChange={(e) => setConvertTitle(e.target.value)}
                className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-cu-text-muted">Description</label>
              <textarea
                rows={2}
                value={convertDetails}
                onChange={(e) => setConvertDetails(e.target.value)}
                className="w-full rounded-md border border-cu-border bg-cu-page p-2 text-xs text-cu-text"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={convertStatus} onChange={(e) => setConvertStatus(e.target.value)} className="h-8 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text">
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="completed">Completed</option>
              </select>
              <select value={convertPriority} onChange={(e) => setConvertPriority(e.target.value)} className="h-8 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text">
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
              <select value={convertAssignee} onChange={(e) => setConvertAssignee(e.target.value)} className="h-8 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text">
                <option value="">Assignee</option>
                {workspacePeople.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setConvertItem(null)} className="h-8 rounded-md border border-cu-border px-3 text-xs text-cu-text">
                Cancel
              </button>
              <button type="submit" data-testid="wb-convert-submit" className="h-8 rounded-md bg-cu-accent px-3.5 text-xs font-semibold text-white hover:bg-cu-accent-hover">
                Convert in place
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* AI Diagram Generator Modal */}
      {aiModalOpen ? (
        <div onPointerDown={(e) => e.stopPropagation()} className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-cu-text">
                <Wand2 className="h-4 w-4 text-cu-accent-text" /> ClickUp Brain AI Diagram Generator
              </h3>
              <button type="button" onClick={() => setAiModalOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Describe a workflow, architecture, or onboarding flow to generate editable shapes & connectors…"
              className="w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAiModalOpen(false)} className="h-8 rounded-md border border-cu-border px-3 text-xs">
                Cancel
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void runAiDiagram()}
                className="h-8 rounded-md bg-cu-accent px-3.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-60"
              >
                {aiBusy ? "Generating…" : "Generate Flowchart"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Embed URL Modal */}
      {embedModalOpen ? (
        <div onPointerDown={(e) => e.stopPropagation()} className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            className="w-full max-w-sm space-y-3 rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^https:\/\//i.test(embedUrlDraft.trim())) {
                onError("Embed URL must start with https://");
                return;
              }
              addNodeAt("embed", (240 - viewport.x) / viewport.zoom, (180 - viewport.y) / viewport.zoom, {
                style: { embedUrl: embedUrlDraft.trim() },
                textContent: embedUrlDraft.trim(),
              });
              setEmbedUrlDraft("");
              setEmbedModalOpen(false);
            }}
          >
            <h3 className="text-sm font-semibold text-cu-text">Embed Website Card</h3>
            <input
              type="url"
              required
              value={embedUrlDraft}
              onChange={(e) => setEmbedUrlDraft(e.target.value)}
              placeholder="https://example.com"
              className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEmbedModalOpen(false)} className="h-8 rounded-md border border-cu-border px-3">Cancel</button>
              <button type="submit" className="h-8 rounded-md bg-cu-accent px-3 font-semibold text-white">Insert Embed</button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Comment Pin Thread Drawer */}
      {commentDrawerItemId ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute right-4 top-14 z-40 w-72 rounded-xl border border-cu-border bg-cu-elevated p-3 text-xs shadow-cu-5"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-cu-text">Canvas Comment Thread</span>
            <button type="button" onClick={() => setCommentDrawerItemId(null)} className="text-cu-text-muted hover:text-cu-text">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {itemComments.length === 0 ? (
              <p className="text-cu-text-muted">No comments on this pin yet.</p>
            ) : (
              itemComments.map((c) => (
                <div key={c.id} className={`rounded-lg border border-cu-border p-2 ${c.resolvedAt ? "opacity-60" : "bg-cu-page"}`}>
                  <p className="text-cu-text">{c.body}</p>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-cu-text-muted">
                    <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
                    {onResolveComment ? (
                      <button
                        type="button"
                        onClick={() => void onResolveComment(c.id, !c.resolvedAt)}
                        className="text-cu-accent-text hover:underline"
                      >
                        {c.resolvedAt ? "Reopen" : "Resolve"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
          {onAddComment ? (
            <form
              className="mt-2 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!commentDraft.trim()) return;
                void onAddComment(commentDrawerItemId, commentDraft.trim()).then(() => setCommentDraft(""));
              }}
            >
              <input
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Write a comment or @mention…"
                className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              />
              <button type="submit" className="h-7 rounded bg-cu-accent px-2.5 font-semibold text-white">
                Send
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen ? (
        <div onPointerDown={(e) => e.stopPropagation()} className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-cu-border bg-cu-elevated p-4 text-xs shadow-cu-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cu-text">Whiteboard Shortcuts</h3>
              <button type="button" onClick={() => setShortcutsOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-cu-text-secondary">
              {[
                ["Select", "V"],
                ["Hand / Pan", "H"],
                ["Shapes", "S"],
                ["Sticky Note", "N"],
                ["Arrow / Connector", "A / L"],
                ["Draw", "D"],
                ["Text", "T"],
                ["Frame", "F"],
                ["Comment Pin", "C"],
                ["ClickUp Cards", "Shift+T"],
                ["Cursor Chat", "/"],
                ["Duplicate", "Ctrl+D"],
                ["Undo / Redo", "Ctrl+Z / Y"],
                ["Delete", "Del"],
              ].map(([label, key]) => (
                <div key={label} className="flex items-center justify-between rounded bg-cu-page px-2 py-1">
                  <span>{label}</span>
                  <kbd className="rounded border border-cu-border px-1.5 py-0.5 text-[10px] font-semibold text-cu-text">{key}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DockBtn({
  active,
  title,
  testId,
  onClick,
  children,
}: {
  active?: boolean;
  title: string;
  testId?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
        active
          ? "bg-cu-accent text-white shadow-sm"
          : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
      }`}
    >
      {children}
    </button>
  );
}
