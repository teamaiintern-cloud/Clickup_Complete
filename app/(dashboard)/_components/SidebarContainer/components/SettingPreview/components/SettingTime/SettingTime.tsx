import RenderRadioButtons from "./components/RenderRadioButtons";
import { options } from "./components/options";
import { useSettingsPreferences } from "../../SettingPreview";

export default function SettingTime() {
  const ctx = useSettingsPreferences();
  const selectedWeekStart = ctx?.prefs.weekStart ?? "monday";
  const selectedTimeFormat = ctx?.prefs.timeFormat ?? "24h";
  const selectedDateFormat = ctx?.prefs.dateFormat ?? "dd/mm/yyyy";

  return (
    <div className="grid gap-x-9 gap-y-6 grid-cols-1 lg:grid-cols-custom-grid pb-6 border-b border-cu-border mb-8">
      <div className="flex flex-col gap-y-1">
        <h2 className="font-sans text-sm/snug font-medium text-cu-text">
          Time & Date format
        </h2>
        <p className="font-sans text-xs/6 text-cu-text-muted">
          Select the way times & dates are displayed.
        </p>
      </div>
      <div className="block">
        <RenderRadioButtons
          name="Start of the calendar week"
          options={options.weekStart}
          selectedValue={selectedWeekStart}
          setSelectedValue={(val) =>
            ctx?.setPrefs((prev) => ({ ...prev, weekStart: val }))
          }
        />
        <RenderRadioButtons
          name="Time format"
          options={options.timeFormat}
          selectedValue={selectedTimeFormat}
          setSelectedValue={(val) =>
            ctx?.setPrefs((prev) => ({ ...prev, timeFormat: val }))
          }
        />
        <RenderRadioButtons
          name="Date format"
          options={options.dateFormat}
          selectedValue={selectedDateFormat}
          setSelectedValue={(val) =>
            ctx?.setPrefs((prev) => ({ ...prev, dateFormat: val }))
          }
        />
      </div>
    </div>
  );
}
