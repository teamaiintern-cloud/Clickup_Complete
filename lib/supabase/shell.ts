import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";
import { DEFAULT_NAV, normalizeNav, type NavLayout } from "@/lib/shell/nav";

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

export async function loadNavLayout(workspaceId: string): Promise<NavLayout> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_workspace_settings")
    .select("nav_layout")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  assertOk(error, "Could not load navigation.");
  return data?.nav_layout ? normalizeNav(data.nav_layout) : DEFAULT_NAV;
}

export async function saveNavLayout(workspaceId: string, layout: NavLayout) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_workspace_settings").upsert(
    { workspace_id: workspaceId, user_id: userId, nav_layout: layout },
    { onConflict: "workspace_id,user_id" }
  );
  assertOk(error, "Could not save navigation.");
}

export async function loadLabs(workspaceId: string): Promise<Record<string, boolean>> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_workspace_settings")
    .select("labs")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  assertOk(error, "Could not load Labs.");
  const labs = data?.labs;
  return labs && typeof labs === "object" ? (labs as Record<string, boolean>) : {};
}

export async function saveLabs(workspaceId: string, labs: Record<string, boolean>) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_workspace_settings").upsert(
    { workspace_id: workspaceId, user_id: userId, labs },
    { onConflict: "workspace_id,user_id" }
  );
  assertOk(error, "Could not save Labs.");
}

export async function listConnections(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("app_connections")
    .select("id, app_key, app_name, category")
    .eq("workspace_id", workspaceId);
  assertOk(error, "Could not load connections.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    key: String(row.app_key),
    name: String(row.app_name),
    category: String(row.category),
  }));
}

export async function connectApp(workspaceId: string, appKey: string, appName: string, category: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("app_connections").upsert(
    {
      workspace_id: workspaceId,
      user_id: userId,
      app_key: appKey,
      app_name: appName,
      category,
    },
    { onConflict: "workspace_id,app_key" }
  );
  assertOk(error, "Could not save the connection.");
}

export async function disconnectApp(workspaceId: string, appKey: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("app_connections")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("app_key", appKey);
  assertOk(error, "Could not disconnect the app.");
}

export async function listMcps(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("custom_mcps")
    .select("id, name, url")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load custom MCP servers.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name), url: String(row.url) }));
}

export async function addMcp(workspaceId: string, name: string, url: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("custom_mcps").insert({
    workspace_id: workspaceId,
    user_id: userId,
    name: name.trim(),
    url: url.trim(),
  });
  assertOk(error, "Could not save the MCP server.");
}

export async function listPosts(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("posts")
    .select("id, author_id, body, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load posts.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    authorId: String(row.author_id),
    body: String(row.body),
    createdAt: String(row.created_at),
  }));
}

export async function createPost(workspaceId: string, body: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("posts").insert({
    workspace_id: workspaceId,
    author_id: userId,
    body: body.trim(),
  });
  assertOk(error, "Could not publish the post.");
}

export async function deletePost(postId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("posts").delete().eq("id", postId);
  assertOk(error, "Could not delete the post.");
}

export async function listSkills(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("skills")
    .select("id, title, prompt")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load skills.");
  return (data ?? []).map((row) => ({ id: String(row.id), title: String(row.title), prompt: String(row.prompt) }));
}

export async function createSkill(workspaceId: string, title: string, prompt: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("skills").insert({
    workspace_id: workspaceId,
    user_id: userId,
    title: title.trim(),
    prompt: prompt.trim(),
  });
  assertOk(error, "Could not save the skill.");
}

export async function listAiChats(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_chats")
    .select("id, title, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load AI chats.");
  return (data ?? []).map((row) => ({ id: String(row.id), title: String(row.title), createdAt: String(row.created_at) }));
}

export async function createAiChat(workspaceId: string, title: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_chats")
    .insert({ workspace_id: workspaceId, user_id: userId, title: title.slice(0, 160) || "New chat" })
    .select("id")
    .single();
  assertOk(error, "Could not start the chat.");
  return String(data?.id);
}

export async function listAiMessages(chatId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_messages")
    .select("id, role, body, created_at")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true });
  assertOk(error, "Could not load the chat.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    role: String(row.role),
    body: String(row.body),
  }));
}

export async function addAiMessage(chatId: string, role: "user" | "assistant", body: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("ai_messages").insert({
    chat_id: chatId,
    author_id: userId,
    role,
    body,
  });
  assertOk(error, "Could not save the message.");
}

export async function listTeams(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.from("teams").select("id, name").eq("workspace_id", workspaceId).order("name");
  assertOk(error, "Could not load teams.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function createTeam(workspaceId: string, name: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("teams")
    .insert({ workspace_id: workspaceId, created_by: userId, name: name.trim() || "Team" })
    .select("id")
    .single();
  assertOk(error, "Could not create the team.");
  return String(data?.id);
}

export async function listMyTasks(workspaceId?: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  let query = supabase
    .from("task_assignees")
    .select(
      "task_id, tasks!inner(id, task_name, status, due_date, priority, archived_at, deleted_at, lists!tasks_list_id_fkey!inner(space_id, spaces!inner(workspace_id)))"
    )
    .eq("user_id", userId)
    .is("tasks.deleted_at", null)
    .is("tasks.archived_at", null);
  if (workspaceId) {
    query = query.eq("tasks.lists.spaces.workspace_id", workspaceId);
  }
  const { data, error } = await query;
  assertOk(error, "Could not load your tasks.");
  return (data ?? []).map((row) => {
    const task = Array.isArray(row.tasks) ? row.tasks[0] : row.tasks;
    return {
      id: String(row.task_id),
      name: task ? String((task as { task_name?: string }).task_name ?? "Task") : "Task",
      status: task ? String((task as { status?: string }).status ?? "") : "",
    };
  });
}

export async function listAssignedComments(workspaceId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("comments")
    .select("id, task_id, body_text, resolved_at, created_at, tasks(task_name)")
    .eq("workspace_id", workspaceId)
    .eq("assignee_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load assigned comments.");
  return (data ?? []).map((row) => {
    const t = Array.isArray(row.tasks) ? row.tasks[0] : row.tasks;
    return {
      id: String(row.id),
      taskId: String(row.task_id),
      taskName: t ? String((t as { task_name?: string }).task_name ?? "Task") : "Task",
      body: String(row.body_text ?? ""),
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
    };
  });
}

export async function setAssignedCommentResolved(commentId: string, resolved: boolean) {
  const supabase = createClient();
  const { error } = await supabase
    .from("comments")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", commentId);
  assertOk(error, "Could not update comment status.");
}

export async function listArtifacts(workspaceId: string) {
  const supabase = createClient();
  const [files, clips] = await Promise.all([
    supabase.from("attachments").select("id, file_name, task_id, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(80),
    supabase.from("clips").select("id, title, task_id, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(80),
  ]);
  assertOk(files.error, "Could not load files.");
  assertOk(clips.error, "Could not load clips.");
  return {
    files: (files.data ?? []).map((row) => ({ id: String(row.id), name: String(row.file_name), taskId: String(row.task_id) })),
    clips: (clips.data ?? []).map((row) => ({ id: String(row.id), name: String(row.title), taskId: row.task_id ? String(row.task_id) : "" })),
  };
}

export async function listTrash(workspaceId: string) {
  const supabase = createClient();
  const { data: spaces, error: spaceError } = await supabase.from("spaces").select("id").eq("workspace_id", workspaceId);
  assertOk(spaceError, "Could not load spaces.");
  const spaceIds = (spaces ?? []).map((row) => String(row.id));
  if (spaceIds.length === 0) return [];
  const { data: lists, error: listError } = await supabase.from("lists").select("id").in("space_id", spaceIds);
  assertOk(listError, "Could not load lists.");
  const listIds = (lists ?? []).map((row) => String(row.id));
  if (listIds.length === 0) return [];
  const { data, error } = await supabase
    .from("tasks")
    .select("id, task_name, deleted_at")
    .in("list_id", listIds)
    .not("deleted_at", "is", null)
    .limit(100);
  assertOk(error, "Could not load trash.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.task_name) }));
}
