"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRunningTimer, startTimer, stopTimer } from "@/lib/supabase/suite";

function formatElapsed(seconds: number) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function HeaderTimer({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const timer = useQuery({
    queryKey: ["runningTimer"],
    queryFn: getRunningTimer,
    enabled: Boolean(workspaceId),
  });

  const isRunning = Boolean(timer.data);
  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  const elapsed = timer.data
    ? Math.max(0, Math.floor((now - Date.parse(timer.data.startedAt)) / 1000))
    : 0;
  const label = formatElapsed(elapsed);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["runningTimer"] }),
      queryClient.invalidateQueries({ queryKey: ["timeEntries", workspaceId] }),
    ]);

  return (
    <div className="hidden items-center gap-1 sm:flex">
      {timer.data ? (
        <button
          type="button"
          className="h-7 rounded-md bg-cu-accent px-2 text-[11px] font-semibold text-white"
          onClick={() => {
            void stopTimer(timer.data!.id)
              .then(invalidate)
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not stop the timer."));
          }}
        >
          {label}
        </button>
      ) : (
        <button
          type="button"
          className="h-7 rounded-md border border-cu-topbar-border px-2 text-[11px] text-cu-topbar-text"
          onClick={() => {
            if (!workspaceId) return;
            void startTimer(workspaceId, null)
              .then(invalidate)
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not start the timer."));
          }}
        >
          Timer
        </button>
      )}
      {timer.data?.taskId ? (
        <Link href={`/t/${timer.data.taskId}`} className="text-[11px] text-cu-topbar-text">
          Task
        </Link>
      ) : null}
      {error ? <span className="max-w-[120px] truncate text-[10px] text-red-300">{error}</span> : null}
    </div>
  );
}
