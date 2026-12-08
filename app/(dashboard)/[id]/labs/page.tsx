"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { loadLabs, saveLabs } from "@/lib/supabase/shell";
import { HubFrame } from "../../_components/Suite/HubFrame";

const FLAGS = [
  ["ai-cards", "AI cards on Home"],
  ["new-sidebar", "New sidebar"],
  ["faster-search", "Faster search"],
];

export default function LabsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const labs = useQuery({ queryKey: ["labs", workspaceId], queryFn: () => loadLabs(workspaceId), enabled: Boolean(workspaceId) });

  return (
    <HubFrame title="Labs" subtitle="On and off flags for this user. They survive reload." error={error || (labs.error instanceof Error ? labs.error.message : "")}>
      <ul className="space-y-2">
        {FLAGS.map(([id, label]) => (
          <li key={id} className="flex items-center justify-between rounded-lg border border-cu-border px-3 py-2 text-sm">
            {label}
            <input
              type="checkbox"
              checked={Boolean(labs.data?.[id])}
              onChange={(event) => {
                const next = { ...(labs.data ?? {}), [id]: event.target.checked };
                void saveLabs(workspaceId, next)
                  .then(() => queryClient.invalidateQueries({ queryKey: ["labs", workspaceId] }))
                  .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save Labs."));
              }}
            />
          </li>
        ))}
      </ul>
    </HubFrame>
  );
}
