"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, startOfWeek } from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Globe,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listDocs } from "@/lib/supabase/docs";
import {
  createPlannerTimeblock,
  deletePlannerTimeblock,
  listMeetings,
  listPlannerTimeblocks,
  listWorkspaceTasks,
  updatePlannerTimeblock,
  type PlannerTimeblock,
} from "@/lib/supabase/suite";
import { HubFrame, fieldClass } from "../../_components/Suite/HubFrame";

const HOURS = Array.from({ length: 12 }, (_, index) => index + 8); // 08:00 - 19:00

const TIMEZONES = [
  { id: "local", label: "Local" },
  { id: "UTC", label: "UTC" },
  { id: "America/New_York", label: "New York (ET)" },
  { id: "America/Los_Angeles", label: "Los Angeles (PT)" },
  { id: "Europe/London", label: "London (UK)" },
  { id: "Asia/Tokyo", label: "Tokyo (JST)" },
];

function formatHourInTz(day: Date, hour: number, tz: string) {
  const sample = new Date(day);
  sample.setHours(hour, 0, 0, 0);
  if (tz === "local") return `${String(hour).padStart(2, "0")}:00`;
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
    }).format(sample);
  } catch {
    return `${String(hour).padStart(2, "0")}:00`;
  }
}

export default function PlannerPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<"day" | "week">("week");
  const [cursor, setCursor] = useState(() => new Date());
  const [secondaryTz, setSecondaryTz] = useState("UTC");
  const [focusTitle, setFocusTitle] = useState("");
  const [focusDocId, setFocusDocId] = useState("");
  const [error, setError] = useState("");

  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const docs = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const meetings = useQuery({
    queryKey: ["meetings", workspaceId],
    queryFn: () => listMeetings(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const timeblocks = useQuery({
    queryKey: ["plannerTimeblocks", workspaceId],
    queryFn: () => listPlannerTimeblocks(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const days = useMemo(() => {
    if (mode === "day") return [new Date(cursor)];
    const start = startOfWeek(cursor, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursor, mode]);

  const navigate = (dir: -1 | 0 | 1) => {
    if (dir === 0) {
      setCursor(new Date());
      return;
    }
    setCursor((prev) => addDays(prev, dir * (mode === "week" ? 7 : 1)));
  };

  const scheduleAtSlot = async (
    payload: {
      kind: "task" | "doc" | "block";
      id: string;
      title: string;
    },
    day: Date,
    hour: number
  ) => {
    setError("");
    const start = new Date(day);
    start.setHours(hour, 0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    try {
      if (payload.kind === "block") {
        const existing = (timeblocks.data ?? []).find((b) => b.id === payload.id);
        const durationMs = existing
          ? Math.max(30 * 60 * 1000, new Date(existing.endsAt).getTime() - new Date(existing.startsAt).getTime())
          : 60 * 60 * 1000;
        await updatePlannerTimeblock(payload.id, {
          startsAt: start.toISOString(),
          endsAt: new Date(start.getTime() + durationMs).toISOString(),
        });
      } else {
        await createPlannerTimeblock({
          workspaceId,
          title: payload.title,
          startsAt: start.toISOString(),
          endsAt: end.toISOString(),
          taskId: payload.kind === "task" ? payload.id : null,
          docId: payload.kind === "doc" ? payload.id : null,
          timezone: secondaryTz === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : secondaryTz,
          isFocus: false,
          color: payload.kind === "doc" ? "#0EA5E9" : "#5F55EE",
        });
      }
      await queryClient.invalidateQueries({ queryKey: ["plannerTimeblocks", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not schedule timeblock.");
    }
  };

  const resizeBlock = async (block: PlannerTimeblock, deltaMinutes: number) => {
    setError("");
    const startMs = new Date(block.startsAt).getTime();
    const endMs = new Date(block.endsAt).getTime();
    const nextEndMs = Math.max(startMs + 30 * 60 * 1000, endMs + deltaMinutes * 60 * 1000);
    try {
      await updatePlannerTimeblock(block.id, { endsAt: new Date(nextEndMs).toISOString() });
      await queryClient.invalidateQueries({ queryKey: ["plannerTimeblocks", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not resize timeblock.");
    }
  };

  const addFocusBlock = async () => {
    if (!focusTitle.trim() || !workspaceId) return;
    setError("");
    const start = new Date(days[0]);
    start.setHours(9, 0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    try {
      await createPlannerTimeblock({
        workspaceId,
        title: focusTitle.trim(),
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        docId: focusDocId || null,
        timezone: secondaryTz === "local" ? "UTC" : secondaryTz,
        isFocus: true,
        color: "#10B981",
      });
      setFocusTitle("");
      setFocusDocId("");
      await queryClient.invalidateQueries({ queryKey: ["plannerTimeblocks", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add focus block.");
    }
  };

  const blockedTaskIds = useMemo(
    () => new Set((timeblocks.data ?? []).map((b) => b.taskId).filter(Boolean)),
    [timeblocks.data]
  );

  return (
    <HubFrame
      title="Planner"
      subtitle="Timeblock your week, drag backlog tasks onto hours, and compare timezones."
      error={error || (timeblocks.error instanceof Error ? timeblocks.error.message : "")}
      actions={
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="inline-flex items-center rounded-md border border-cu-border bg-cu-surface">
            <button
              type="button"
              data-testid="planner-prev"
              aria-label="Previous period"
              onClick={() => navigate(-1)}
              className="inline-flex h-7 w-7 items-center justify-center text-cu-text-secondary hover:bg-cu-hover"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="planner-today"
              onClick={() => navigate(0)}
              className="h-7 px-2.5 font-medium text-cu-text hover:bg-cu-hover"
            >
              Today
            </button>
            <button
              type="button"
              data-testid="planner-next"
              aria-label="Next period"
              onClick={() => navigate(1)}
              className="inline-flex h-7 w-7 items-center justify-center text-cu-text-secondary hover:bg-cu-hover"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <span data-testid="planner-range" className="px-1 font-semibold text-cu-text">
            {mode === "week"
              ? `${format(days[0], "MMM d")} – ${format(days[days.length - 1], "MMM d, yyyy")}`
              : format(days[0], "EEE, MMM d, yyyy")}
          </span>

          <div className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2">
            <Globe className="h-3 w-3 text-cu-text-muted" />
            <select
              aria-label="Secondary timezone"
              value={secondaryTz}
              onChange={(e) => setSecondaryTz(e.target.value)}
              className="h-7 bg-transparent text-xs text-cu-text focus:outline-none"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex rounded-md border border-cu-border bg-cu-surface p-0.5">
            <button
              type="button"
              data-testid="planner-mode-day"
              onClick={() => setMode("day")}
              className={`h-6 rounded px-2.5 font-medium ${
                mode === "day" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:text-cu-text"
              }`}
            >
              Day
            </button>
            <button
              type="button"
              data-testid="planner-mode-week"
              onClick={() => setMode("week")}
              className={`h-6 rounded px-2.5 font-medium ${
                mode === "week" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:text-cu-text"
              }`}
            >
              Week
            </button>
          </div>
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        {/* Left Backlog & Focus Block Creator */}
        <aside className="space-y-4 rounded-xl border border-cu-border bg-cu-surface p-3 text-xs">
          <div className="space-y-1.5 border-b border-cu-border pb-3">
            <p className="flex items-center gap-1 font-semibold text-cu-text">
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              New Focus Block
            </p>
            <input
              data-testid="planner-focus-title"
              className={`${fieldClass} w-full`}
              value={focusTitle}
              onChange={(e) => setFocusTitle(e.target.value)}
              placeholder="Deep work block…"
              aria-label="Focus block title"
            />
            <select
              className={`${fieldClass} w-full`}
              value={focusDocId}
              onChange={(e) => setFocusDocId(e.target.value)}
              aria-label="Link doc to focus block"
            >
              <option value="">Link Doc (optional)</option>
              {(docs.data ?? [])
                .filter((d) => !d.isTemplate)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
            </select>
            <button
              type="button"
              data-testid="planner-focus-add"
              onClick={() => void addFocusBlock()}
              className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-md bg-cu-accent font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Focus Block
            </button>
          </div>

          <div className="space-y-1.5">
            <p className="font-semibold text-cu-text">Task Backlog (Drag onto grid)</p>
            <div className="max-h-[420px] space-y-1.5 overflow-y-auto custom-scrollbar">
              {(tasks.data ?? []).slice(0, 30).map((task) => (
                <div
                  key={task.id}
                  draggable
                  data-testid="planner-backlog-task"
                  data-task-name={task.name}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(
                      "application/x-cu-planner",
                      JSON.stringify({ kind: "task", id: task.id, title: task.name })
                    );
                  }}
                  className="cursor-grab rounded-lg border border-cu-border bg-cu-page px-2.5 py-2 hover:border-cu-accent active:cursor-grabbing"
                >
                  <p className="truncate font-medium text-cu-text">{task.name}</p>
                  <p className="mt-0.5 text-[10px] text-cu-text-muted">
                    {task.status} {blockedTaskIds.has(task.id) ? "· Scheduled" : ""}
                  </p>
                </div>
              ))}
              {(tasks.data ?? []).length === 0 ? (
                <p className="text-cu-text-muted">No tasks in workspace yet.</p>
              ) : null}
            </div>
          </div>
        </aside>

        {/* Right Week / Day Timeblocking Grid */}
        <div className="overflow-x-auto custom-scrollbar">
          <div className={`grid gap-2 min-w-[680px] ${mode === "week" ? "grid-cols-7" : "grid-cols-1"}`}>
            {days.map((day) => {
              const dayKey = format(day, "yyyy-MM-dd");
              const isToday = dayKey === format(new Date(), "yyyy-MM-dd");
              const dayMeetings = (meetings.data ?? []).filter(
                (m) => m.startsAt && format(new Date(m.startsAt), "yyyy-MM-dd") === dayKey
              );

              return (
                <section
                  key={dayKey}
                  data-testid={`planner-day-${dayKey}`}
                  className={`rounded-xl border p-2 ${
                    isToday ? "border-cu-accent bg-cu-accent-soft/15" : "border-cu-border bg-cu-surface/40"
                  }`}
                >
                  <h2 className="mb-1.5 flex items-center justify-between text-xs font-semibold text-cu-text">
                    <span>{format(day, "EEE d")}</span>
                    <span className="text-[10px] font-normal text-cu-text-muted">{format(day, "MMM")}</span>
                  </h2>

                  {dayMeetings.map((meeting) => (
                    <Link
                      key={meeting.id}
                      href={`/${workspaceId}/syncup/${meeting.id}`}
                      className="mb-1 block truncate rounded bg-sky-500/15 px-1.5 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:underline"
                    >
                      SyncUp: {meeting.title}
                    </Link>
                  ))}

                  <div className="space-y-1">
                    {HOURS.map((hour) => {
                      const slotBlocks = (timeblocks.data ?? []).filter((b) => {
                        const dt = new Date(b.startsAt);
                        return format(dt, "yyyy-MM-dd") === dayKey && dt.getHours() === hour;
                      });

                      return (
                        <div
                          key={hour}
                          data-testid={`planner-slot-${dayKey}-${hour}`}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={(event) => {
                            event.preventDefault();
                            const raw = event.dataTransfer.getData("application/x-cu-planner");
                            if (!raw) return;
                            try {
                              const parsed = JSON.parse(raw) as {
                                kind: "task" | "doc" | "block";
                                id: string;
                                title: string;
                              };
                              void scheduleAtSlot(parsed, day, hour);
                            } catch {
                              // Ignore malformed drag payload
                            }
                          }}
                          className="min-h-[42px] rounded-md border border-dashed border-cu-border/80 bg-cu-page/70 p-1 transition-colors hover:border-cu-accent/60"
                        >
                          <div className="flex items-center justify-between text-[9px] text-cu-text-muted">
                            <span>{String(hour).padStart(2, "0")}:00</span>
                            {secondaryTz !== "local" ? (
                              <span>{formatHourInTz(day, hour, secondaryTz)}</span>
                            ) : null}
                          </div>

                          {slotBlocks.map((block) => {
                            const mins = Math.round(
                              (new Date(block.endsAt).getTime() - new Date(block.startsAt).getTime()) / 60000
                            );
                            return (
                              <div
                                key={block.id}
                                draggable
                                data-testid="planner-timeblock"
                                data-title={block.title}
                                onDragStart={(event) => {
                                  event.dataTransfer.setData(
                                    "application/x-cu-planner",
                                    JSON.stringify({ kind: "block", id: block.id, title: block.title })
                                  );
                                }}
                                style={{ borderLeftColor: block.color || "#5F55EE" }}
                                className="mt-1 cursor-grab rounded border border-cu-border border-l-4 bg-cu-surface p-1.5 text-[11px] shadow-cu-1"
                              >
                                <div className="flex items-start justify-between gap-1">
                                  {block.taskId ? (
                                    <Link
                                      href={`/t/${block.taskId}`}
                                      className="truncate font-semibold text-cu-text hover:text-cu-accent-text hover:underline"
                                    >
                                      {block.title}
                                    </Link>
                                  ) : block.docId ? (
                                    <Link
                                      href={`/${workspaceId}/docs/${block.docId}`}
                                      className="inline-flex items-center gap-0.5 truncate font-semibold text-cu-text hover:text-cu-accent-text hover:underline"
                                    >
                                      <FileText className="h-2.5 w-2.5 shrink-0" />
                                      <span className="truncate">{block.title}</span>
                                    </Link>
                                  ) : (
                                    <span className="truncate font-semibold text-cu-text">{block.title}</span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Delete ${block.title}`}
                                    onClick={() =>
                                      void deletePlannerTimeblock(block.id).then(() =>
                                        queryClient.invalidateQueries({ queryKey: ["plannerTimeblocks", workspaceId] })
                                      )
                                    }
                                    className="text-cu-text-muted hover:text-red-500"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                                <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-cu-text-muted">
                                  <span className="inline-flex items-center gap-0.5">
                                    <Clock className="h-2.5 w-2.5" />
                                    {mins}m{block.isFocus ? " · Focus" : ""}
                                  </span>
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      title="Shorten 30m"
                                      onClick={() => void resizeBlock(block, -30)}
                                      className="rounded border border-cu-border px-1 hover:bg-cu-hover"
                                    >
                                      -30
                                    </button>
                                    <button
                                      type="button"
                                      title="Extend 30m"
                                      onClick={() => void resizeBlock(block, 30)}
                                      className="rounded border border-cu-border px-1 hover:bg-cu-hover"
                                    >
                                      +30
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </HubFrame>
  );
}
