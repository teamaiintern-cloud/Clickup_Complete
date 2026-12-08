import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseClickUpExport } from "@/lib/phase5/clickupImport";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in before importing ClickUp data." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    spaceId?: string;
    content?: string;
  };

  const spaceId = (body.spaceId ?? "").trim();
  const content = body.content ?? "";

  if (!spaceId || !UUID_RE.test(spaceId)) {
    return NextResponse.json({ error: "Choose a valid target Space." }, { status: 400 });
  }
  if (!content.trim()) {
    return NextResponse.json({ error: "Paste or upload a ClickUp CSV or JSON export first." }, { status: 400 });
  }

  let preview;
  try {
    preview = parseClickUpExport(content);
  } catch (caught) {
    return NextResponse.json(
      { error: caught instanceof Error ? caught.message : "Could not parse ClickUp export." },
      { status: 400 }
    );
  }

  if (preview.tasks.length === 0) {
    return NextResponse.json({ error: "No valid tasks were found in that export." }, { status: 400 });
  }

  const cappedTasks = preview.tasks.slice(0, 200);
  const listIdByName = new Map<string, string>();

  for (const listName of preview.lists) {
    const { data: existingList } = await supabase
      .from("lists")
      .select("id")
      .eq("space_id", spaceId)
      .eq("name", listName)
      .maybeSingle();

    if (existingList?.id) {
      listIdByName.set(listName, String(existingList.id));
      continue;
    }

    const { data: createdList, error: listErr } = await supabase
      .from("lists")
      .insert({ space_id: spaceId, name: listName })
      .select("id")
      .single();

    if (listErr || !createdList) {
      return NextResponse.json(
        { error: listErr?.message || `Could not create list "${listName}".` },
        { status: 403 }
      );
    }
    listIdByName.set(listName, String(createdList.id));
  }

  let importedCount = 0;
  for (let i = 0; i < cappedTasks.length; i++) {
    const t = cappedTasks[i];
    const listId = listIdByName.get(t.listName);
    if (!listId) continue;

    const { error: taskErr } = await supabase.from("tasks").insert({
      list_id: listId,
      creator_id: userData.user.id,
      task_name: t.taskName,
      details: t.details,
      status: t.status,
      priority: t.priority,
      due_date: t.dueDate,
      position: (i + 1) * 1000,
    });
    if (!taskErr) importedCount++;
  }

  return NextResponse.json({
    importedTasks: importedCount,
    createdLists: listIdByName.size,
    format: preview.format,
  });
}
