"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, ExternalLink } from "lucide-react";
import { Task } from "@/app/server-actions/types";
import { createClient } from "@/lib/supabase/client";

export default function ActivityView({ tasks, listId }: { tasks: Task[]; listId: string }) {
  const [filter, setFilter] = useState<"all" | "status" | "comment" | "assign">("all");
  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const taskNameMap = new Map(tasks.map((t) => [t.id, t.taskName]));

  const activity = useQuery({
    queryKey: ["listActivity", listId, taskIds.join(",")],
    queryFn: async () => {
      if (taskIds.length === 0) return [];
      const supabase = createClient();
      const { data, error } = await supabase
        .from("task_activity")
        .select("id, action, created_at, task_id, actor_id")
        .in("task_id", taskIds)
        .order("created_at", { ascending: false })
        .limit(60);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(listId),
  });

  const rows = (activity.data ?? []).filter((row) => {
    const action = String(row.action ?? "").toLowerCase();
    if (filter === "all") return true;
    if (filter === "status") return action.includes("status") || action.includes("move");
    if (filter === "comment") return action.includes("comment") || action.includes("mention");
    return action.includes("assign");
  });

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-cu-text">
          <Activity className="h-3.5 w-3.5 text-cu-accent-text" />
          <span>List Activity</span>
        </div>
        <div className="flex items-center gap-1">
          {(["all", "status", "comment", "assign"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setFilter(kind)}
              className={`h-7 rounded-md border px-2.5 capitalize transition-colors ${
                filter === kind
                  ? "border-cu-accent bg-cu-accent-soft font-semibold text-cu-accent-text"
                  : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
              }`}
            >
              {kind}
            </button>
          ))}
        </div>
      </div>

      <ul data-testid="activity-view" className="divide-y divide-cu-border rounded-lg border border-cu-border bg-cu-surface text-xs text-cu-text">
        {rows.map((row) => {
          const tid = String(row.task_id ?? "");
          const tname = taskNameMap.get(tid) ?? "Task";
          return (
            <li key={String(row.id)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-cu-text">{String(row.action)}</span>
                <span className="mx-1.5 text-cu-text-muted">on</span>
                <Link href={`/t/${tid}`} className="inline-flex items-center gap-1 font-medium text-cu-accent-text hover:underline">
                  {tname}
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
              <span className="shrink-0 text-[11px] text-cu-text-muted">
                {row.created_at ? new Date(String(row.created_at)).toLocaleString() : ""}
              </span>
            </li>
          );
        })}
        {rows.length === 0 ? (
          <li className="px-3 py-6 text-center text-cu-text-muted">No matching activity recorded yet.</li>
        ) : null}
      </ul>
    </div>
  );
}
