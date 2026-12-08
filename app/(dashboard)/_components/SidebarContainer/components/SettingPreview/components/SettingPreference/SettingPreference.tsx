import React from "react";
import { preferencesOptions } from "./components/preferencesOptions";
import ToggleOption from "./components/ToggleOption";
import { useSettingsPreferences } from "../../SettingPreview";

const SettingPreference: React.FC = () => {
  const ctx = useSettingsPreferences();
  const toggles = ctx?.prefs.toggles ?? {};

  return (
    <div className="grid gap-x-9 gap-y-6 grid-cols-1 lg:grid-cols-custom-grid pb-6 border-b border-cu-border mb-8">
      <div className="flex flex-col gap-y-1">
        <h2 className="font-sans text-sm/snug font-medium text-cu-text">
          Preferences
        </h2>
        <p className="font-sans text-xs/6 text-cu-text-muted">
          Manage your in-app preferences.
        </p>
      </div>
      <div className="flex flex-col">
        {preferencesOptions.map((option, index) => (
          <ToggleOption
            key={index}
            title={option.title}
            description={option.description}
            hasTopBorder={option.hasTopBorder}
            checked={Boolean(toggles[option.title])}
            onChange={(checked) =>
              ctx?.setPrefs((prev) => ({
                ...prev,
                toggles: { ...(prev.toggles ?? {}), [option.title]: checked },
              }))
            }
          />
        ))}
      </div>
    </div>
  );
};

export default SettingPreference;
