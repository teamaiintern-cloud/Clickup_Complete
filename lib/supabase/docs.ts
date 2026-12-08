import { createClient } from "@/lib/supabase/client";
import { requireCurrentUserId } from "@/lib/supabase/auth";
import { acceptDocument, serializeBlocks } from "@/lib/docs/blocks";

export const DOC_COVER_BUCKET = "doc-covers";

type AnyRow = Record<string, unknown>;

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

export type DocRecord = {
  id: string;
  workspaceId: string;
  spaceId: string | null;
  createdBy: string;
  title: string;
  kind: "doc" | "wiki" | "meeting_notes";
  visibility: "private" | "protected" | "public";
  wikiVerified: boolean;
  isTemplate: boolean;
  coverPath: string;
  tags: string[];
  shareToken: string;
  shareRevoked: boolean;
  updatedAt: string;
};

export type DocPageRecord = {
  id: string;
  docId: string;
  parentPageId: string | null;
  title: string;
  bodyText: string;
  position: number;
};

export type DocPermissionRecord = {
  docId: string;
  userId: string;
  access: "view" | "comment" | "edit";
};

function mapDoc(row: AnyRow): DocRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    spaceId: row.space_id ? String(row.space_id) : null,
    createdBy: String(row.created_by),
    title: String(row.title),
    kind: String(row.kind) as DocRecord["kind"],
    visibility: String(row.visibility) as DocRecord["visibility"],
    wikiVerified: Boolean(row.wiki_verified),
    isTemplate: Boolean(row.is_template),
    coverPath: row.cover_path ? String(row.cover_path) : "",
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    shareToken: row.share_token ? String(row.share_token) : "",
    shareRevoked: Boolean(row.share_revoked),
    updatedAt: row.updated_at ? String(row.updated_at) : "",
  };
}

function mapPage(row: AnyRow): DocPageRecord {
  return {
    id: String(row.id),
    docId: String(row.doc_id),
    parentPageId: row.parent_page_id ? String(row.parent_page_id) : null,
    title: String(row.title),
    bodyText: String(row.body_text ?? ""),
    position: Number(row.position ?? 0),
  };
}

export async function listDocs(workspaceId: string): Promise<DocRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("docs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });
  assertOk(error, "Could not load docs.");
  return (data ?? []).map((row) => mapDoc(row as AnyRow));
}

export async function getDoc(docId: string): Promise<DocRecord | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("docs")
    .select("*")
    .eq("id", docId)
    .maybeSingle();
  assertOk(error, "Could not load doc.");
  return data ? mapDoc(data as AnyRow) : null;
}

export async function listDocText(workspaceId: string): Promise<{ docId: string; text: string }[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("doc_pages")
    .select("doc_id, title, body_text, docs!inner(workspace_id)")
    .eq("docs.workspace_id", workspaceId);
  assertOk(error, "Could not search pages.");
  return (data ?? []).map((row) => ({
    docId: String((row as AnyRow).doc_id),
    text: `${String((row as AnyRow).title)} ${String((row as AnyRow).body_text ?? "")}`,
  }));
}

export async function currentDocAccess(docId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("doc_access_level", { p_doc_id: docId });
  assertOk(error, "Could not read doc access.");
  return (data as "view" | "comment" | "edit" | null) ?? null;
}

export async function listDocPages(docId: string): Promise<DocPageRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("doc_pages")
    .select("*")
    .eq("doc_id", docId)
    .order("position", { ascending: true });
  assertOk(error, "Could not load pages.");
  return (data ?? []).map((row) => mapPage(row as AnyRow));
}

export async function createDoc(
  workspaceId: string,
  title: string,
  kind: DocRecord["kind"] = "doc",
  options?: { spaceId?: string | null; visibility?: DocRecord["visibility"] }
) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const payload: AnyRow = {
    workspace_id: workspaceId,
    created_by: userId,
    title: title.trim() || "Untitled",
    kind,
    visibility: options?.visibility ?? "private",
  };
  if (options?.spaceId) payload.space_id = options.spaceId;
  const { data, error } = await supabase
    .from("docs")
    .insert(payload)
    .select("*")
    .single();
  assertOk(error, "Could not create the doc.");
  const doc = mapDoc(data as AnyRow);

  const initialBody =
    kind === "meeting_notes"
      ? serializeBlocks([
          { type: "heading", level: 2, text: "Attendees" },
          { type: "bullet", text: "Add meeting attendees" },
          { type: "heading", level: 2, text: "Agenda" },
          { type: "bullet", text: "Topic 1" },
          { type: "heading", level: 2, text: "Action items" },
          { type: "check", text: "Follow up on next steps", checked: false },
        ])
      : "";

  const { error: pageError } = await supabase.from("doc_pages").insert({
    doc_id: doc.id,
    title: "Page",
    body_text: initialBody,
    position: 0,
  });
  assertOk(pageError, "Could not create the first page.");
  return doc;
}

export async function updateDoc(docId: string, patch: Partial<{
  title: string;
  kind: DocRecord["kind"];
  visibility: DocRecord["visibility"];
  wikiVerified: boolean;
  isTemplate: boolean;
  coverPath: string | null;
  tags: string[];
  shareToken: string | null;
  shareRevoked: boolean;
  spaceId: string | null;
}>) {
  const db: AnyRow = {};
  if (patch.title !== undefined) db.title = patch.title;
  if (patch.kind !== undefined) db.kind = patch.kind;
  if (patch.visibility !== undefined) db.visibility = patch.visibility;
  if (patch.wikiVerified !== undefined) db.wiki_verified = patch.wikiVerified;
  if (patch.isTemplate !== undefined) db.is_template = patch.isTemplate;
  if (patch.coverPath !== undefined) db.cover_path = patch.coverPath;
  if (patch.tags !== undefined) db.tags = patch.tags;
  if (patch.shareToken !== undefined) db.share_token = patch.shareToken;
  if (patch.shareRevoked !== undefined) db.share_revoked = patch.shareRevoked;
  if (patch.spaceId !== undefined) db.space_id = patch.spaceId;
  const supabase = createClient();
  const { error } = await supabase.from("docs").update(db).eq("id", docId);
  assertOk(error, "Could not update the doc.");
}

export async function deleteDoc(docId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("docs").delete().eq("id", docId);
  assertOk(error, "Could not delete the doc.");
}

export async function createDocPage(docId: string, title: string, parentPageId: string | null, position: number) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("doc_pages")
    .insert({ doc_id: docId, title, parent_page_id: parentPageId, body_text: "", position })
    .select("*")
    .single();
  assertOk(error, "Could not create the page.");
  return mapPage(data as AnyRow);
}

export async function updateDocPage(pageId: string, patch: Partial<{ title: string; bodyText: string; parentPageId: string | null; position: number }>) {
  const db: AnyRow = {};
  if (patch.title !== undefined) db.title = patch.title;
  if (patch.bodyText !== undefined) {
    const accepted = acceptDocument(patch.bodyText);
    if (!accepted.ok) throw new Error(accepted.error);
    db.body_text = accepted.body;
  }
  if (patch.parentPageId !== undefined) db.parent_page_id = patch.parentPageId;
  if (patch.position !== undefined) db.position = patch.position;
  const supabase = createClient();
  const { error } = await supabase.from("doc_pages").update(db).eq("id", pageId);
  assertOk(error, "Could not update the page.");
}

export async function deleteDocPage(pageId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("doc_pages").delete().eq("id", pageId);
  assertOk(error, "Could not delete the page.");
}

export async function listDocPermissions(docId: string): Promise<DocPermissionRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("doc_permissions")
    .select("doc_id, user_id, access")
    .eq("doc_id", docId);
  assertOk(error, "Could not load doc permissions.");
  return (data ?? []).map((row) => ({
    docId: String(row.doc_id),
    userId: String(row.user_id),
    access: String(row.access) as DocPermissionRecord["access"],
  }));
}

export async function grantDocAccess(docId: string, userId: string, access: "view" | "comment" | "edit") {
  const supabase = createClient();
  const { error } = await supabase.from("doc_permissions").upsert(
    { doc_id: docId, user_id: userId, access },
    { onConflict: "doc_id,user_id" }
  );
  assertOk(error, "Could not save the permission.");
}

export async function revokeDocAccess(docId: string, userId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("doc_permissions")
    .delete()
    .eq("doc_id", docId)
    .eq("user_id", userId);
  assertOk(error, "Could not remove the permission.");
}

export async function issueDocShare(docId: string) {
  const token = crypto.randomUUID().replace(/-/g, "");
  await updateDoc(docId, { shareToken: token, shareRevoked: false });
  return token;
}

export async function revokeDocShare(docId: string) {
  await updateDoc(docId, { shareRevoked: true });
}

export async function uploadDocCover(docId: string, file: File) {
  const supabase = createClient();
  const path = `${docId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.]+/g, "_")}`;
  const { error } = await supabase.storage.from(DOC_COVER_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  assertOk(error, "Could not store the cover.");
  await updateDoc(docId, { coverPath: path });
  return path;
}

export async function signedDocCover(path: string) {
  if (!path) return "";
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(DOC_COVER_BUCKET).createSignedUrl(path, 3600);
  assertOk(error, "Could not open the cover.");
  return data?.signedUrl ?? "";
}

async function copyDocPages(pages: DocPageRecord[], targetDocId: string) {
  const targetRoot = (await listDocPages(targetDocId))[0];
  const idMap = new Map<string, string>();
  const remaining = [...pages];

  if (targetRoot && pages[0]) {
    await updateDocPage(targetRoot.id, {
      title: pages[0].title,
      bodyText: pages[0].bodyText,
      parentPageId: null,
      position: pages[0].position,
    });
    idMap.set(pages[0].id, targetRoot.id);
    remaining.shift();
  }

  while (remaining.length > 0) {
    let progressed = false;
    for (let index = 0; index < remaining.length; index += 1) {
      const page = remaining[index];
      const parentId = page.parentPageId ? idMap.get(page.parentPageId) : null;
      if (page.parentPageId && !parentId) continue;
      const created = await createDocPage(targetDocId, page.title, parentId ?? null, page.position);
      if (page.bodyText) await updateDocPage(created.id, { bodyText: page.bodyText });
      idMap.set(page.id, created.id);
      remaining.splice(index, 1);
      progressed = true;
      break;
    }
    if (!progressed) throw new Error("The template contains an invalid page hierarchy.");
  }
}

export async function saveDocTemplate(source: DocRecord, pages: DocPageRecord[]) {
  const copy = await createDoc(source.workspaceId, `${source.title} template`, source.kind);
  await updateDoc(copy.id, { isTemplate: true, tags: source.tags, visibility: "private" });
  await copyDocPages(pages, copy.id);
  return copy.id;
}

export async function createDocFromTemplate(templateId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.from("docs").select("*").eq("id", templateId).single();
  assertOk(error, "Could not load the template.");
  const template = mapDoc(data as AnyRow);
  const pages = await listDocPages(templateId);
  const created = await createDoc(template.workspaceId, template.title.replace(/ template$/, "") || template.title, template.kind);
  await copyDocPages(pages, created.id);
  return created;
}

export async function savePageVersion(pageId: string, bodyText: string) {
  const accepted = acceptDocument(bodyText);
  if (!accepted.ok) throw new Error(accepted.error);
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("doc_page_versions").insert({
    page_id: pageId,
    body_text: accepted.body,
    created_by: userId,
  });
  assertOk(error, "Could not save the version.");
}

export async function listInlineComments(pageId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.from("doc_inline_comments").select("id, quote, body, author_id").eq("page_id", pageId).order("created_at");
  assertOk(error, "Could not load comments.");
  return (data ?? []).map((row) => ({ id: String(row.id), quote: String(row.quote), body: String(row.body), authorId: String(row.author_id) }));
}

export async function addInlineComment(pageId: string, quote: string, body: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("doc_inline_comments").insert({ page_id: pageId, quote, body, author_id: userId });
  assertOk(error, "Could not add the comment.");
}

export async function createTaskFromDocSelection(workspaceId: string, docId: string, pageId: string, quote: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data: list, error: listError } = await supabase
    .from("lists")
    .select("id, spaces!inner(workspace_id)")
    .eq("spaces.workspace_id", workspaceId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  assertOk(listError, "Could not find a list for the task.");
  if (!list?.id) throw new Error("Could not find a list for the task.");
  const { data: task, error } = await supabase
    .from("tasks")
    .insert({ list_id: list.id, creator_id: userId, task_name: quote.slice(0, 200), status: "todo" })
    .select("id")
    .single();
  assertOk(error, "Could not create the task.");
  if (!task?.id) throw new Error("Could not create the task.");
  const { error: linkError } = await supabase.from("doc_task_links").insert({
    workspace_id: workspaceId,
    doc_id: docId,
    page_id: pageId,
    task_id: task.id,
    quote,
    created_by: userId,
  });
  assertOk(linkError, "Could not link the task.");
  return String(task.id);
}

export async function loadNotepad(workspaceId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("notepads")
    .select("body_text")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  assertOk(error, "Could not load the notepad.");
  return String(data?.body_text ?? "");
}

export async function saveNotepad(workspaceId: string, bodyText: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("notepads").upsert(
    { workspace_id: workspaceId, user_id: userId, body_text: bodyText, updated_at: new Date().toISOString() },
    { onConflict: "workspace_id,user_id" }
  );
  assertOk(error, "Could not save the notepad.");
}
