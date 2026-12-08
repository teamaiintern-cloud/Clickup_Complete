import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (token.length < 20) {
    return NextResponse.json({ error: "A personal token is required." }, { status: 401 });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tasks_for_personal_token", { p_token: token });
  if (error) {
    if (error.code === "28000" || /invalid|revoked/i.test(error.message ?? "")) {
      return NextResponse.json({ error: "Invalid or revoked personal API token." }, { status: 401 });
    }
    return NextResponse.json({ error: "Unable to query tasks." }, { status: 400 });
  }
  return NextResponse.json({ tasks: data ?? [] });
}
