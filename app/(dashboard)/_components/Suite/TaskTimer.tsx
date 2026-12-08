"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { findTaskLocation } from "@/lib/supabase/data";
import { getClickApps, getRunningTimer, startTimer, stopTimer } from "@/lib/supabase/suite";

export function TaskTimer() {
  const params = useParams();
  const taskId = String(params.taskId ?? "");
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const location = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const apps = useQuery({
    queryKey: ["clickapps", location.data?.spaceId],
    queryFn: () => getClickApps(String(location.data?.spaceId)),
    enabled: Boolean(location.data?.spaceId),
  });
  const timer = useQuery({
    queryKey: ["runningTimer"],
    queryFn: getRunningTimer,
  });

  if (apps.data && !apps.data.timeTracking) return null;
  const runningHere = timer.data?.taskId === taskId;

  return (
    <div className="border-b border-gray-200 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-gray-700">Time</span>
        <button
          type="button"
          className="rounded bg-violet-600 px-2 py-1 text-white"
          onClick={() => {
            const workspaceId = location.data?.workspaceId;
            if (!workspaceId || !taskId) return;
            const action = runningHere && timer.data ? stopTimer(timer.data.id) : startTimer(workspaceId, taskId);
            void action
              .then(() => queryClient.invalidateQueries({ queryKey: ["runningTimer"] }))
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not update the timer."));
          }}
        >
          {runningHere ? "Stop" : "Start"}
        </button>
      </div>
      {error ? <p className="mt-1 text-red-600">{error}</p> : null}
    </div>
  );
}
