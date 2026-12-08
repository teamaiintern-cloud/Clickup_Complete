import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";
import {
  buildTemplateItems,
  validateWhiteboardItemInput,
  type WhiteboardItem,
  type WhiteboardItemKind,
  type WhiteboardItemStyle,
  type WhiteboardPoint,
  type WhiteboardTemplateId,
  type WhiteboardViewport,
} from "@/lib/whiteboards/canvas";

type AnyRow = Record<string, unknown>;

export const WHITEBOARD_BUCKET = "whiteboard-assets";

export type WhiteboardPreferences = {
  gridSnap: boolean;
  dotGrid: boolean;
  edgeScroll: boolean;
  lockShape: boolean;
  reduceMotion: boolean;
};

export const DEFAULT_WB_PREFS: WhiteboardPreferences = {
  gridSnap: true,
  dotGrid: true,
  edgeScroll: true,
  lockShape: false,
  reduceMotion: false,
};

export type WhiteboardRecord = {
  id: string;
  workspaceId: string;
  createdBy: string;
  title: string;
  visibility: "private" | "protected" | "public";
  viewport: WhiteboardViewport;
  isTemplate: boolean;
  isFavorite: boolean;
  spaceId: string | null;
  lastViewedAt: string;
  publicShareToken: string | null;
  publicShareEnabled: boolean;
  preferences: WhiteboardPreferences;
  createdAt: string;
  updatedAt: string;
};

export type WhiteboardPermissionRecord = {
  whiteboardId: string;
  userId: string;
  access: "view" | "comment" | "edit";
};

export type WhiteboardVersionRecord = {
  id: string;
  whiteboardId: string;
  createdBy: string;
  label: string;
  snapshot: {
    title?: string;
    items: WhiteboardItem[];
  };
  createdAt: string;
};

export type WhiteboardCommentRecord = {
  id: string;
  whiteboardId: string;
  itemId: string | null;
  parentId: string | null;
  authorId: string;
  body: string;
  resolvedAt: string | null;
  createdAt: string;
};

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

function mapViewport(raw: unknown): WhiteboardViewport {
  const obj = typeof raw === "object" && raw !== null ? (raw as AnyRow) : {};
  const x = typeof obj.x === "number" && Number.isFinite(obj.x) ? obj.x : 0;
  const y = typeof obj.y === "number" && Number.isFinite(obj.y) ? obj.y : 0;
  const zoom = typeof obj.zoom === "number" && Number.isFinite(obj.zoom) && obj.zoom > 0 ? obj.zoom : 1;
  return { x, y, zoom };
}

function mapPrefs(raw: unknown): WhiteboardPreferences {
  const obj = typeof raw === "object" && raw !== null ? (raw as AnyRow) : {};
  return {
    gridSnap: obj.gridSnap !== false,
    dotGrid: obj.dotGrid !== false,
    edgeScroll: obj.edgeScroll !== false,
    lockShape: Boolean(obj.lockShape),
    reduceMotion: Boolean(obj.reduceMotion),
  };
}

function mapBoard(row: AnyRow): WhiteboardRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    createdBy: String(row.created_by),
    title: String(row.title ?? "Untitled Whiteboard"),
    visibility: String(row.visibility ?? "private") as WhiteboardRecord["visibility"],
    viewport: mapViewport(row.viewport),
    isTemplate: Boolean(row.is_template),
    isFavorite: Boolean(row.is_favorite),
    spaceId: row.space_id ? String(row.space_id) : null,
    lastViewedAt: String(row.last_viewed_at ?? row.updated_at ?? row.created_at ?? ""),
    publicShareToken: row.public_share_token ? String(row.public_share_token) : null,
    publicShareEnabled: Boolean(row.public_share_enabled),
    preferences: mapPrefs(row.preferences),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function metaObject(value: unknown): AnyRow {
  return typeof value === "object" && value !== null ? (value as AnyRow) : {};
}

function mapItem(row: AnyRow): WhiteboardItem {
  const rawPoints = Array.isArray(row.points) ? row.points : [];
  const points: WhiteboardPoint[] = rawPoints
    .filter((p): p is AnyRow => typeof p === "object" && p !== null)
    .map((p) => ({ x: Number(p.x ?? 0), y: Number(p.y ?? 0) }));
  const meta = metaObject(row.meta);
  const embedKind = meta.embedKind === "task" || meta.embedKind === "doc" ? meta.embedKind : null;
  const embedId = typeof meta.embedId === "string" && meta.embedId ? meta.embedId : null;
  const style = meta.style && typeof meta.style === "object" ? (meta.style as WhiteboardItemStyle) : {};
  return {
    id: String(row.id),
    whiteboardId: String(row.whiteboard_id),
    kind: String(row.kind ?? "rect") as WhiteboardItemKind,
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
    width: Number(row.width ?? 180),
    height: Number(row.height ?? 120),
    zIndex: Number(row.z_index ?? 0),
    groupId: row.group_id ? String(row.group_id) : null,
    textContent: String(row.text_content ?? ""),
    color: String(row.color ?? "#FEF08A"),
    points,
    fromItemId: row.from_item_id ? String(row.from_item_id) : null,
    toItemId: row.to_item_id ? String(row.to_item_id) : null,
    imagePath: row.image_path ? String(row.image_path) : null,
    imageUrl: row.image_url ? String(row.image_url) : null,
    frameOrder: Number(row.frame_order ?? 0),
    rotation: Number(row.rotation ?? 0),
    locked: Boolean(row.locked),
    embedKind,
    embedId,
    style,
  };
}

function toDbItem(item: WhiteboardItem): AnyRow {
  const validated = validateWhiteboardItemInput(item);
  if (!validated.ok) throw new Error(validated.error);
  return {
    id: item.id,
    whiteboard_id: item.whiteboardId,
    kind: item.kind,
    x: Math.round(item.x * 100) / 100,
    y: Math.round(item.y * 100) / 100,
    width: Math.max(0, Math.round(item.width * 100) / 100),
    height: Math.max(0, Math.round(item.height * 100) / 100),
    z_index: Math.trunc(item.zIndex),
    group_id: item.groupId,
    text_content: validated.textContent,
    color: item.color || "#FEF08A",
    points: item.points ?? [],
    from_item_id: item.fromItemId,
    to_item_id: item.toItemId,
    image_path: item.imagePath,
    image_url: validated.imageUrl,
    frame_order: Math.trunc(item.frameOrder ?? 0),
    rotation: Number.isFinite(item.rotation) ? Math.round((item.rotation ?? 0) * 10) / 10 : 0,
    locked: Boolean(item.locked),
    meta: {
      embedKind: item.embedKind ?? null,
      embedId: item.embedId ?? null,
      style: item.style ?? {},
    },
  };
}

export async function listWhiteboards(workspaceId: string): Promise<WhiteboardRecord[]> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboards")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  assertOk(error, "Could not load whiteboards.");
  return (data ?? []).map((row) => mapBoard(row as AnyRow));
}

export async function getWhiteboard(boardId: string): Promise<WhiteboardRecord | null> {
  if (!boardId) return null;
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboards")
    .select("*")
    .eq("id", boardId)
    .maybeSingle();
  assertOk(error, "Could not load whiteboard.");
  return data ? mapBoard(data as AnyRow) : null;
}

export async function currentWhiteboardAccess(
  boardId: string
): Promise<"view" | "comment" | "edit" | null> {
  if (!boardId) return null;
  const supabase = createClient();
  const { data, error } = await supabase.rpc("whiteboard_access_level", {
    p_whiteboard_id: boardId,
  });
  assertOk(error, "Could not read whiteboard permissions.");
  return (data as "view" | "comment" | "edit" | null) ?? null;
}

export async function createWhiteboard(
  workspaceId: string,
  title: string,
  options?: {
    visibility?: WhiteboardRecord["visibility"];
    templateId?: WhiteboardTemplateId;
    spaceId?: string | null;
  }
): Promise<WhiteboardRecord> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboards")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      title: title.trim() || "Untitled Whiteboard",
      visibility: options?.visibility ?? "private",
      space_id: options?.spaceId ?? null,
    })
    .select("*")
    .single();
  assertOk(error, "Could not create whiteboard.");
  const board = mapBoard(data as AnyRow);

  if (options?.templateId) {
    const items = buildTemplateItems(options.templateId, board.id);
    if (items.length > 0) {
      await upsertWhiteboardItems(items);
    }
  }
  return board;
}

export async function duplicateWhiteboard(sourceBoardId: string): Promise<WhiteboardRecord> {
  const source = await getWhiteboard(sourceBoardId);
  if (!source) throw new Error("Source whiteboard not found.");
  const created = await createWhiteboard(source.workspaceId, `${source.title} (Copy)`, {
    visibility: source.visibility,
    spaceId: source.spaceId,
  });
  const sourceItems = await listWhiteboardItems(sourceBoardId);
  if (sourceItems.length > 0) {
    const idMap = new Map<string, string>();
    for (const item of sourceItems) idMap.set(item.id, crypto.randomUUID());
    const cloned = sourceItems.map((item) => ({
      ...item,
      id: idMap.get(item.id)!,
      whiteboardId: created.id,
      fromItemId: item.fromItemId ? (idMap.get(item.fromItemId) ?? null) : null,
      toItemId: item.toItemId ? (idMap.get(item.toItemId) ?? null) : null,
    }));
    await upsertWhiteboardItems(cloned);
  }
  return created;
}

export async function updateWhiteboard(
  boardId: string,
  patch: Partial<{
    title: string;
    visibility: WhiteboardRecord["visibility"];
    viewport: WhiteboardViewport;
    isTemplate: boolean;
    isFavorite: boolean;
    spaceId: string | null;
    lastViewedAt: string;
    preferences: WhiteboardPreferences;
  }>
) {
  const supabase = createClient();
  const payload: AnyRow = {};
  if (patch.title !== undefined) payload.title = patch.title.trim() || "Untitled Whiteboard";
  if (patch.visibility !== undefined) payload.visibility = patch.visibility;
  if (patch.viewport !== undefined) payload.viewport = patch.viewport;
  if (patch.isTemplate !== undefined) payload.is_template = patch.isTemplate;
  if (patch.isFavorite !== undefined) payload.is_favorite = patch.isFavorite;
  if (patch.spaceId !== undefined) payload.space_id = patch.spaceId;
  if (patch.lastViewedAt !== undefined) payload.last_viewed_at = patch.lastViewedAt;
  if (patch.preferences !== undefined) payload.preferences = patch.preferences;
  const { error } = await supabase.from("whiteboards").update(payload).eq("id", boardId);
  assertOk(error, "Could not update whiteboard.");
}

export async function deleteWhiteboard(boardId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("whiteboards").delete().eq("id", boardId);
  assertOk(error, "Could not delete whiteboard.");
}

export async function toggleWhiteboardPublicShare(
  boardId: string,
  enabled: boolean
): Promise<{ publicShareToken: string; publicShareEnabled: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("toggle_whiteboard_public_share", {
    p_whiteboard_id: boardId,
    p_enabled: enabled,
  });
  assertOk(error, "Could not update public share link.");
  const obj = (data ?? {}) as AnyRow;
  return {
    publicShareToken: String(obj.public_share_token ?? ""),
    publicShareEnabled: Boolean(obj.public_share_enabled),
  };
}

export async function listWhiteboardPermissions(
  boardId: string
): Promise<WhiteboardPermissionRecord[]> {
  if (!boardId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboard_permissions")
    .select("whiteboard_id, user_id, access")
    .eq("whiteboard_id", boardId);
  assertOk(error, "Could not load whiteboard permissions.");
  return (data ?? []).map((row) => ({
    whiteboardId: String((row as AnyRow).whiteboard_id),
    userId: String((row as AnyRow).user_id),
    access: String((row as AnyRow).access) as WhiteboardPermissionRecord["access"],
  }));
}

export async function grantWhiteboardAccess(
  boardId: string,
  userId: string,
  access: "view" | "comment" | "edit"
) {
  const supabase = createClient();
  const { error } = await supabase
    .from("whiteboard_permissions")
    .upsert({ whiteboard_id: boardId, user_id: userId, access }, { onConflict: "whiteboard_id,user_id" });
  assertOk(error, "Could not grant whiteboard access.");
}

export async function revokeWhiteboardAccess(boardId: string, userId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("whiteboard_permissions")
    .delete()
    .eq("whiteboard_id", boardId)
    .eq("user_id", userId);
  assertOk(error, "Could not revoke whiteboard access.");
}

export async function listWhiteboardItems(boardId: string): Promise<WhiteboardItem[]> {
  if (!boardId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboard_items")
    .select("*")
    .eq("whiteboard_id", boardId)
    .order("z_index", { ascending: true })
    .order("created_at", { ascending: true });
  assertOk(error, "Could not load whiteboard items.");
  return (data ?? []).map((row) => mapItem(row as AnyRow));
}

export async function upsertWhiteboardItems(items: WhiteboardItem[]) {
  if (items.length === 0) return;
  const supabase = createClient();
  const rows = items.map(toDbItem);
  const { error } = await supabase.from("whiteboard_items").upsert(rows, { onConflict: "id" });
  assertOk(error, "Could not save whiteboard items.");
}

export async function replaceWhiteboardItems(boardId: string, items: WhiteboardItem[]) {
  const supabase = createClient();
  const existing = await listWhiteboardItems(boardId);
  const keepIds = new Set(items.map((item) => item.id));
  const toDelete = existing.filter((item) => !keepIds.has(item.id)).map((item) => item.id);

  if (items.length > 0) {
    await upsertWhiteboardItems(items);
  }
  if (toDelete.length > 0) {
    const { error } = await supabase.from("whiteboard_items").delete().in("id", toDelete);
    assertOk(error, "Could not remove deleted whiteboard items.");
  }
}

export async function listWhiteboardVersions(boardId: string): Promise<WhiteboardVersionRecord[]> {
  if (!boardId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboard_versions")
    .select("*")
    .eq("whiteboard_id", boardId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load whiteboard versions.");
  return (data ?? []).map((row) => {
    const r = row as AnyRow;
    const snap = typeof r.snapshot === "object" && r.snapshot !== null ? (r.snapshot as AnyRow) : {};
    return {
      id: String(r.id),
      whiteboardId: String(r.whiteboard_id),
      createdBy: String(r.created_by),
      label: String(r.label ?? "Snapshot"),
      snapshot: {
        title: typeof snap.title === "string" ? snap.title : undefined,
        items: Array.isArray(snap.items) ? (snap.items as WhiteboardItem[]) : [],
      },
      createdAt: String(r.created_at ?? ""),
    };
  });
}

export async function saveWhiteboardVersion(
  boardId: string,
  label: string,
  title: string,
  items: WhiteboardItem[]
): Promise<WhiteboardVersionRecord> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboard_versions")
    .insert({
      whiteboard_id: boardId,
      created_by: userId,
      label: label.trim() || "Snapshot",
      snapshot: { title, items },
    })
    .select("*")
    .single();
  assertOk(error, "Could not save whiteboard snapshot.");
  const r = data as AnyRow;
  return {
    id: String(r.id),
    whiteboardId: String(r.whiteboard_id),
    createdBy: String(r.created_by),
    label: String(r.label ?? "Snapshot"),
    snapshot: { title, items },
    createdAt: String(r.created_at ?? ""),
  };
}

export async function listWhiteboardComments(boardId: string): Promise<WhiteboardCommentRecord[]> {
  if (!boardId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("whiteboard_comments")
    .select("*")
    .eq("whiteboard_id", boardId)
    .order("created_at", { ascending: true });
  assertOk(error, "Could not load whiteboard comments.");
  return (data ?? []).map((row) => {
    const r = row as AnyRow;
    return {
      id: String(r.id),
      whiteboardId: String(r.whiteboard_id),
      itemId: r.item_id ? String(r.item_id) : null,
      parentId: r.parent_id ? String(r.parent_id) : null,
      authorId: String(r.author_id),
      body: String(r.body ?? ""),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      createdAt: String(r.created_at ?? ""),
    };
  });
}

export async function addWhiteboardComment(
  boardId: string,
  body: string,
  itemId: string | null = null,
  parentId: string | null = null
): Promise<void> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("whiteboard_comments").insert({
    whiteboard_id: boardId,
    item_id: itemId,
    parent_id: parentId,
    author_id: userId,
    body: body.trim().slice(0, 4000),
  });
  assertOk(error, "Could not post comment.");
}

export async function resolveWhiteboardComment(commentId: string, resolved: boolean): Promise<void> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase
    .from("whiteboard_comments")
    .update({
      resolved_at: resolved ? new Date().toISOString() : null,
      resolved_by: resolved ? userId : null,
    })
    .eq("id", commentId);
  assertOk(error, "Could not update comment status.");
}

export async function uploadWhiteboardImage(boardId: string, file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file.");
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "image.png";
  const path = `${boardId}/${crypto.randomUUID()}-${safeName}`;
  const supabase = createClient();
  const { error } = await supabase.storage.from(WHITEBOARD_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  assertOk(error, "Could not upload image to whiteboard storage.");
  return path;
}

export async function signedWhiteboardImage(path: string): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(WHITEBOARD_BUCKET).createSignedUrl(path, 3600);
  assertOk(error, "Could not create image link.");
  return data?.signedUrl ?? "";
}
