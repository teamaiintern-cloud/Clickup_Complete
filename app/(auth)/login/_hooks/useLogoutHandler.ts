"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { clearCurrentUserCache, waitForInFlightUser } from "@/lib/supabase/auth";
import {
  clearClientWorkspaceCaches,
  markLoggingOut,
} from "@/lib/supabase/logoutState";

function useLogoutHandler() {
  const queryClient = useQueryClient();

  const handleLogout = async () => {
    markLoggingOut();
    try {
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
    } catch (err: unknown) {
      console.error("Error logging out:", err);
    } finally {
      if (typeof window !== "undefined") {
        window.location.replace("/");
      }
    }
  };

  return { handleLogout };
}

export default useLogoutHandler;
