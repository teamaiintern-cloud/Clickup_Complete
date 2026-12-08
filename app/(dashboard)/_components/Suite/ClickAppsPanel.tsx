"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getClickApps, saveClickApps, type ClickApps } from "@/lib/supabase/suite";

const KEYS: { key: keyof Omit<ClickApps, "spaceId">; label: string }[] = [
  { key: "timeTracking", label: "Time tracking" },
  { key: "sprints", label: "Sprints" },
  { key: "points", label: "Points" },
  { key: "tags", label: "Tags" },
  { key: "priority", label: "Priority" },
  { key: "customFields", label: "Custom fields" },
];

export function ClickAppsPanel({ spaceId }: { spaceId: string }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const apps = useQuery({
    queryKey: ["clickapps", spaceId],
    queryFn: () => getClickApps(spaceId),
    enabled: Boolean(spaceId),
  });

  if (!spaceId) return null;

  return (
    <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
      <h2 className="text-sm font-semibold text-cu-text">ClickApps</h2>
      <p className="mt-1 text-xs text-cu-text-muted">Turning one off hides that control in this space.</p>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {KEYS.map((item) => (
          <label key={item.key} className="flex h-8 items-center justify-between rounded-md border border-cu-border px-2 text-xs text-cu-text">
            {item.label}
            <input
              type="checkbox"
              checked={Boolean(apps.data?.[item.key] ?? true)}
              onChange={(event) => {
                void saveClickApps(spaceId, { [item.key]: event.target.checked })
                  .then(() => queryClient.invalidateQueries({ queryKey: ["clickapps", spaceId] }))
                  .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save ClickApps."));
              }}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
