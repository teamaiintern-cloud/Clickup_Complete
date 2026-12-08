import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("active_workspace_id")
        .eq("id", data.user.id)
        .maybeSingle();

      let workspaceId = profile?.active_workspace_id as string | null | undefined;
      if (!workspaceId) {
        const { data: membership } = await supabase
          .from("workspace_members")
          .select("workspace_id")
          .eq("user_id", data.user.id)
          .limit(1)
          .maybeSingle();
        workspaceId = membership?.workspace_id as string | null | undefined;
      }

      if (workspaceId) {
        redirect(`/${workspaceId}/home`);
      }
    }
  } catch {
    // Fall back to /login if Supabase is unavailable or session is missing.
  }
  redirect("/login");
}
