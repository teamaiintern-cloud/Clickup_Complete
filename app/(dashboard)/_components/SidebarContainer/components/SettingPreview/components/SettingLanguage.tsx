import { Icons } from "@/icons/icons";
import { useSettingsPreferences } from "../SettingPreview";

const TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Warsaw",
  "Asia/Karachi",
  "Asia/Tokyo",
];

export default function SettingLanguage() {
  const ctx = useSettingsPreferences();
  const language = ctx?.prefs.language ?? "English";
  const timezone = ctx?.prefs.timezone ?? "UTC";

  return (
    <div className="grid gap-x-9 gap-y-6 grid-cols-1 lg:grid-cols-custom-grid pb-6 border-b border-cu-border mb-8">
      <div className="flex flex-col gap-y-1">
        <h2 className="font-sans text-sm/snug font-medium text-cu-text">
          Language & Region
        </h2>
        <p className="font-sans text-xs/6 text-cu-text-muted">
          Customize your language and region.
        </p>
      </div>
      <div className="block">
        <div>
          <h2 className="font-sans text-xs/snug font-medium text-cu-text mb-2">
            Language
          </h2>
          <div className="flex gap-2 px-[11px] items-center border rounded-lg border-cu-border bg-cu-surface focus-within:border-cu-accent">
            <Icons.PersonIcon className="text-[14px] text-cu-text-secondary" />
            <select
              aria-label="Language"
              value={language}
              onChange={(e) =>
                ctx?.setPrefs((prev) => ({ ...prev, language: e.target.value }))
              }
              className="block appearance-none w-full bg-cu-surface text-sm font-sans text-cu-text px-4 py-2 leading-tight focus:outline-none"
            >
              <option value="English">English</option>
              <option value="Français">Français</option>
              <option value="Español (España)">Español (España)</option>
              <option value="Español (Latinoamérica)">Español (Latinoamérica)</option>
              <option value="Português (Brasil)">Português (Brasil)</option>
              <option value="Deutsch">Deutsch</option>
              <option value="Italiano">Italiano</option>
            </select>
            <Icons.ArrowDownIcon className="text-[14px] text-cu-text-secondary" />
          </div>
        </div>
        <div className="mt-4">
          <h2 className="font-sans text-xs/snug font-medium text-cu-text mb-2">
            Timezone
          </h2>
          <div className="flex gap-2 px-[11px] items-center border rounded-lg border-cu-border bg-cu-surface focus-within:border-cu-accent">
            <Icons.PersonIcon className="text-[14px] text-cu-text-secondary" />
            <select
              aria-label="Timezone"
              value={timezone}
              onChange={(e) =>
                ctx?.setPrefs((prev) => ({ ...prev, timezone: e.target.value }))
              }
              className="block appearance-none w-full bg-cu-surface text-sm font-sans text-cu-text px-4 py-2 leading-tight focus:outline-none"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            <Icons.ArrowDownIcon className="text-[14px] text-cu-text-secondary" />
          </div>
        </div>
      </div>
    </div>
  );
}
