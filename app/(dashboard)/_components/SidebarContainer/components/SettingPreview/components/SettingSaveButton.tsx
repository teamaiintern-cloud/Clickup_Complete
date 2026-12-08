import { useUserProfileForm } from "@/context/FormProviders/UserProfileFormProvider";
import { updateUser } from "@/app/server-actions/user/updateUser";
import { useMutation } from "@tanstack/react-query";
import React, { useState } from "react";
import { useUser } from "@/context/DataProvider/UserDataProvider";
import { createClient } from "@/lib/supabase/client";
import { clearCurrentUserCache, friendlyErrorMessage, waitForInFlightUser } from "@/lib/supabase/auth";
import { clearClientWorkspaceCaches, markLoggingOut } from "@/lib/supabase/logoutState";
import { saveUserPreferences } from "@/lib/supabase/phase5";
import { useSettingsPreferences } from "../SettingPreview";

const SettingSaveButton = () => {
  const { getValues, resetField } = useUserProfileForm();
  const { userId } = useUser();
  const prefsCtx = useSettingsPreferences();
  const [statusMessage, setStatusMessage] = useState("");

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const { signUpFullName, password } = getValues();
      if (!userId) throw new Error("You must be signed in to save changes.");
      setStatusMessage("");

      if (signUpFullName?.trim()) {
        await updateUser(userId as string, undefined, signUpFullName);
      }

      if (prefsCtx?.workspaceId) {
        await saveUserPreferences(prefsCtx.workspaceId, prefsCtx.prefs);
      }

      const supabase = createClient();
      const trimmedPassword = password?.trim();
      if (signUpFullName?.trim() || trimmedPassword) {
        const { error } = await supabase.auth.updateUser({
          ...(signUpFullName?.trim() ? { data: { full_name: signUpFullName } } : {}),
          ...(trimmedPassword ? { password: trimmedPassword } : {}),
        });

        if (error) {
          const message = friendlyErrorMessage(error).toLowerCase();
          if (message.includes("reauthentication") || message.includes("recent login")) {
            setStatusMessage("Please sign in again before changing your password.");
            setTimeout(async () => {
              markLoggingOut();
              await waitForInFlightUser();
              clearCurrentUserCache();
              clearClientWorkspaceCaches();
              await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
              await fetch("/auth/logout", {
                method: "POST",
                cache: "no-store",
                credentials: "same-origin",
              }).catch(() => undefined);
              window.location.replace("/");
            }, 2000);
            return;
          }
          throw new Error("Could not update your account settings.");
        }
      }
    },
    onSuccess: () => {
      resetField("password");
      setStatusMessage("Settings saved.");
    },
    onError: (error) => {
      setStatusMessage(error instanceof Error ? error.message : "Could not save settings.");
    },
  });

  return (
    <div className="sticky bottom-0 flex items-center justify-end gap-3 w-auto pl-12 py-3 border-t border-cu-border bg-cu-surface">
      {statusMessage ? (
        <span className="text-xs font-medium text-cu-text-secondary">{statusMessage}</span>
      ) : null}
      <button
        type="button"
        className="px-4 max-w-fit h-9 rounded-md bg-cu-accent font-sans text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
        onClick={() => mutate()}
        disabled={isPending}
      >
        {isPending ? "Saving..." : "Save changes"}
      </button>
    </div>
  );
};

export default SettingSaveButton;
