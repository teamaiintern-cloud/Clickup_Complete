import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSafeWebhookUrl } from "@/lib/phase5/automationEval";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { workspaceId?: string };
  const workspaceId = (body.workspaceId ?? "").trim();
  if (!workspaceId) {
    return NextResponse.json({ error: "workspaceId is required." }, { status: 400 });
  }

  // Only workspace admins can read/update webhooks & deliveries (enforced by RLS).
  const { data: hooks, error: hooksErr } = await supabase
    .from("webhooks")
    .select("id, url, event_kind")
    .eq("workspace_id", workspaceId);
  if (hooksErr) {
    return NextResponse.json({ error: hooksErr.message }, { status: 403 });
  }

  const hookMap = new Map((hooks ?? []).map((h) => [String(h.id), h]));
  if (hookMap.size === 0) {
    return NextResponse.json({ dispatched: 0, blocked: 0, failed: 0 });
  }

  const { data: pending, error: pendErr } = await supabase
    .from("webhook_deliveries")
    .select("id, webhook_id, task_id")
    .in("webhook_id", Array.from(hookMap.keys()))
    .eq("status", "pending")
    .limit(20);

  if (pendErr) {
    return NextResponse.json({ error: pendErr.message }, { status: 400 });
  }

  let dispatched = 0;
  let blocked = 0;
  let failed = 0;

  for (const delivery of pending ?? []) {
    const hook = hookMap.get(String(delivery.webhook_id));
    if (!hook) continue;
    const check = isSafeWebhookUrl(String(hook.url));
    if (!check.ok) {
      blocked++;
      await supabase
        .from("webhook_deliveries")
        .update({ status: "blocked", detail: check.reason ?? "Blocked URL" })
        .eq("id", delivery.id);
      continue;
    }

    try {
      const res = await fetch(String(hook.url), {
        method: "POST",
        headers: { "content-type": "application/json", "x-clickup-event": String(hook.event_kind) },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          event: hook.event_kind,
          task_id: delivery.task_id,
          workspace_id: workspaceId,
          timestamp: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        dispatched++;
        await supabase
          .from("webhook_deliveries")
          .update({ status: "delivered", detail: `HTTP ${res.status}` })
          .eq("id", delivery.id);
      } else {
        failed++;
        await supabase
          .from("webhook_deliveries")
          .update({ status: "failed", detail: `HTTP ${res.status}` })
          .eq("id", delivery.id);
      }
    } catch {
      failed++;
      await supabase
        .from("webhook_deliveries")
        .update({ status: "failed", detail: "Network timeout or unreachable host" })
        .eq("id", delivery.id);
    }
  }

  return NextResponse.json({ dispatched, blocked, failed });
}
