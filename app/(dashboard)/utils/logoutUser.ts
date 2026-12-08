import { createClient } from "@/lib/supabase/client";
import { clearCurrentUserCache, waitForInFlightUser } from "@/lib/supabase/auth";
import {
  clearClientWorkspaceCaches,
  markLoggingOut,
} from "@/lib/supabase/logoutState";
import queryClient from "@/app/lib/react-query";

export const logoutUser = async () => {
  markLoggingOut();
  await queryClient.cancelQueries().catch(() => undefined);
  await waitForInFlightUser();
  clearCurrentUserCache();

  const supabase = createClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await fetch("/auth/logout", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
  }).catch(() => undefined);

  clearClientWorkspaceCaches();

  if (typeof window !== "undefined") {
    window.location.replace("/");
  }
};
