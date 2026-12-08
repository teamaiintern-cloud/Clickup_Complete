import { containsBlockedMarkup, stripBlockedMarkup } from "@/lib/docs/blocks";

export type WhiteboardShapeKind =
  | "rect"
  | "rounded_rect"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "pill"
  | "star"
  | "parallelogram"
  | "cylinder"
  | "callout";

export type WhiteboardItemKind =
  | WhiteboardShapeKind
  | "sticky"
  | "freehand"
  | "highlighter"
  | "text"
  | "frame"
  | "image"
  | "connector"
  | "embed"
  | "comment_pin"
  | "mindmap";

export const SHAPE_CATALOG: Array<{ kind: WhiteboardShapeKind; label: string }> = [
  { kind: "rect", label: "Rectangle" },
  { kind: "rounded_rect", label: "Rounded" },
  { kind: "ellipse", label: "Circle" },
  { kind: "diamond", label: "Diamond" },
  { kind: "triangle", label: "Triangle" },
  { kind: "pill", label: "Pill" },
  { kind: "star", label: "Star" },
  { kind: "parallelogram", label: "Parallelogram" },
  { kind: "cylinder", label: "Database" },
  { kind: "callout", label: "Callout" },
];

export type WhiteboardPoint = { x: number; y: number };

export type WhiteboardViewport = {
  x: number;
  y: number;
  zoom: number;
};

export type WhiteboardItemStyle = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  listMode?: "none" | "bullet" | "number";
  fontSize?: number;
  textColor?: string;
  alignH?: "left" | "center" | "right";
  alignV?: "top" | "middle" | "bottom";
  linkUrl?: string;
  borderColor?: string;
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  opacity?: number;
  connectorStyle?: "straight" | "elbow" | "curved";
  arrowStart?: boolean;
  arrowEnd?: boolean;
  connectorLabel?: string;
  authorName?: string;
  embedUrl?: string;
  frameRatio?: "16:9" | "4:3" | "custom";
};

export type WhiteboardItem = {
  id: string;
  whiteboardId: string;
  kind: WhiteboardItemKind;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  groupId: string | null;
  textContent: string;
  color: string;
  points: WhiteboardPoint[];
  fromItemId: string | null;
  toItemId: string | null;
  imagePath: string | null;
  imageUrl: string | null;
  frameOrder: number;
  rotation?: number;
  locked?: boolean;
  embedKind?: "task" | "doc" | null;
  embedId?: string | null;
  style?: WhiteboardItemStyle;
};

export type WhiteboardTemplateId =
  | "flowchart"
  | "sprint_planning"
  | "retrospective"
  | "eisenhower"
  | "impact_effort"
  | "user_story_map"
  | "org_chart"
  | "mind_map"
  | "brainstorm";

export const WHITEBOARD_TEMPLATES: {
  id: WhiteboardTemplateId;
  title: string;
  category: string;
  description: string;
  accent: string;
}[] = [
  {
    id: "flowchart",
    title: "Flowchart / Process Map",
    category: "Diagram",
    description: "Decision diamond, process steps, and smart directional connectors.",
    accent: "#5F55EE",
  },
  {
    id: "sprint_planning",
    title: "Sprint Planning",
    category: "Agile",
    description: "Goals, Backlog, Committed, and Risks frames ready for story stickies.",
    accent: "#0EA5E9",
  },
  {
    id: "retrospective",
    title: "Retrospective",
    category: "Agile",
    description: "Went Well, To Improve, and Action Items frames with team stickies.",
    accent: "#10B981",
  },
  {
    id: "eisenhower",
    title: "Eisenhower Matrix",
    category: "Strategy",
    description: "4-quadrant Urgent vs. Important prioritization matrix.",
    accent: "#F59E0B",
  },
  {
    id: "impact_effort",
    title: "Impact Effort Matrix",
    category: "Strategy",
    description: "Quick Wins, Big Bets, Fill-Ins, and Avoid quadrants.",
    accent: "#EC4899",
  },
  {
    id: "user_story_map",
    title: "User Story Mapping",
    category: "Product",
    description: "User journey backbone with Release 1 & Release 2 vertical slices.",
    accent: "#8B5CF6",
  },
  {
    id: "org_chart",
    title: "Org Chart",
    category: "Team",
    description: "Hierarchical leadership and squad structure with elbow connectors.",
    accent: "#14B8A6",
  },
  {
    id: "mind_map",
    title: "Mind Map",
    category: "Ideation",
    description: "Central topic node branching into connected sub-ideas.",
    accent: "#E8741A",
  },
];

export const STICKY_COLORS = [
  "#FEF08A", // Warm Yellow
  "#FDE68A", // Amber
  "#BAE6FD", // Sky
  "#C7D2FE", // Indigo Tint
  "#BBF7D0", // Mint
  "#FBCFE8", // Rose
  "#FED7AA", // Peach
  "#E9D5FF", // Lavender
] as const;

export const SHAPE_COLORS = [
  "#FFFFFF",
  "#EEEDFD",
  "#E0F2FE",
  "#DCFCE7",
  "#FEF3C7",
  "#FCE7F3",
  "#F3F4F6",
  "#1F2024",
] as const;

export function isShapeKind(kind: WhiteboardItemKind): kind is WhiteboardShapeKind {
  return SHAPE_CATALOG.some((s) => s.kind === kind);
}

/** Strips blocked script/iframe markup and inline event handlers. */
export function sanitizeWhiteboardText(value: string): string {
  const cleaned = stripBlockedMarkup(String(value ?? ""))
    .replace(/\son[a-zA-Z0-9]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "");
  return cleaned;
}

/** Rejects dangerous schemes like javascript:, data:, or vbscript:. */
export function sanitizeImageUrl(raw: string): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  if (/^(javascript|vbscript|data|file)\s*:/i.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateWhiteboardItemInput(item: Partial<WhiteboardItem>):
  | {
      ok: true;
      textContent: string;
      imageUrl: string | null;
    }
  | {
      ok: false;
      error: string;
    } {
  const rawText = String(item.textContent ?? "");
  if (containsBlockedMarkup(rawText) || /(javascript|vbscript)\s*:/i.test(rawText)) {
    return { ok: false, error: "Script, iframe, and javascript: content are not allowed." };
  }
  const rawUrl = item.imageUrl === undefined || item.imageUrl === null ? "" : String(item.imageUrl).trim();
  if (rawUrl) {
    const safeUrl = sanitizeImageUrl(rawUrl);
    if (!safeUrl) {
      return { ok: false, error: "Image URL must start with https:// or http:// (javascript: is blocked)." };
    }
    return { ok: true, textContent: sanitizeWhiteboardText(rawText), imageUrl: safeUrl };
  }
  return { ok: true, textContent: sanitizeWhiteboardText(rawText), imageUrl: null };
}

export function buildTemplateItems(
  templateId: WhiteboardTemplateId,
  whiteboardId: string,
  makeId: () => string = () => crypto.randomUUID(),
  offset: { x?: number; y?: number } = {}
): WhiteboardItem[] {
  const ox = offset.x ?? 0;
  const oy = offset.y ?? 0;
  const base = (partial: Partial<WhiteboardItem> & { kind: WhiteboardItemKind }): WhiteboardItem => ({
    id: makeId(),
    whiteboardId,
    kind: partial.kind,
    x: (partial.x ?? 80) + ox,
    y: (partial.y ?? 80) + oy,
    width: partial.width ?? 180,
    height: partial.height ?? 120,
    zIndex: partial.zIndex ?? 1,
    groupId: partial.groupId ?? null,
    textContent: partial.textContent ?? "",
    color: partial.color ?? "#FFFFFF",
    points: partial.points ?? [],
    fromItemId: partial.fromItemId ?? null,
    toItemId: partial.toItemId ?? null,
    imagePath: partial.imagePath ?? null,
    imageUrl: partial.imageUrl ?? null,
    frameOrder: partial.frameOrder ?? 0,
    rotation: partial.rotation ?? 0,
    locked: partial.locked ?? false,
    style: partial.style ?? {},
  });

  if (templateId === "flowchart") {
    const frame = base({ kind: "frame", x: 40, y: 40, width: 920, height: 380, zIndex: 0, textContent: "Workflow Overview", color: "#F7F8F9", frameOrder: 1 });
    const start = base({ kind: "pill", x: 80, y: 170, width: 140, height: 70, zIndex: 1, textContent: "Start Trigger", color: "#EEEDFD" });
    const review = base({ kind: "diamond", x: 300, y: 150, width: 150, height: 110, zIndex: 2, textContent: "Approved?", color: "#FEF3C7" });
    const build = base({ kind: "rounded_rect", x: 540, y: 165, width: 160, height: 80, zIndex: 3, textContent: "Build & Verify", color: "#E0F2FE" });
    const ship = base({ kind: "pill", x: 770, y: 170, width: 140, height: 70, zIndex: 4, textContent: "Ship Release", color: "#DCFCE7" });
    const c1 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 5, fromItemId: start.id, toItemId: review.id, color: "#5F55EE", style: { connectorStyle: "straight", arrowEnd: true } });
    const c2 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 6, fromItemId: review.id, toItemId: build.id, color: "#10B981", style: { connectorStyle: "straight", arrowEnd: true, connectorLabel: "Yes" } });
    const c3 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 7, fromItemId: build.id, toItemId: ship.id, color: "#5F55EE", style: { connectorStyle: "straight", arrowEnd: true } });
    return [frame, start, review, build, ship, c1, c2, c3];
  }

  if (templateId === "sprint_planning") {
    return [
      base({ kind: "frame", x: 40, y: 40, width: 280, height: 400, zIndex: 0, textContent: "Sprint Goal", color: "#F7F8F9", frameOrder: 1 }),
      base({ kind: "frame", x: 340, y: 40, width: 280, height: 400, zIndex: 0, textContent: "Committed Stories", color: "#F7F8F9", frameOrder: 2 }),
      base({ kind: "frame", x: 640, y: 40, width: 280, height: 400, zIndex: 0, textContent: "Dependencies & Risks", color: "#F7F8F9", frameOrder: 3 }),
      base({ kind: "sticky", x: 75, y: 110, width: 210, height: 120, zIndex: 2, textContent: "Launch ClickUp 4.0 Whiteboards & Dashboards", color: "#C7D2FE" }),
      base({ kind: "sticky", x: 375, y: 110, width: 210, height: 110, zIndex: 3, textContent: "Implement smart magnetic connectors (5 pts)", color: "#BAE6FD" }),
      base({ kind: "sticky", x: 375, y: 245, width: 210, height: 110, zIndex: 4, textContent: "Mixed AND/OR Dashboard Filters (3 pts)", color: "#BBF7D0" }),
      base({ kind: "sticky", x: 675, y: 110, width: 210, height: 110, zIndex: 5, textContent: "Verify bundle stays < 1024MB heap", color: "#FEF08A" }),
    ];
  }

  if (templateId === "retrospective") {
    return [
      base({ kind: "frame", x: 40, y: 40, width: 280, height: 380, zIndex: 0, textContent: "Went Well", color: "#F7F8F9", frameOrder: 1 }),
      base({ kind: "frame", x: 350, y: 40, width: 280, height: 380, zIndex: 0, textContent: "To Improve", color: "#F7F8F9", frameOrder: 2 }),
      base({ kind: "frame", x: 660, y: 40, width: 280, height: 380, zIndex: 0, textContent: "Action Items", color: "#F7F8F9", frameOrder: 3 }),
      base({ kind: "sticky", x: 80, y: 110, width: 200, height: 120, zIndex: 2, textContent: "Smooth sprint release", color: "#BBF7D0" }),
      base({ kind: "sticky", x: 390, y: 110, width: 200, height: 120, zIndex: 3, textContent: "Earlier QA handoff", color: "#FEF08A" }),
      base({ kind: "sticky", x: 700, y: 110, width: 200, height: 120, zIndex: 4, textContent: "Automate smoke check", color: "#C7D2FE" }),
    ];
  }

  if (templateId === "eisenhower") {
    return [
      base({ kind: "frame", x: 40, y: 40, width: 340, height: 260, zIndex: 0, textContent: "Do First (Urgent & Important)", color: "#FEF2F2", frameOrder: 1 }),
      base({ kind: "frame", x: 400, y: 40, width: 340, height: 260, zIndex: 0, textContent: "Schedule (Not Urgent & Important)", color: "#EFF6FF", frameOrder: 2 }),
      base({ kind: "frame", x: 40, y: 320, width: 340, height: 260, zIndex: 0, textContent: "Delegate (Urgent & Less Important)", color: "#FEFCE8", frameOrder: 3 }),
      base({ kind: "frame", x: 400, y: 320, width: 340, height: 260, zIndex: 0, textContent: "Eliminate (Neither)", color: "#F8FAFC", frameOrder: 4 }),
      base({ kind: "sticky", x: 80, y: 110, width: 200, height: 110, zIndex: 2, textContent: "Resolve production RLS blocker", color: "#FBCFE8" }),
      base({ kind: "sticky", x: 440, y: 110, width: 200, height: 110, zIndex: 3, textContent: "Q2 roadmap architecture", color: "#BAE6FD" }),
    ];
  }

  if (templateId === "impact_effort") {
    return [
      base({ kind: "frame", x: 40, y: 40, width: 340, height: 260, zIndex: 0, textContent: "Quick Wins (High Impact, Low Effort)", color: "#ECFDF5", frameOrder: 1 }),
      base({ kind: "frame", x: 400, y: 40, width: 340, height: 260, zIndex: 0, textContent: "Big Bets (High Impact, High Effort)", color: "#EEF2FF", frameOrder: 2 }),
      base({ kind: "frame", x: 40, y: 320, width: 340, height: 260, zIndex: 0, textContent: "Fill-Ins (Low Impact, Low Effort)", color: "#FFFBEB", frameOrder: 3 }),
      base({ kind: "frame", x: 400, y: 320, width: 340, height: 260, zIndex: 0, textContent: "Avoid (Low Impact, High Effort)", color: "#FEF2F2", frameOrder: 4 }),
      base({ kind: "sticky", x: 80, y: 110, width: 210, height: 110, zIndex: 2, textContent: "Keyboard shortcuts overlay", color: "#BBF7D0" }),
      base({ kind: "sticky", x: 440, y: 110, width: 210, height: 110, zIndex: 3, textContent: "AI Diagram Generator", color: "#C7D2FE" }),
    ];
  }

  if (templateId === "user_story_map") {
    const f = base({ kind: "frame", x: 40, y: 40, width: 880, height: 420, zIndex: 0, textContent: "User Story Map", color: "#F7F8F9", frameOrder: 1 });
    const a1 = base({ kind: "rounded_rect", x: 80, y: 100, width: 220, height: 64, zIndex: 1, textContent: "1. Onboard Workspace", color: "#EEEDFD" });
    const a2 = base({ kind: "rounded_rect", x: 360, y: 100, width: 220, height: 64, zIndex: 1, textContent: "2. Plan & Track", color: "#E0F2FE" });
    const a3 = base({ kind: "rounded_rect", x: 640, y: 100, width: 220, height: 64, zIndex: 1, textContent: "3. Report & Automate", color: "#DCFCE7" });
    const s1 = base({ kind: "sticky", x: 90, y: 200, width: 200, height: 95, zIndex: 2, textContent: "R1: Invite team & roles", color: "#FEF08A" });
    const s2 = base({ kind: "sticky", x: 370, y: 200, width: 200, height: 95, zIndex: 2, textContent: "R1: Board + Gantt + Calendar", color: "#BAE6FD" });
    const s3 = base({ kind: "sticky", x: 650, y: 200, width: 200, height: 95, zIndex: 2, textContent: "R1: Custom Dashboards", color: "#BBF7D0" });
    const c1 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 3, fromItemId: a1.id, toItemId: a2.id, color: "#5F55EE", style: { arrowEnd: true } });
    const c2 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 3, fromItemId: a2.id, toItemId: a3.id, color: "#5F55EE", style: { arrowEnd: true } });
    return [f, a1, a2, a3, s1, s2, s3, c1, c2];
  }

  if (templateId === "org_chart") {
    const f = base({ kind: "frame", x: 40, y: 40, width: 820, height: 420, zIndex: 0, textContent: "Organization Structure", color: "#F7F8F9", frameOrder: 1 });
    const ceo = base({ kind: "rounded_rect", x: 350, y: 95, width: 190, height: 72, zIndex: 2, textContent: "VP Engineering", color: "#EEEDFD" });
    const l1 = base({ kind: "rounded_rect", x: 110, y: 245, width: 180, height: 72, zIndex: 2, textContent: "Platform Squad", color: "#E0F2FE" });
    const l2 = base({ kind: "rounded_rect", x: 355, y: 245, width: 180, height: 72, zIndex: 2, textContent: "Core Product", color: "#DCFCE7" });
    const l3 = base({ kind: "rounded_rect", x: 600, y: 245, width: 180, height: 72, zIndex: 2, textContent: "AI & Analytics", color: "#FEF3C7" });
    const c1 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 3, fromItemId: ceo.id, toItemId: l1.id, color: "#5F55EE", style: { connectorStyle: "elbow", arrowEnd: true } });
    const c2 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 3, fromItemId: ceo.id, toItemId: l2.id, color: "#5F55EE", style: { connectorStyle: "elbow", arrowEnd: true } });
    const c3 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 3, fromItemId: ceo.id, toItemId: l3.id, color: "#5F55EE", style: { connectorStyle: "elbow", arrowEnd: true } });
    return [f, ceo, l1, l2, l3, c1, c2, c3];
  }

  if (templateId === "mind_map") {
    const root = base({ kind: "pill", x: 360, y: 210, width: 180, height: 70, zIndex: 2, textContent: "Product Vision", color: "#EEEDFD" });
    const b1 = base({ kind: "mindmap", x: 100, y: 110, width: 165, height: 56, zIndex: 2, textContent: "Speed & Polish", color: "#BAE6FD" });
    const b2 = base({ kind: "mindmap", x: 100, y: 320, width: 165, height: 56, zIndex: 2, textContent: "Collaboration", color: "#BBF7D0" });
    const b3 = base({ kind: "mindmap", x: 630, y: 110, width: 165, height: 56, zIndex: 2, textContent: "Brain AI", color: "#FBCFE8" });
    const b4 = base({ kind: "mindmap", x: 630, y: 320, width: 165, height: 56, zIndex: 2, textContent: "Enterprise RBAC", color: "#FEF08A" });
    const c1 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 1, fromItemId: root.id, toItemId: b1.id, color: "#0EA5E9", style: { connectorStyle: "curved", arrowEnd: false } });
    const c2 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 1, fromItemId: root.id, toItemId: b2.id, color: "#10B981", style: { connectorStyle: "curved", arrowEnd: false } });
    const c3 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 1, fromItemId: root.id, toItemId: b3.id, color: "#EC4899", style: { connectorStyle: "curved", arrowEnd: false } });
    const c4 = base({ kind: "connector", x: 0, y: 0, width: 0, height: 0, zIndex: 1, fromItemId: root.id, toItemId: b4.id, color: "#F59E0B", style: { connectorStyle: "curved", arrowEnd: false } });
    return [root, b1, b2, b3, b4, c1, c2, c3, c4];
  }

  return [
    base({ kind: "frame", x: 60, y: 60, width: 640, height: 420, zIndex: 0, textContent: "Brainstorm Board", color: "#F7F8F9", frameOrder: 1 }),
    base({ kind: "text", x: 100, y: 110, width: 260, height: 48, zIndex: 1, textContent: "Key Product Bets", color: "#1F2024" }),
    base({ kind: "sticky", x: 100, y: 190, width: 180, height: 130, zIndex: 2, textContent: "Self-serve onboarding", color: "#FEF08A" }),
    base({ kind: "sticky", x: 320, y: 190, width: 180, height: 130, zIndex: 3, textContent: "Faster search filters", color: "#BAE6FD" }),
  ];
}

export function alignItems(
  items: WhiteboardItem[],
  selectedIds: string[],
  mode: "left" | "center" | "right" | "top" | "middle" | "bottom"
): WhiteboardItem[] {
  const targets = items.filter((item) => selectedIds.includes(item.id) && item.kind !== "connector");
  if (targets.length < 2) return items;
  const minX = Math.min(...targets.map((i) => i.x));
  const maxX = Math.max(...targets.map((i) => i.x + i.width));
  const minY = Math.min(...targets.map((i) => i.y));
  const maxY = Math.max(...targets.map((i) => i.y + i.height));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  const selectedSet = new Set(targets.map((t) => t.id));
  return items.map((item) => {
    if (!selectedSet.has(item.id)) return item;
    if (mode === "left") return { ...item, x: minX };
    if (mode === "right") return { ...item, x: maxX - item.width };
    if (mode === "center") return { ...item, x: midX - item.width / 2 };
    if (mode === "top") return { ...item, y: minY };
    if (mode === "bottom") return { ...item, y: maxY - item.height };
    return { ...item, y: midY - item.height / 2 };
  });
}

export function bringForward(items: WhiteboardItem[], selectedIds: string[]): WhiteboardItem[] {
  if (selectedIds.length === 0) return items;
  const maxZ = items.reduce((max, item) => Math.max(max, item.zIndex), 0);
  const selected = new Set(selectedIds);
  let nextZ = maxZ + 1;
  return items.map((item) => (selected.has(item.id) ? { ...item, zIndex: nextZ++ } : item));
}

export function sendBackward(items: WhiteboardItem[], selectedIds: string[]): WhiteboardItem[] {
  if (selectedIds.length === 0) return items;
  const minZ = items.reduce((min, item) => Math.min(min, item.zIndex), 0);
  const selected = new Set(selectedIds);
  let nextZ = minZ - selectedIds.length;
  return items.map((item) => (selected.has(item.id) ? { ...item, zIndex: nextZ++ } : item));
}

export function toggleGroupItems(
  items: WhiteboardItem[],
  selectedIds: string[],
  groupId: string
): WhiteboardItem[] {
  const targets = items.filter((item) => selectedIds.includes(item.id) && item.kind !== "connector");
  if (targets.length < 2) return items;
  const existing = targets.map((t) => t.groupId).filter(Boolean);
  const allSameGroup = existing.length === targets.length && new Set(existing).size === 1;
  const targetSet = new Set(targets.map((t) => t.id));
  const nextGroupId = allSameGroup ? null : groupId;
  return items.map((item) => (targetSet.has(item.id) ? { ...item, groupId: nextGroupId } : item));
}

export function orderedFrames(items: WhiteboardItem[]): WhiteboardItem[] {
  return items
    .filter((item) => item.kind === "frame")
    .sort((a, b) => a.frameOrder - b.frameOrder || a.y - b.y || a.x - b.x);
}

/** Smart magnetic anchor computation between two shapes' border midpoints. */
export function resolveConnectorPoints(
  connector: WhiteboardItem,
  itemsById: Map<string, WhiteboardItem>
): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number } | null {
  if (!connector.fromItemId || !connector.toItemId) return null;
  const from = itemsById.get(connector.fromItemId);
  const to = itemsById.get(connector.toItemId);
  if (!from || !to) return null;

  const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;

  let x1 = fc.x;
  let y1 = fc.y;
  let x2 = tc.x;
  let y2 = tc.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx >= 0) {
      x1 = from.x + from.width;
      x2 = to.x;
    } else {
      x1 = from.x;
      x2 = to.x + to.width;
    }
  } else {
    if (dy >= 0) {
      y1 = from.y + from.height;
      y2 = to.y;
    } else {
      y1 = from.y;
      y2 = to.y + to.height;
    }
  }

  return { x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
}

export function buildConnectorSvgPath(
  pts: { x1: number; y1: number; x2: number; y2: number },
  style: "straight" | "elbow" | "curved" = "straight"
): string {
  const { x1, y1, x2, y2 } = pts;
  if (style === "elbow") {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`;
  }
  if (style === "curved") {
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
    const c1x = x1 + (x2 >= x1 ? dx : -dx);
    const c2x = x2 + (x2 >= x1 ? -dx : dx);
    return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} L ${x2} ${y2}`;
}

export type CanvasHistory = {
  past: WhiteboardItem[][];
  present: WhiteboardItem[];
  future: WhiteboardItem[][];
};

export function createHistory(initial: WhiteboardItem[]): CanvasHistory {
  return { past: [], present: initial, future: [] };
}

export function pushHistory(history: CanvasHistory, next: WhiteboardItem[]): CanvasHistory {
  return {
    past: [...history.past.slice(-49), history.present],
    present: next,
    future: [],
  };
}

export function undoHistory(history: CanvasHistory): CanvasHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, 50),
  };
}

export function redoHistory(history: CanvasHistory): CanvasHistory {
  if (history.future.length === 0) return history;
  const [next, ...rest] = history.future;
  return {
    past: [...history.past.slice(-49), history.present],
    present: next,
    future: rest,
  };
}

function pdfEscape(value: string): string {
  return value.replace(/[()\\]/g, (char) => `\\${char}`).replace(/[^\x20-\x7E]/g, " ");
}

/** Generates a real single-page PDF (%PDF-1.4) listing board title & elements. */
export function whiteboardToPdf(title: string, items: WhiteboardItem[]): Uint8Array {
  const safeTitle = pdfEscape(title || "Whiteboard");
  const lines = [
    safeTitle,
    `Items: ${items.length}`,
    ...items.slice(0, 38).map((item, idx) => {
      const label = item.textContent ? ` - ${item.textContent.replace(/\s+/g, " ").slice(0, 64)}` : "";
      return `${idx + 1}. [${item.kind}] (${Math.round(item.x)}, ${Math.round(item.y)})${pdfEscape(label)}`;
    }),
  ];
  const commands = [
    "BT",
    "/F1 11 Tf",
    "54 750 Td",
    ...lines.flatMap((line, index) => (index === 0 ? [`(${line}) Tj`] : ["0 -16 Td", `(${line}) Tj`])),
    "ET",
  ].join("\n");

  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${commands.length} >> stream\n${commands}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(pdf.length);
    pdf += object;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}
