"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { getUserPreferences, type UserPreferences } from "@/lib/supabase/phase5";
import SettingProfile from "./components/SettingProfile";
import SettingAuth from "./components/SettingAuth";
import SettingLanguage from "./components/SettingLanguage";
import SettingDangerZone from "./components/SettingDangerZone";
import SettingPreference from "./components/SettingPreference/SettingPreference";
import SettingTime from "./components/SettingTime/SettingTime";
import SettingTheme from "./components/SettingTheme/SettingTheme";
import SettingSaveButton from "./components/SettingSaveButton";

type PreferencesCtxValue = {
  workspaceId: string;
  prefs: UserPreferences;
  setPrefs: React.Dispatch<React.SetStateAction<UserPreferences>>;
};

const PreferencesCtx = createContext<PreferencesCtxValue | null>(null);

export function useSettingsPreferences() {
  return useContext(PreferencesCtx);
}

export default function SettingsPreview() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  const [prefs, setPrefs] = useState<UserPreferences>({
    language: "English",
    timezone: "UTC",
    weekStart: "monday",
    timeFormat: "24h",
    dateFormat: "dd/mm/yyyy",
    toggles: {},
  });

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    void getUserPreferences(workspaceId)
      .then((loaded) => {
        if (active && loaded) {
          setPrefs((prev) => ({
            ...prev,
            ...loaded,
            toggles: { ...(prev.toggles ?? {}), ...(loaded.toggles ?? {}) },
          }));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [workspaceId]);

  return (
    <PreferencesCtx.Provider value={{ workspaceId, prefs, setPrefs }}>
      <div className="flex flex-col w-full min-w-0 pt-6 px-4 sm:px-8 lg:px-12 pb-10 bg-cu-page text-cu-text">
        <div className="font-sans font-semibold mb-7 text-cu-text text-xl sm:text-2xl">
          My Settings
        </div>
        <SettingProfile />
        <SettingAuth />
        <SettingTheme />
        <SettingLanguage />
        <SettingTime />
        <SettingPreference />
        <SettingDangerZone />
        <SettingSaveButton />
      </div>
    </PreferencesCtx.Provider>
  );
}
