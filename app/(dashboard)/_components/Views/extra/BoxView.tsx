"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, Clock, User } from "lucide-react";
import { Task } from "@/app/server-actions/types";
import { TaskStatus } from "@/app/(dashboard)/[id]/home/types";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { formatMinutesLabel } from "@/lib/dateHelpers";

export default function BoxView({
  tasks,
  workspaceId,
}: {
  tasks: Task[];
  workspaceId: string;
}) {
  const { data: members = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const boxes = [
    ...members.map((member) => ({
      id: member.id,
      name: member.signUpFullName || member.signUpEmail,
      tasks: tasks.filter((t) => (t.assignees ?? []).some((a) => a.id === member.id)),
    })),
    {
      id: "unassigned",
      name: "Unassigned",
      tasks: tasks.filter((t) => (t.assignees ?? []).length === 0),
    },
  ];

  return (
    <div data-testid="box-view" className="grid gap-4 p-3 sm:grid-cols-2 lg:grid-cols-3 text-cu-text">
      {boxes.map((box) => {
        const doneCount = box.tasks.filter((t) => t.status === TaskStatus.completed).length;
        const activeCount = box.tasks.filter((t) => t.status === TaskStatus.inProgress).length;
        const todoCount = box.tasks.length - doneCount - activeCount;
        const totalMin = box.tasks.reduce((s, t) => s + (t.timeEstimateMinutes ?? 0), 0);

        return (
          <section
            key={box.id}
            data-testid="box-card"
            className="flex flex-col rounded-xl border border-cu-border bg-cu-surface p-3.5 shadow-cu-1 space-y-3"
          >
            <header className="flex items-center justify-between gap-2 border-b border-cu-border pb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-xs font-bold text-cu-accent-text">
                  {box.id === "unassigned" ? (
                    <User className="h-3.5 w-3.5" />
                  ) : (
                    box.name.charAt(0).toUpperCase()
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-cu-text">{box.name}</p>
                  <p className="text-[10px] text-cu-text-muted">
                    {box.tasks.length} tasks · {activeCount} active · {doneCount} done
                  </p>
                </div>
              </div>
              {totalMin > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-cu-page px-1.5 py-0.5 text-[10px] text-cu-text-secondary border border-cu-border">
                  <Clock className="h-3 w-3" />
                  {formatMinutesLabel(totalMin)}
                </span>
              )}
            </header>

            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-cu-page">
              {box.tasks.length > 0 ? (
                <>
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${(doneCount / box.tasks.length) * 100}%` }}
                  />
                  <div
                    className="bg-sky-500"
                    style={{ width: `${(activeCount / box.tasks.length) * 100}%` }}
                  />
                  <div
                    className="bg-cu-border-strong"
                    style={{ width: `${(todoCount / box.tasks.length) * 100}%` }}
                  />
                </>
              ) : null}
            </div>

            <div className="flex-1 space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
              {box.tasks.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-cu-text-muted">No assigned tasks</p>
              ) : (
                box.tasks.map((task) => (
                  <Link
                    key={task.id}
                    href={task.id ? `/t/${task.id}` : "#"}
                    className="flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5 text-xs hover:border-cu-accent/60 hover:bg-cu-hover transition-colors"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {task.status === TaskStatus.completed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
                      )}
                      <span className="truncate font-medium text-cu-text">{task.taskName}</span>
                    </span>
                    <span className="shrink-0 text-[10px] text-cu-text-muted">{task.status}</span>
                  </Link>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
