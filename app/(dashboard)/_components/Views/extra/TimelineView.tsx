"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Task } from "@/app/server-actions/types";
import {
  dateFromDayKey,
  dueDayKey,
  groupTasks,
  shiftDayKey,
  type GroupBy,
} from "@/lib/views/viewState";
import { persistTaskPlacement, taskDue, taskStart } from "@/lib/supabase/views";

/** Packs tasks into non-overlapping horizontal swimlane rows. */
function packLanes(tasks: Task[], origin: string) {
  const lanes: Array<{ endDay: string; items: Array<{ task: Task; start: string; due: string }> }> = [];
  const sorted = [...tasks]
    .map((task) => {
      const due = dueDayKey(taskDue(task)) ?? dueDayKey(taskStart(task)) ?? origin;
      const start = dueDayKey(taskStart(task)) ?? due;
      return { task, start: start <= due ? start : due, due: due >= start ? due : start };
    })
    .sort((a, b) => a.start.localeCompare(b.start));

  for (const item of sorted) {
    const lane = lanes.find((l) => l.endDay < item.start);
    if (lane) {
      lane.items.push(item);
      lane.endDay = item.due;
    } else {
      lanes.push({ endDay: item.due, items: [item] });
    }
  }
  return lanes;
}

export default function TimelineView({
  tasks,
  scale,
  groupBy,
  onSaveConfig,
}: {
  tasks: Task[];
  scale: string;
  groupBy: GroupBy;
  onSaveConfig: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const origin = useMemo(() => {
    const keys = tasks
      .flatMap((t) => [dueDayKey(taskStart(t)), dueDayKey(taskDue(t))])
      .filter((k): k is string => Boolean(k));
    return keys.sort()[0] ?? new Date().toISOString().slice(0, 10);
  }, [tasks]);

  const dayCount = scale === "hours" ? 14 : scale === "days" ? 28 : 42;
  const colW = scale === "hours" ? 64 : scale === "days" ? 36 : 24;
  const days = useMemo(
    () => Array.from({ length: dayCount }, (_, i) => shiftDayKey(origin, i)),
    [origin, dayCount]
  );

  const groups = groupTasks(tasks, groupBy);

  const shiftTask = async (task: Task, deltaDays: number) => {
    if (!task.id || deltaDays === 0) return;
    const due = dueDayKey(taskDue(task)) ?? origin;
    const start = dueDayKey(taskStart(task)) ?? due;
    setError("");
    try {
      await persistTaskPlacement(task.id, {
        startDate: dateFromDayKey(shiftDayKey(start, deltaDays)),
        dueDate: dateFromDayKey(shiftDayKey(due, deltaDays)),
      });
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reschedule task.");
    }
  };

  return (
    <div data-testid="timeline-view" className="space-y-3 p-3 text-xs text-cu-text">
      <div className="flex flex-wrap items-center gap-2">
        <select
          data-testid="timeline-scale"
          aria-label="Timeline scale"
          value={scale}
          onChange={(e) => void onSaveConfig({ timelineScale: e.target.value })}
          className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        >
          <option value="hours">Hours</option>
          <option value="days">Days</option>
          <option value="weeks">Weeks</option>
        </select>

        <select
          data-testid="timeline-group"
          aria-label="Timeline group"
          value={groupBy}
          onChange={(e) => void onSaveConfig({ timelineGroup: e.target.value })}
          className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        >
          <option value="status">Group by status</option>
          <option value="priority">Group by priority</option>
          <option value="assignee">Group by assignee</option>
          <option value="none">No grouping</option>
        </select>
      </div>

      {error ? (
        <p className="text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-cu-border bg-cu-page">
        <div style={{ width: 150 + dayCount * colW }}>
          <div className="flex border-b border-cu-border bg-cu-surface">
            <div className="sticky left-0 z-10 w-[150px] shrink-0 border-r border-cu-border bg-cu-surface px-2.5 py-1.5 font-semibold text-cu-text-secondary">
              Group / Lane
            </div>
            <div className="flex">
              {days.map((day) => (
                <div
                  key={day}
                  className="shrink-0 border-r border-cu-border/40 py-1.5 text-center text-[10px] text-cu-text-muted"
                  style={{ width: colW }}
                >
                  {day.slice(5)}
                </div>
              ))}
            </div>
          </div>

          {groups.map((group) => {
            const lanes = packLanes(group.tasks, origin);
            const rowHeight = Math.max(1, lanes.length) * 32 + 10;
            return (
              <div
                key={group.id}
                className="flex border-b border-cu-border/60"
                style={{ minHeight: rowHeight }}
              >
                <div className="sticky left-0 z-10 flex w-[150px] shrink-0 items-center border-r border-cu-border bg-cu-surface/50 px-2.5 font-semibold text-cu-text">
                  <span className="truncate">{group.label}</span>
                </div>
                <div className="relative flex-1" style={{ width: dayCount * colW }}>
                  {lanes.map((lane, laneIdx) =>
                    lane.items.map(({ task, start, due }) => {
                      const leftDays = Math.max(
                        0,
                        Math.round(
                          (dateFromDayKey(start).getTime() - dateFromDayKey(origin).getTime()) /
                            86_400_000
                        )
                      );
                      const spanDays = Math.max(
                        1,
                        Math.round(
                          (dateFromDayKey(due).getTime() - dateFromDayKey(start).getTime()) /
                            86_400_000
                        ) + 1
                      );
                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragEnd={(e) => {
                            const movedDays = Math.round(e.nativeEvent.offsetX / colW);
                            if (movedDays !== 0) void shiftTask(task, movedDays);
                          }}
                          className="absolute flex h-6 items-center truncate rounded-md bg-cu-accent px-2 text-[11px] font-medium text-white shadow-cu-1 cursor-grab"
                          style={{
                            left: leftDays * colW + 2,
                            top: 5 + laneIdx * 32,
                            width: Math.max(spanDays * colW - 4, 48),
                          }}
                        >
                          <Link href={task.id ? `/t/${task.id}` : "#"} className="truncate hover:underline">
                            {task.taskName}
                          </Link>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
