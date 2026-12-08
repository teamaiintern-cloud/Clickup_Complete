"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { BookmarkPlus, ChevronLeft, ChevronRight, Download, Trash2 } from "lucide-react";
import { Task } from "@/app/server-actions/types";
import {
  createGanttBaseline,
  deleteGanttBaseline,
  listGanttBaselines,
  listViewDependencies,
  patchSavedView,
  persistTaskPlacement,
  setTaskBaseline,
  taskDue,
  taskStart,
} from "@/lib/supabase/views";
import {
  dateFromDayKey,
  dragWeekdayRange,
  dueDayKey,
  shiftDayKey,
} from "@/lib/views/viewState";
import {
  cascadeDependencyShifts,
  computeCriticalPathAndSlack,
  diffDayKeys,
  type GanttDependencyEdge,
  type GanttTaskSpan,
} from "@/lib/views/ganttMath";
import { canvasToVisualPdf } from "@/lib/pdf/visualPdf";
import { useData } from "@/context/DataProvider/DataProvider";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useViewControls } from "./ViewControls";

const DAY_PX = {
  day: 36,
  week: 20,
  month: 12,
  quarter: 7,
} as const;

const ROW_H = 38;
const HEADER_H = 44;

function barRange(task: Task, origin: string) {
  const due = dueDayKey(taskDue(task)) ?? dueDayKey(taskStart(task)) ?? origin;
  const start = dueDayKey(taskStart(task)) ?? due;
  const safeStart = start <= due ? start : due;
  const safeDue = due >= safeStart ? due : safeStart;
  const left = diffDayKeys(origin, safeStart);
  const span = Math.max(1, diffDayKeys(safeStart, safeDue) + 1);
  return { start: safeStart, due: safeDue, left, span };
}

export default function GanttView({ tasks }: { tasks: Task[] }) {
  const queryClient = useQueryClient();
  const controls = useViewControls();
  const { listId } = useData();
  const { workspaceId } = useGetCurrentWorkspace();
  const selected = controls?.savedViews.find((view) => view.id === controls.selectedId);

  const [scale, setScale] = useState<"day" | "week" | "month" | "quarter">("day");
  const [originOffsetDays, setOriginOffsetDays] = useState(0);
  const [baselineName, setBaselineName] = useState("");
  const [activeBaselineId, setActiveBaselineId] = useState<string>("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const zoom = selected?.config.ganttZoom;
    if (zoom === "day" || zoom === "week" || zoom === "month" || zoom === "quarter") {
      setScale(zoom);
    }
  }, [selected?.id, selected?.config.ganttZoom]);

  const chooseScale = (next: "day" | "week" | "month" | "quarter") => {
    setScale(next);
    if (selected) {
      void patchSavedView(selected.id, { config: { ...selected.config, ganttZoom: next } });
    }
  };

  const ids = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const dependencies = useQuery({
    queryKey: ["viewDependencies", ids.join(",")],
    queryFn: () => listViewDependencies(ids),
    enabled: ids.length > 0,
  });

  const baselinesQuery = useQuery({
    queryKey: ["ganttBaselines", workspaceId, listId],
    queryFn: () => listGanttBaselines(workspaceId || "", listId || null),
    enabled: Boolean(workspaceId),
  });

  const baseOrigin = useMemo(() => {
    const keys = tasks
      .flatMap((task) => [dueDayKey(taskDue(task)), dueDayKey(taskStart(task))])
      .filter((key): key is string => Boolean(key));
    const today = new Date().toISOString().slice(0, 10);
    const earliest = keys.sort()[0] ?? today;
    return shiftDayKey(earliest, -2);
  }, [tasks]);

  const origin = shiftDayKey(baseOrigin, originOffsetDays);
  const width = DAY_PX[scale];
  const dayCount = scale === "day" ? 45 : scale === "week" ? 75 : scale === "month" ? 120 : 180;

  const dayKeys = useMemo(
    () => Array.from({ length: dayCount }, (_, i) => shiftDayKey(origin, i)),
    [origin, dayCount]
  );

  // Month header spans
  const monthSpans = useMemo(() => {
    const spans: Array<{ label: string; startIdx: number; count: number }> = [];
    for (let i = 0; i < dayKeys.length; i += 1) {
      const ym = dayKeys[i].slice(0, 7);
      const label = format(addDays(dateFromDayKey(origin), i), "MMMM yyyy");
      const last = spans[spans.length - 1];
      if (last && last.label === label) {
        last.count += 1;
      } else {
        spans.push({ label: label || ym, startIdx: i, count: 1 });
      }
    }
    return spans;
  }, [dayKeys, origin]);

  const taskSpans: GanttTaskSpan[] = useMemo(
    () =>
      tasks
        .filter((t): t is Task & { id: string } => Boolean(t.id))
        .map((t) => {
          const r = barRange(t, origin);
          return { id: t.id, startDay: r.start, dueDay: r.due };
        }),
    [tasks, origin]
  );

  const ganttEdges: GanttDependencyEdge[] = useMemo(
    () =>
      (dependencies.data ?? [])
        .filter(
          (edge) =>
            edge.targetTaskId &&
            (edge.relationType === "blocking" || edge.relationType === "waiting_on")
        )
        .map((edge) =>
          edge.relationType === "waiting_on"
            ? {
                id: edge.id,
                sourceId: edge.targetTaskId!,
                targetId: edge.sourceTaskId,
                dependencyType: edge.dependencyType,
                lagDays: edge.lagDays,
              }
            : {
                id: edge.id,
                sourceId: edge.sourceTaskId,
                targetId: edge.targetTaskId!,
                dependencyType: edge.dependencyType,
                lagDays: edge.lagDays,
              }
        ),
    [dependencies.data]
  );

  const analysis = useMemo(
    () => computeCriticalPathAndSlack(taskSpans, ganttEdges),
    [taskSpans, ganttEdges]
  );

  const activeBaseline = useMemo(() => {
    const list = baselinesQuery.data ?? [];
    if (!activeBaselineId) return null;
    return list.find((b) => b.id === activeBaselineId) ?? null;
  }, [baselinesQuery.data, activeBaselineId]);

  const baselineMap = useMemo(() => {
    const map = new Map<string, { start: string | null; due: string | null }>();
    if (!activeBaseline) return map;
    for (const snap of activeBaseline.snapshots) {
      map.set(snap.task_id, {
        start: snap.start_date ? snap.start_date.slice(0, 10) : null,
        due: snap.due_date ? snap.due_date.slice(0, 10) : null,
      });
    }
    return map;
  }, [activeBaseline]);

  const persistWithCascade = async (task: Task, newStart: string, newDue: string) => {
    if (!task.id) return;
    setError("");
    setNotice("");
    try {
      const cascaded = cascadeDependencyShifts(
        taskSpans,
        ganttEdges,
        task.id,
        newStart,
        newDue
      );
      await persistTaskPlacement(task.id, {
        startDate: dateFromDayKey(newStart),
        dueDate: dateFromDayKey(newDue),
      });
      if (cascaded.length > 0) {
        await Promise.all(
          cascaded.map((shift) =>
            persistTaskPlacement(shift.id, {
              startDate: dateFromDayKey(shift.startDay),
              dueDate: dateFromDayKey(shift.dueDay),
            })
          )
        );
        setNotice(`Shifted ${cascaded.length} dependent task${cascaded.length > 1 ? "s" : ""} automatically.`);
      }
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update schedule.");
    }
  };

  const moveBar = async (task: Task, daysDelta: number) => {
    if (!task.id || daysDelta === 0) return;
    const range = barRange(task, origin);
    const next = dragWeekdayRange(range.start, range.due, daysDelta);
    await persistWithCascade(task, next.start, next.due);
  };

  const resizeBarEdge = async (task: Task, edge: "start" | "due", daysDelta: number) => {
    if (!task.id || daysDelta === 0) return;
    const range = barRange(task, origin);
    if (edge === "start") {
      const candidate = shiftDayKey(range.start, daysDelta);
      const safeStart = candidate <= range.due ? candidate : range.due;
      await persistWithCascade(task, safeStart, range.due);
    } else {
      const candidate = shiftDayKey(range.due, daysDelta);
      const safeDue = candidate >= range.start ? candidate : range.start;
      await persistWithCascade(task, range.start, safeDue);
    }
  };

  const arrows = useMemo(() => {
    return ganttEdges.flatMap((edge) => {
      const source = tasks.find((t) => t.id === edge.sourceId);
      const target = tasks.find((t) => t.id === edge.targetId);
      if (!source || !target) return [];
      const from = barRange(source, origin);
      const to = barRange(target, origin);
      const sIdx = tasks.indexOf(source);
      const tIdx = tasks.indexOf(target);
      const x1 =
        edge.dependencyType === "SS" || edge.dependencyType === "SF"
          ? from.left * width
          : (from.left + from.span) * width;
      const x2 =
        edge.dependencyType === "FF" || edge.dependencyType === "SF"
          ? (to.left + to.span) * width
          : to.left * width;
      return [
        {
          id: edge.id || `${edge.sourceId}-${edge.targetId}`,
          x1,
          y1: HEADER_H + sIdx * ROW_H + ROW_H / 2,
          x2,
          y2: HEADER_H + tIdx * ROW_H + ROW_H / 2,
          type: edge.dependencyType,
        },
      ];
    });
  }, [ganttEdges, tasks, origin, width]);

  const exportVisualPdf = () => {
    const labelColW = 190;
    const canvasW = Math.min(2400, Math.max(960, labelColW + dayCount * Math.min(width, 28) + 40));
    const canvasH = Math.max(360, HEADER_H + tasks.length * ROW_H + 56);
    const canvas = document.createElement("canvas");
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Header band
    ctx.fillStyle = "#F7F8FA";
    ctx.fillRect(0, 0, canvasW, HEADER_H);
    ctx.strokeStyle = "#E5E7EB";
    ctx.beginPath();
    ctx.moveTo(0, HEADER_H);
    ctx.lineTo(canvasW, HEADER_H);
    ctx.moveTo(labelColW, 0);
    ctx.lineTo(labelColW, canvasH);
    ctx.stroke();

    ctx.fillStyle = "#111827";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText("Gantt Schedule", 14, 26);

    const colW = Math.max(8, (canvasW - labelColW - 20) / dayCount);
    ctx.font = "10px sans-serif";
    for (let i = 0; i < dayKeys.length; i += 1) {
      const x = labelColW + i * colW;
      const wd = dateFromDayKey(dayKeys[i]).getUTCDay();
      if (wd === 0 || wd === 6) {
        ctx.fillStyle = "#F3F4F6";
        ctx.fillRect(x, HEADER_H, colW, canvasH - HEADER_H);
      }
      if (i % Math.max(1, Math.ceil(40 / colW)) === 0) {
        ctx.fillStyle = "#6B7280";
        ctx.fillText(dayKeys[i].slice(5), x + 2, 28);
      }
    }

    // Rows & bars
    tasks.forEach((task, idx) => {
      const y = HEADER_H + idx * ROW_H;
      ctx.strokeStyle = "#F3F4F6";
      ctx.beginPath();
      ctx.moveTo(0, y + ROW_H);
      ctx.lineTo(canvasW, y + ROW_H);
      ctx.stroke();

      ctx.fillStyle = "#1F2937";
      ctx.font = "11px sans-serif";
      ctx.fillText(task.taskName.slice(0, 26), 12, y + 23);

      const r = barRange(task, origin);
      const bx = labelColW + Math.max(0, r.left) * colW;
      const bw = Math.max(18, r.span * colW - 3);
      const isCrit = analysis.criticalIds.has(task.id || "");
      ctx.fillStyle = isCrit ? "#DC2626" : "#5F55EE";
      ctx.fillRect(bx, y + 7, bw, 22);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 10px sans-serif";
      ctx.fillText(r.start.slice(5), bx + 5, y + 21);
    });

    // Dependency arrows
    ctx.strokeStyle = "#5F55EE";
    ctx.lineWidth = 1.5;
    for (const arrow of arrows) {
      const ax1 = labelColW + (arrow.x1 / width) * colW;
      const ax2 = labelColW + (arrow.x2 / width) * colW;
      ctx.beginPath();
      ctx.moveTo(ax1, arrow.y1);
      ctx.lineTo(ax2, arrow.y2);
      ctx.stroke();
    }

    const pdfBytes = canvasToVisualPdf(canvas, `Gantt Schedule (${origin})`);
    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    const blob = new Blob([copy], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "gantt-schedule.pdf";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleSaveBaseline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setError("");
    try {
      const created = await createGanttBaseline({
        workspaceId,
        listId: listId || null,
        name: baselineName.trim() || `Baseline ${new Date().toISOString().slice(0, 10)}`,
        snapshots: tasks
          .filter((t): t is Task & { id: string } => Boolean(t.id))
          .map((t) => ({
            task_id: t.id,
            task_name: t.taskName,
            start_date: taskStart(t)?.toISOString() ?? null,
            due_date: taskDue(t)?.toISOString() ?? null,
          })),
      });
      setBaselineName("");
      setActiveBaselineId(created.id);
      await queryClient.invalidateQueries({ queryKey: ["ganttBaselines", workspaceId, listId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save baseline.");
    }
  };

  useEffect(() => {
    if (dependencies.error) setError("Could not load dependency arrows.");
  }, [dependencies.error]);

  return (
    <div data-testid="gantt-view" className="p-3 text-cu-text space-y-2.5">
      {/* Gantt Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["day", "Days"],
            ["week", "Weeks"],
            ["month", "Months"],
            ["quarter", "Quarters"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
              scale === id
                ? "bg-cu-accent text-white"
                : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            }`}
            onClick={() => chooseScale(id)}
          >
            {label}
          </button>
        ))}

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            aria-label="Scroll earlier"
            onClick={() => setOriginOffsetDays((d) => d - 14)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setOriginOffsetDays(0)}
            className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
          >
            Fit
          </button>
          <button
            type="button"
            aria-label="Scroll later"
            onClick={() => setOriginOffsetDays((d) => d + 14)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Named Baselines */}
        <form onSubmit={handleSaveBaseline} className="flex items-center gap-1">
          <input
            data-testid="gantt-baseline-name"
            value={baselineName}
            onChange={(e) => setBaselineName(e.target.value)}
            placeholder="Baseline name..."
            className="h-7 w-28 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          />
          <button
            type="submit"
            data-testid="gantt-baseline-save"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs font-medium text-cu-text hover:bg-cu-hover"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-cu-accent" />
            <span>Save Baseline</span>
          </button>
        </form>

        {(baselinesQuery.data ?? []).length > 0 && (
          <div className="flex items-center gap-1">
            <select
              data-testid="gantt-baseline-select"
              aria-label="Active baseline"
              value={activeBaselineId}
              onChange={(e) => setActiveBaselineId(e.target.value)}
              className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
            >
              <option value="">No baseline overlay</option>
              {(baselinesQuery.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {activeBaselineId && (
              <button
                type="button"
                aria-label="Delete baseline"
                onClick={() =>
                  void deleteGanttBaseline(activeBaselineId).then(() => {
                    setActiveBaselineId("");
                    return queryClient.invalidateQueries({
                      queryKey: ["ganttBaselines", workspaceId, listId],
                    });
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-muted hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          data-testid="gantt-export-pdf"
          onClick={exportVisualPdf}
          className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export PDF</span>
        </button>
      </div>

      {notice ? (
        <p data-testid="gantt-shift-notice" className="text-xs font-medium text-cu-accent-text" role="status">
          {notice}
        </p>
      ) : null}

      {/* Scrollable Multi-Month Gantt Canvas */}
      <div className="relative min-w-0 overflow-x-auto rounded-xl border border-cu-border bg-cu-page">
        <div style={{ width: 176 + dayCount * width }}>
          {/* Multi-Month Date Header Axis */}
          <div className="flex border-b border-cu-border bg-cu-surface" style={{ height: HEADER_H }}>
            <div className="sticky left-0 z-20 flex w-44 shrink-0 items-center border-r border-cu-border bg-cu-surface px-3 text-[11px] font-semibold uppercase tracking-wide text-cu-text-secondary">
              Task · {analysis.projectDurationDays}d span
            </div>
            <div className="relative flex-1" style={{ width: dayCount * width }}>
              <div className="flex h-5 border-b border-cu-border/60">
                {monthSpans.map((span) => (
                  <div
                    key={`${span.label}-${span.startIdx}`}
                    className="truncate border-r border-cu-border/60 px-2 text-[10px] font-semibold leading-5 text-cu-text-secondary"
                    style={{ width: span.count * width }}
                  >
                    {span.label}
                  </div>
                ))}
              </div>
              <div className="flex h-6">
                {dayKeys.map((day, idx) => (
                  <div
                    key={day}
                    className="shrink-0 border-r border-cu-border/30 text-center text-[9px] leading-6 text-cu-text-muted"
                    style={{ width }}
                  >
                    {width >= 20 || idx % 3 === 0 ? day.slice(8) : ""}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* SVG Dependency Arrows */}
          <svg
            className="pointer-events-none absolute left-44 top-0"
            width={dayCount * width}
            height={HEADER_H + Math.max(tasks.length, 1) * ROW_H}
            aria-hidden="true"
          >
            <defs>
              <marker
                id="gantt-arrow-head"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#5F55EE" />
              </marker>
            </defs>
            {arrows.map((arrow) => {
              const midX = (arrow.x1 + arrow.x2) / 2;
              return (
                <path
                  key={arrow.id}
                  data-testid="gantt-arrow"
                  d={`M ${arrow.x1} ${arrow.y1} L ${midX} ${arrow.y1} L ${midX} ${arrow.y2} L ${arrow.x2} ${arrow.y2}`}
                  fill="none"
                  stroke="#5F55EE"
                  strokeWidth="1.5"
                  markerEnd="url(#gantt-arrow-head)"
                />
              );
            })}
          </svg>

          {/* Task Rows */}
          <div className="divide-y divide-cu-border/50">
            {tasks.map((task) => {
              const range = barRange(task, origin);
              const isCritical = analysis.criticalIds.has(task.id || "");
              const slack = task.id ? analysis.slackByTaskId[task.id] ?? 0 : 0;
              const snap = task.id ? baselineMap.get(task.id) : undefined;
              const baseStartKey =
                snap?.start ?? (task.baselineStart ? dueDayKey(task.baselineStart) : null);
              const baseDueKey =
                snap?.due ?? (task.baselineDue ? dueDayKey(task.baselineDue) : null);
              const isMilestone = task.taskType === "milestone";

              return (
                <div key={task.id} className="flex items-center" style={{ height: ROW_H }}>
                  <div className="sticky left-0 z-10 flex h-full w-44 shrink-0 items-center justify-between gap-1 border-r border-cu-border bg-cu-page px-2.5 text-xs">
                    <Link
                      href={task.id ? `/t/${task.id}` : "#"}
                      className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                    >
                      {isMilestone ? "◆ " : ""}
                      {task.taskName}
                    </Link>
                    <button
                      type="button"
                      title="Pin individual baseline"
                      className="shrink-0 text-[10px] text-cu-text-muted hover:text-cu-accent-text"
                      onClick={() => {
                        if (!task.id) return;
                        void setTaskBaseline(task.id, taskStart(task), taskDue(task)).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["tasks"] })
                        );
                      }}
                    >
                      Baseline
                    </button>
                  </div>

                  <div className="relative h-full" style={{ width: dayCount * width }}>
                    {dayKeys.map((day, index) => {
                      const weekday = dateFromDayKey(day).getUTCDay();
                      if (weekday !== 0 && weekday !== 6) return null;
                      return (
                        <span
                          key={day}
                          data-testid="gantt-weekend"
                          className="absolute bottom-0 top-0 bg-cu-hover/60"
                          style={{ left: index * width, width }}
                        />
                      );
                    })}

                    {baseStartKey && baseDueKey ? (
                      <span
                        data-testid="gantt-baseline"
                        title={`Baseline: ${baseStartKey} → ${baseDueKey}`}
                        className="absolute bottom-1 h-1.5 rounded bg-cu-text-muted/70"
                        style={{
                          left: Math.max(0, diffDayKeys(origin, baseStartKey)) * width,
                          width: Math.max(
                            8,
                            (Math.max(1, diffDayKeys(baseStartKey, baseDueKey) + 1)) * width - 2
                          ),
                        }}
                      />
                    ) : null}

                    <div
                      data-testid="gantt-bar"
                      data-task-name={task.taskName}
                      data-critical={isCritical ? "true" : "false"}
                      className={`group absolute top-1.5 flex h-6 items-center justify-between rounded px-1.5 text-[10px] font-medium text-white shadow-cu-1 select-none cursor-grab active:cursor-grabbing ${
                        isCritical ? "bg-red-600" : "bg-cu-accent"
                      }`}
                      style={{
                        left: Math.max(0, range.left) * width,
                        width: Math.max(range.span * width - 4, 28),
                      }}
                      onPointerDown={(event) => {
                        const startX = event.clientX;
                        const target = event.currentTarget;
                        target.setPointerCapture(event.pointerId);
                        const finish = (end: PointerEvent) => {
                          target.releasePointerCapture(event.pointerId);
                          const delta = Math.round((end.clientX - startX) / width);
                          void moveBar(task, delta);
                        };
                        target.onpointerup = finish;
                      }}
                    >
                      <span
                        data-testid="gantt-resize-start"
                        title="Drag to resize start date"
                        className="h-full w-1.5 shrink-0 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/40 rounded-l"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          const startX = event.clientX;
                          const target = event.currentTarget;
                          target.setPointerCapture(event.pointerId);
                          target.onpointerup = (end: PointerEvent) => {
                            target.releasePointerCapture(event.pointerId);
                            const delta = Math.round((end.clientX - startX) / width);
                            void resizeBarEdge(task, "start", delta);
                          };
                        }}
                      />

                      <span className="truncate px-1">
                        {range.start.slice(5)}
                        {slack > 0 ? ` · slack ${slack}d` : isCritical ? " · CRIT" : ""}
                      </span>

                      <span
                        data-testid="gantt-resize-due"
                        title="Drag to resize due date"
                        className="h-full w-1.5 shrink-0 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-white/40 rounded-r"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          const startX = event.clientX;
                          const target = event.currentTarget;
                          target.setPointerCapture(event.pointerId);
                          target.onpointerup = (end: PointerEvent) => {
                            target.releasePointerCapture(event.pointerId);
                            const delta = Math.round((end.clientX - startX) / width);
                            void resizeBarEdge(task, "due", delta);
                          };
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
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
