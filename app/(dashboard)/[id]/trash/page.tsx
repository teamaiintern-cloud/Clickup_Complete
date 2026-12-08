"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listTrash } from "@/lib/supabase/shell";
import { permanentlyDeleteTask, restoreTrashedTask } from "@/lib/supabase/phase5";
import { HubFrame } from "../../_components/Suite/HubFrame";

export default function TrashPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [error, setError] = useState("");

  const trash = useQuery({
    queryKey: ["trash", workspaceId],
    queryFn: () => listTrash(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["trash", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
    ]);

  return (
    <HubFrame
      title="Trash"
      subtitle="Restore deleted tasks back to their Lists or permanently remove them."
      error={error || (trash.error instanceof Error ? trash.error.message : "")}
    >
      {(trash.data ?? []).length === 0 ? (
        <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-8 text-center text-xs text-cu-text-muted">
          Trash is empty.
        </div>
      ) : (
        <ul className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface text-xs">
          {(trash.data ?? []).map((task) => (
            <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <Link href={`/t/${task.id}`} className="font-medium text-cu-text hover:text-cu-accent-text hover:underline">
                  {task.name}
                </Link>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 py-1 text-xs font-medium text-cu-text hover:bg-cu-hover"
                  onClick={() => {
                    setError("");
                    void restoreTrashedTask(task.id)
                      .then(refresh)
                      .catch((c) => setError(c instanceof Error ? c.message : "Could not restore task."));
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restore
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-red-500/30 px-2.5 py-1 text-xs font-medium text-red-500 hover:bg-red-500/10"
                  onClick={() => {
                    setError("");
                    void permanentlyDeleteTask(task.id)
                      .then(refresh)
                      .catch((c) => setError(c instanceof Error ? c.message : "Could not delete task."));
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Forever
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </HubFrame>
  );
}
