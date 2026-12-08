import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runAiCompletion } from "@/lib/ai/provider";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in before asking for a summary." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    taskId?: string;
    provider?: string;
  };
  const taskId = (body.taskId ?? "").trim();
  if (!taskId || !UUID_RE.test(taskId)) {
    return NextResponse.json({ error: "Choose a valid task." }, { status: 400 });
  }

  const { data: task, error } = await supabase
    .from("tasks")
    .select("id, task_name, details, status")
    .eq("id", taskId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Could not read task." }, { status: 400 });
  }
  if (!task) {
    return NextResponse.json({ error: "That task is not available." }, { status: 404 });
  }

  const result = await runAiCompletion(
    "Summarize the task in two short sentences.",
    `${task.task_name}\n${String(task.details ?? "").slice(0, 5000)}`,
    body.provider
  );

  if (!result.ok) {
    if (!result.connected) {
      const name = String(task.task_name ?? "Task");
      return NextResponse.json({
        summary: `sample, no API key. ${name} is ${String(task.status ?? "open")}.`,
        sample: true,
      });
    }
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  return NextResponse.json({ summary: result.text, provider: result.provider });
}
