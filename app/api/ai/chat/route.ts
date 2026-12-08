import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runAiCompletion } from "@/lib/ai/provider";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in to use ClickUp Brain." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    message?: string;
    provider?: string;
    workspaceId?: string;
    mode?: "chat" | "writer" | "fields";
  };
  const message = (body.message ?? "").trim();
  if (!message) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }

  // Gather lightweight workspace RAG citations (respects RLS for the authenticated user)
  const citations: Array<{ type: "task" | "doc"; id: string; title: string; meta: string }> = [];
  if (body.workspaceId && UUID_RE.test(body.workspaceId)) {
    const { data: spaces } = await supabase
      .from("spaces")
      .select("id")
      .eq("workspace_id", body.workspaceId);
    const spaceIds = (spaces ?? []).map((s) => String(s.id));
    if (spaceIds.length > 0) {
      const { data: lists } = await supabase.from("lists").select("id").in("space_id", spaceIds);
      const listIds = (lists ?? []).map((l) => String(l.id));
      if (listIds.length > 0) {
        const { data: tasks } = await supabase
          .from("tasks")
          .select("id, task_name, status, priority")
          .in("list_id", listIds)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .limit(8);
        for (const t of tasks ?? []) {
          citations.push({
            type: "task",
            id: String(t.id),
            title: String(t.task_name ?? "Task"),
            meta: `${String(t.status ?? "todo")}${t.priority ? ` · ${t.priority}` : ""}`,
          });
        }
      }
    }
    const { data: docs } = await supabase
      .from("docs")
      .select("id, title, is_wiki")
      .eq("workspace_id", body.workspaceId)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(5);
    for (const d of docs ?? []) {
      citations.push({
        type: "doc",
        id: String(d.id),
        title: String(d.title ?? "Untitled Doc"),
        meta: d.is_wiki ? "Wiki" : "Doc",
      });
    }
  }

  const contextBlock =
    citations.length > 0
      ? `\n\nWorkspace context:\n${citations
          .map((c, idx) => `[${idx + 1}] (${c.type}) ${c.title} — ${c.meta}`)
          .join("\n")}`
      : "";

  const systemPrompt =
    body.mode === "writer"
      ? "You are ClickUp Brain AI Writer. Produce crisp, structured workspace prose, specs, or standup notes."
      : body.mode === "fields"
        ? "You are ClickUp Brain AI Fields. Extract concise key takeaways, risk level, and next step in 3 bullet lines."
        : "You are ClickUp Brain, a concise workspace productivity assistant. Reference relevant workspace tasks or docs by [number] when helpful.";

  const result = await runAiCompletion(
    systemPrompt,
    `${message.slice(0, 3500)}${contextBlock}`,
    body.provider
  );

  if (!result.ok) {
    if (!result.connected) {
      const citedLine =
        citations.length > 0
          ? ` Grounded on ${citations.length} workspace item(s): ${citations
              .slice(0, 3)
              .map((c, i) => `[${i + 1}] ${c.title}`)
              .join(", ")}.`
          : "";
      return NextResponse.json({
        reply: `ClickUp Brain (local demo mode — configure GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY for live LLM): Summary for "${message.slice(0, 120)}".${citedLine}`,
        provider: body.provider || "local",
        connected: false,
        citations,
      });
    }
    return NextResponse.json(
      { error: `${result.error} Live model is not connected.` },
      { status: 502 }
    );
  }

  return NextResponse.json({
    reply: result.text,
    provider: result.provider,
    connected: true,
    citations,
  });
}
