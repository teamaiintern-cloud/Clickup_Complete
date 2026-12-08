import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Dispatches due scheduled comments (`scheduled_send_at <= now() and sent_at is null`).
 * Authorized either by `Authorization: Bearer <CRON_SECRET>` (for scheduled cron runners)
 * OR by an authenticated workspace member session.
 */
async function handleDispatch(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization") || "";
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!isCronAuthorized) {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const admin = createAdminSupabase();
  if (!admin) {
    // Fallback to caller-scoped RPC if SUPABASE_SECRET_KEY is not configured locally
    const supabase = await createClient();
    const { error } = await supabase.rpc("dispatch_due_scheduled_comments");
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, mode: "rpc" });
  }

  const nowIso = new Date().toISOString();
  const { data: dueComments, error: queryError } = await admin
    .from("comments")
    .select("id, workspace_id, task_id, author_id, assignee_id, body_text")
    .lte("scheduled_send_at", nowIso)
    .is("sent_at", null)
    .is("deleted_at", null)
    .limit(100);

  if (queryError) {
    return NextResponse.json({ error: queryError.message }, { status: 500 });
  }

  const rows = (dueComments ?? []) as Array<{
    id: string;
    workspace_id: string;
    task_id: string;
    author_id: string;
    assignee_id: string | null;
    body_text: string | null;
  }>;
  if (rows.length === 0) {
    return NextResponse.json({ ok: true, dispatched: 0 });
  }

  const ids = rows.map((row) => String(row.id));
  const { error: updateError } = await admin
    .from("comments")
    .update({ sent_at: nowIso })
    .in("id", ids);

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  // Fan out inbox notifications for assigned scheduled comments (excluding self-assignment)
  const inboxInserts = rows
    .filter((row) => row.assignee_id && row.assignee_id !== row.author_id)
    .map((row) => ({
      workspace_id: String(row.workspace_id),
      recipient_id: String(row.assignee_id),
      actor_id: String(row.author_id),
      kind: "assignment",
      title: `Assigned comment: ${String(row.body_text || "").slice(0, 120)}`,
      task_id: String(row.task_id),
      comment_id: String(row.id),
    }));

  if (inboxInserts.length > 0) {
    await admin.from("inbox_items").insert(inboxInserts);
  }

  return NextResponse.json({
    ok: true,
    dispatched: rows.length,
    notified: inboxInserts.length,
  });
}

export async function POST(request: Request) {
  return handleDispatch(request);
}

export async function GET(request: Request) {
  return handleDispatch(request);
}
