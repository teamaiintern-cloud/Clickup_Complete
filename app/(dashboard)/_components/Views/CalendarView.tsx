"use client";

import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import {
  addDays,
  addMonths,
  addWeeks,
  format,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Task } from "@/app/server-actions/types";
import { persistTaskPlacement, taskDue } from "@/lib/supabase/views";
import {
  agendaOccurrenceDays,
  dateAtLocalHour,
  dateFromDayKey,
  dueDayKey,
  localDayKey,
  localHour,
  shiftDayKey,
} from "@/lib/views/viewState";
import { createClient } from "@/lib/supabase/client";
import { useData } from "@/context/DataProvider/DataProvider";
import { requireCurrentUserId } from "@/lib/supabase/auth";

type CalendarMode = "month" | "week" | "4day" | "day" | "agenda";

function toLocalDate(dayKey: string): Date {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function toDayKey(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function monthGrid(anchorKey: string): string[] {
  const first = startOfMonth(toLocalDate(anchorKey));
  const gridStart = startOfWeek(first, { weekStartsOn: 0 });
  return Array.from({ length: 42 }, (_, idx) => toDayKey(addDays(gridStart, idx)));
}

function weekGrid(anchorKey: string, count = 7): string[] {
  const base =
    count === 7
      ? startOfWeek(toLocalDate(anchorKey), { weekStartsOn: 0 })
      : toLocalDate(anchorKey);
  return Array.from({ length: count }, (_, idx) => toDayKey(addDays(base, idx)));
}

function agendaDays(task: Task) {
  const start = dueDayKey(taskDue(task));
  if (!start) return [];
  return agendaOccurrenceDays(
    start,
    String(task.recurrenceRule || ""),
    new Date().toISOString().slice(0, 10)
  );
}

function spanDays(task: Task) {
  const due = dueDayKey(taskDue(task));
  const start = dueDayKey(task.startDate instanceof Date ? task.startDate : null);
  if (!due) return [];
  if (!start || start >= due) return [due];
  const days: string[] = [];
  let cursor = start;
  for (let index = 0; index < 45 && cursor <= due; index += 1) {
    days.push(cursor);
    cursor = shiftDayKey(cursor, 1);
  }
  return days;
}

export default function CalendarView({ tasks }: { tasks: Task[] }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<CalendarMode>("month");
  const [anchor, setAnchor] = useState(() => localDayKey(new Date()));
  const [selectedUnscheduledId, setSelectedUnscheduledId] = useState<string>("");
  const [popoverDay, setPopoverDay] = useState<string | null>(null);
  const [popoverTitle, setPopoverTitle] = useState("");
  const [error, setError] = useState("");
  const { listId } = useData();

  const days = useMemo(() => {
    if (mode === "month") return monthGrid(anchor);
    if (mode === "week") return weekGrid(anchor, 7);
    if (mode === "4day") return weekGrid(anchor, 4);
    return [anchor];
  }, [mode, anchor]);

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) {
      for (const key of spanDays(task)) {
        map.set(key, [...(map.get(key) ?? []), task]);
      }
    }
    return map;
  }, [tasks]);

  const unscheduled = tasks.filter((task) => !dueDayKey(taskDue(task)));
  const overdue = tasks.filter((task) => {
    const day = dueDayKey(taskDue(task));
    return Boolean(day && day < new Date().toISOString().slice(0, 10) && task.status !== "Completed");
  });

  const stepAnchor = (direction: -1 | 1) => {
    const base = toLocalDate(anchor);
    if (mode === "month") {
      setAnchor(toDayKey(direction > 0 ? addMonths(base, 1) : subMonths(base, 1)));
    } else if (mode === "week") {
      setAnchor(toDayKey(direction > 0 ? addWeeks(base, 1) : subWeeks(base, 1)));
    } else if (mode === "4day") {
      setAnchor(toDayKey(direction > 0 ? addDays(base, 4) : subDays(base, 4)));
    } else {
      setAnchor(toDayKey(direction > 0 ? addDays(base, 1) : subDays(base, 1)));
    }
  };

  const createOnDay = async (day: string, customName?: string) => {
    if (!listId) return;
    setError("");
    try {
      const userId = await requireCurrentUserId();
      const supabase = createClient();
      const { error: err } = await supabase.from("tasks").insert({
        list_id: listId,
        creator_id: userId,
        task_name: (customName || "").trim() || `Task ${day}`,
        status: "todo",
        due_date: dateFromDayKey(day).toISOString(),
      });
      if (err) throw new Error(err.message);
      setPopoverDay(null);
      setPopoverTitle("");
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create task.");
    }
  };

  const resizeEdge = (
    task: Task,
    edge: "start" | "due",
    event: ReactPointerEvent<HTMLButtonElement>
  ) => {
    if (!task.id) return;
    const originX = event.clientX;
    const original =
      edge === "start"
        ? dueDayKey(task.startDate instanceof Date ? task.startDate : null)
        : dueDayKey(taskDue(task));
    const finish = (end: PointerEvent) => {
      if (!original) return;
      const diff = Math.round((end.clientX - originX) / 36);
      if (diff === 0) return;
      const next = dateFromDayKey(shiftDayKey(original, diff));
      void persistTaskPlacement(
        task.id || "",
        edge === "start" ? { startDate: next } : { dueDate: next }
      )
        .then(() => queryClient.invalidateQueries({ queryKey: ["tasks"] }))
        .catch((caught) =>
          setError(caught instanceof Error ? caught.message : "Could not resize the task.")
        );
    };
    window.addEventListener("pointerup", finish, { once: true });
  };

  const rescheduleAtHour = async (task: Task, dayKey: string, hour: number) => {
    if (!task.id) return;
    setError("");
    try {
      const due = dateAtLocalHour(dayKey, hour);
      await persistTaskPlacement(task.id, { dueDate: due });
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reschedule the task.");
    }
  };

  const reschedule = async (task: Task, dayKey: string) => {
    if (!task.id) return;
    setError("");
    try {
      const due = dateFromDayKey(dayKey);
      const start = task.startDate instanceof Date ? addDays(task.startDate, 0) : null;
      await persistTaskPlacement(task.id, {
        dueDate: due,
        ...(start ? {} : { startDate: due }),
      });
      setSelectedUnscheduledId("");
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reschedule the task.");
    }
  };

  const handleDayClick = (day: string) => {
    if (selectedUnscheduledId) {
      const target = tasks.find((t) => t.id === selectedUnscheduledId);
      if (target) {
        void reschedule(target, day);
        return;
      }
    }
    setPopoverDay(popoverDay === day ? null : day);
    setPopoverTitle("");
  };

  const anchorLabel =
    mode === "month"
      ? format(toLocalDate(anchor), "MMMM yyyy")
      : format(toLocalDate(anchor), "MMM d, yyyy");

  return (
    <div data-testid="calendar-view" className="p-3 text-cu-text space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["month", "Month"],
            ["week", "Week"],
            ["4day", "4-Day"],
            ["day", "Day"],
            ["agenda", "Agenda"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`calendar-mode-${id}`}
            className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
              mode === id
                ? "bg-cu-accent text-white"
                : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            }`}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}

        <div className="ml-1 inline-flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => stepAnchor(-1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="h-7 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
            onClick={() => setAnchor(localDayKey(new Date()))}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => stepAnchor(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="ml-2 text-xs font-semibold text-cu-text">{anchorLabel}</span>
        {selectedUnscheduledId && (
          <span className="ml-auto rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-cu-accent-text">
            Click any day cell to schedule selected task
          </span>
        )}
      </div>

      {mode === "day" ? (
        <div data-testid="calendar-day-scale" className="rounded-lg border border-cu-border bg-cu-page overflow-hidden">
          <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-3 py-2 text-xs">
            <span className="font-semibold">{anchor}</span>
            <button
              type="button"
              data-testid="calendar-create"
              onClick={() => void createOnDay(anchor)}
              className="inline-flex items-center gap-1 rounded bg-cu-accent px-2 py-0.5 text-[11px] font-semibold text-white"
            >
              <Plus className="h-3 w-3" /> Create
            </button>
          </div>
          {Array.from({ length: 24 }, (_, hour) => (
            <div
              key={hour}
              className="flex min-h-8 border-t border-cu-border/60"
              data-testid={`calendar-hour-${hour}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                const taskId = event.dataTransfer.getData("text/plain");
                const task = tasks.find((item) => item.id === taskId);
                if (task) void rescheduleAtHour(task, anchor, hour);
              }}
            >
              <span className="w-14 shrink-0 px-2 py-1 text-[10px] text-cu-text-muted">
                {String(hour).padStart(2, "0")}:00
              </span>
              <div className="flex flex-1 flex-wrap gap-1 py-1 pr-2">
                {tasks
                  .filter((task) => {
                    const due = taskDue(task);
                    return Boolean(due && localDayKey(due) === anchor && localHour(due) === hour);
                  })
                  .map((task) => (
                    <Link
                      key={task.id}
                      href={task.id ? `/t/${task.id}` : "#"}
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData("text/plain", task.id || "")}
                      data-testid="calendar-chip"
                      className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-cu-accent-text hover:underline"
                    >
                      {task.taskName}
                    </Link>
                  ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {mode === "agenda" ? (
        <div data-testid="calendar-agenda" className="space-y-2 text-xs">
          {Array.from(new Set(tasks.flatMap((task) => agendaDays(task))))
            .sort()
            .map((day) => (
              <section key={day} className="rounded-lg border border-cu-border bg-cu-surface p-2.5">
                <h3 className="mb-1 text-xs font-semibold text-cu-text-secondary">{day}</h3>
                <div className="space-y-1">
                  {tasks
                    .filter((task) => agendaDays(task).includes(day))
                    .map((task) => (
                      <Link
                        key={`${task.id}-${day}`}
                        href={task.id ? `/t/${task.id}` : "#"}
                        className="block font-medium text-cu-text hover:text-cu-accent-text"
                      >
                        {task.taskName}
                      </Link>
                    ))}
                </div>
              </section>
            ))}
        </div>
      ) : null}

      {mode !== "agenda" && mode !== "day" && (
        <div
          className={`grid gap-1.5 ${
            mode === "4day"
              ? "grid-cols-1 sm:grid-cols-4"
              : mode === "month"
                ? "grid-cols-7"
                : "grid-cols-1 sm:grid-cols-7"
          }`}
        >
          {days.map((day) => {
            const dayTasks = byDay.get(day) ?? [];
            const isToday = day === localDayKey(new Date());
            const isPopoverOpen = popoverDay === day;
            return (
              <div
                key={day}
                data-testid={`calendar-day-${day}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  const taskId = event.dataTransfer.getData("text/plain");
                  const task = tasks.find((item) => item.id === taskId);
                  if (task) void reschedule(task, day);
                }}
                onClick={() => handleDayClick(day)}
                className={`relative min-h-[84px] cursor-pointer rounded-lg border p-1.5 text-left transition-colors ${
                  isToday
                    ? "border-cu-accent bg-cu-accent-soft/15"
                    : "border-cu-border bg-cu-page hover:border-cu-border-strong"
                }`}
              >
                <span className="flex items-center justify-between text-[10px] text-cu-text-muted">
                  <span className={isToday ? "font-bold text-cu-accent-text" : ""}>
                    {day.slice(8)}
                  </span>
                  <button
                    type="button"
                    data-testid="calendar-create"
                    className="rounded px-1 text-[10px] hover:bg-cu-hover hover:text-cu-text"
                    onClick={(event) => {
                      event.stopPropagation();
                      void createOnDay(day);
                    }}
                  >
                    Create
                  </button>
                </span>

                {isPopoverOpen && (
                  <form
                    data-testid="calendar-inline-popover"
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void createOnDay(day, popoverTitle);
                    }}
                    className="mt-1 space-y-1 rounded-md border border-cu-accent bg-cu-elevated p-1.5 shadow-cu-3"
                  >
                    <input
                      autoFocus
                      value={popoverTitle}
                      onChange={(e) => setPopoverTitle(e.target.value)}
                      placeholder="New task title..."
                      className="h-6 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text focus:border-cu-accent focus:outline-none"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="submit"
                        className="h-5 rounded bg-cu-accent px-2 text-[10px] font-semibold text-white"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setPopoverDay(null)}
                        className="h-5 rounded border border-cu-border px-1.5 text-[10px] text-cu-text-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="mt-1 flex flex-col gap-1">
                  {dayTasks.map((task) => (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={(event) =>
                        event.dataTransfer.setData("text/plain", task.id || "")
                      }
                      data-testid="calendar-chip"
                      data-task-name={task.taskName}
                      onClick={(event) => event.stopPropagation()}
                      className="flex items-center gap-1 truncate rounded bg-cu-accent-soft px-1.5 py-0.5 text-[11px] text-cu-accent-text"
                    >
                      {dueDayKey(task.startDate instanceof Date ? task.startDate : null) === day ? (
                        <button
                          type="button"
                          data-testid="calendar-edge-start"
                          title="Drag to resize start date"
                          className="shrink-0 cursor-ew-resize text-[9px] opacity-70 hover:opacity-100"
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            resizeEdge(task, "start", event);
                          }}
                        >
                          ◀
                        </button>
                      ) : null}
                      <Link
                        href={task.id ? `/t/${task.id}` : "#"}
                        className="truncate font-medium hover:underline"
                      >
                        {task.taskName}
                      </Link>
                      {dueDayKey(taskDue(task)) === day ? (
                        <button
                          type="button"
                          data-testid="calendar-edge-due"
                          title="Drag to resize due date"
                          className="ml-auto shrink-0 cursor-ew-resize text-[9px] opacity-70 hover:opacity-100"
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            resizeEdge(task, "due", event);
                          }}
                        >
                          ▶
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div
          data-testid="calendar-overdue"
          className="rounded-lg border border-cu-border bg-cu-surface p-2.5"
        >
          <p className="mb-1 text-xs font-semibold text-red-500">Overdue ({overdue.length})</p>
          {overdue.length === 0 ? (
            <p className="text-[11px] text-cu-text-muted">No overdue tasks.</p>
          ) : (
            <div className="space-y-1">
              {overdue.map((task) => (
                <Link
                  key={task.id}
                  href={task.id ? `/t/${task.id}` : "#"}
                  className="block truncate text-xs font-medium text-cu-text hover:text-cu-accent-text"
                >
                  {task.taskName}
                </Link>
              ))}
            </div>
          )}
        </div>

        <div
          data-testid="calendar-unscheduled"
          className="rounded-lg border border-dashed border-cu-border bg-cu-surface/60 p-2.5"
        >
          <p className="mb-1 text-xs font-semibold text-cu-text-secondary">
            Unscheduled ({unscheduled.length}) — click or drag onto a day
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {unscheduled.map((task) => (
              <button
                key={task.id}
                type="button"
                draggable
                onDragStart={(event) => event.dataTransfer.setData("text/plain", task.id || "")}
                data-testid="calendar-chip"
                data-task-name={task.taskName}
                onClick={() =>
                  setSelectedUnscheduledId(selectedUnscheduledId === task.id ? "" : task.id || "")
                }
                className={`rounded-md border px-2 py-0.5 text-xs transition-colors ${
                  selectedUnscheduledId === task.id
                    ? "border-cu-accent bg-cu-accent text-white font-semibold"
                    : "border-cu-border bg-cu-page text-cu-text hover:bg-cu-hover"
                }`}
              >
                {task.taskName}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <p className="text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
