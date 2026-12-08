"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { friendlyErrorMessage } from "@/lib/supabase/auth";

function useLoginWithGoogle() {
  const [error, setError] = useState("");

  const handleLoginWithGoogle = async () => {
    setError("");
    try {
      const supabase = createClient();
      const params = new URLSearchParams(window.location.search);
      const next = params.get("next");
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      if (next && next.startsWith("/") && !next.startsWith("//") && !/[\\]/.test(next)) {
        callbackUrl.searchParams.set("next", next);
      }
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });
      if (oauthError) throw oauthError;
    } catch (err: unknown) {
      setError(friendlyErrorMessage(err));
    }
  };

  return { handleLoginWithGoogle, error };
}

export default useLoginWithGoogle;
