"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  Lock,
  Play,
  Send,
  Square,
  Trash2,
  XCircle,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import {
  addManualEntry,
  listTimeEntries,
  listWorkspaceTasks,
  setTimeStatus,
  startTimer,
  stopTimer,
} from "@/lib/supabase/suite";
import {
  deleteTimeEntry,
  listWeeklyTimesheets,
  reviewWeeklyTimesheet,
  updateTimeEntryNotes,
  upsertMyWeeklyTimesheet,
} from "@/lib/supabase/phase5";
import { getMembershipsForWorkspace } from "@/lib/supabase/data";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

function minutesBetween(start: string, end: string | null, nowMs: number) {
  const endMs = end ? Date.parse(end) : nowMs;
  return Math.max(0, Math.round((endMs - Date.parse(start)) / 60000));
}

function formatDuration(totalMinutes: number) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function utcWeekStart(date: Date): Date {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = copy.getUTCDay();
  copy.setUTCDate(copy.getUTCDate() - day);
  return copy;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const STATUS_BADGE: Record<string, string> = {
  draft: "bg-cu-hover text-cu-text-secondary",
  submitted: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  approved: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  rejected: "bg-red-500/15 text-red-600 dark:text-red-400",
};

export default function TimesheetsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [billable, setBillable] = useState(true);
  const [hourlyRate, setHourlyRate] = useState("100");
  const [budgetHours, setBudgetHours] = useState("40");
  const [taskId, setTaskId] = useState("");
  const [started, setStarted] = useState("");
  const [ended, setEnded] = useState("");
  const [weekOffset, setWeekOffset] = useState(0);
  const [scopeTab, setScopeTab] = useState<"mine" | "team">("mine");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingNotes, setEditingNotes] = useState("");

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const weekStartDate = useMemo(() => {
    const base = utcWeekStart(new Date());
    base.setUTCDate(base.getUTCDate() + weekOffset * 7);
    return base;
  }, [weekOffset]);

  const weekStartKey = useMemo(() => toIsoDate(weekStartDate), [weekStartDate]);

  const entries = useQuery({
    queryKey: ["timeEntries", workspaceId],
    queryFn: () => listTimeEntries(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const weeklySheets = useQuery({
    queryKey: ["weeklyTimesheets", workspaceId, weekStartKey],
    queryFn: () => listWeeklyTimesheets(workspaceId, weekStartKey),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["workspaceMembers", workspaceId],
    queryFn: () => getMembershipsForWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const myRole = String((members.data ?? []).find((m) => m.userId === userId)?.role ?? "MEMBER").toUpperCase();
  const isAdmin = myRole === "OWNER" || myRole === "ADMIN";
  const memberNames = useMemo(
    () => new Map((members.data ?? []).map((m) => [m.userId, m.userFullName || m.userEmail || m.userId])),
    [members.data]
  );

  const mySheet = useMemo(
    () => (weeklySheets.data ?? []).find((s) => s.userId === userId) ?? null,
    [weeklySheets.data, userId]
  );

  const isMyWeekLocked = !isAdmin && mySheet?.status === "approved";

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const day = new Date(weekStartDate);
        day.setUTCDate(weekStartDate.getUTCDate() + index);
        return day;
      }),
    [weekStartDate]
  );

  const weekEndMs = useMemo(() => {
    const end = new Date(weekStartDate);
    end.setUTCDate(end.getUTCDate() + 7);
    return end.getTime();
  }, [weekStartDate]);

  const scopedEntries = useMemo(() => {
    const all = entries.data ?? [];
    if (scopeTab === "team" && isAdmin) return all;
    return all.filter((entry) => entry.userId === userId);
  }, [entries.data, scopeTab, isAdmin, userId]);

  const weekScopedEntries = useMemo(() => {
    const startMs = weekStartDate.getTime();
    return scopedEntries.filter((entry) => {
      const t = Date.parse(entry.startedAt);
      return t >= startMs && t < weekEndMs;
    });
  }, [scopedEntries, weekStartDate, weekEndMs]);

  const grid = useMemo(() => {
    return days.map((day) => {
      const isoDay = toIsoDate(day);
      const rows = weekScopedEntries.filter((entry) => entry.startedAt.slice(0, 10) === isoDay);
      return {
        day,
        minutes: rows.reduce((sum, entry) => sum + minutesBetween(entry.startedAt, entry.endedAt, nowMs), 0),
        rows,
      };
    });
  }, [days, weekScopedEntries, nowMs]);

  const totalWeekMinutes = useMemo(
    () => weekScopedEntries.reduce((sum, e) => sum + minutesBetween(e.startedAt, e.endedAt, nowMs), 0),
    [weekScopedEntries, nowMs]
  );
  const billableMinutes = useMemo(
    () =>
      weekScopedEntries
        .filter((e) => e.billable)
        .reduce((sum, e) => sum + minutesBetween(e.startedAt, e.endedAt, nowMs), 0),
    [weekScopedEntries, nowMs]
  );
  const effectiveRate = mySheet?.hourlyRate ?? (Number(hourlyRate) || 0);
  const billableValue = ((billableMinutes / 60) * effectiveRate).toFixed(2);
  const budgetMinutes = mySheet?.budgetMinutes ?? (Number(budgetHours) || 40) * 60;
  const budgetPct = budgetMinutes > 0 ? Math.min(100, Math.round((totalWeekMinutes / budgetMinutes) * 100)) : 0;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["timeEntries", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["weeklyTimesheets", workspaceId, weekStartKey] }),
      queryClient.invalidateQueries({ queryKey: ["runningTimer"] }),
    ]);

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update timesheet.");
    }
  };

  const exportCsv = () => {
    const lines = ["member,started,ended,minutes,billable,notes,tags,status"];
    for (const entry of scopedEntries) {
      lines.push(
        [
          `"${(memberNames.get(entry.userId) ?? entry.userId).replaceAll('"', '""')}"`,
          entry.startedAt,
          entry.endedAt ?? "",
          String(minutesBetween(entry.startedAt, entry.endedAt, nowMs)),
          entry.billable ? "yes" : "no",
          `"${entry.notes.replaceAll('"', '""')}"`,
          entry.tags.join("|"),
          entry.status,
        ].join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `timesheet-${weekStartKey}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <HubFrame
      title="Timesheets"
      subtitle={`Week of ${weekStartKey} · Weekly approval workflow, billable budgets, and RLS-locked approved weeks.`}
      error={error || (entries.error instanceof Error ? entries.error.message : "")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/${workspaceId}/sprints`} className="text-xs font-medium text-cu-accent-text hover:underline">
            Sprints
          </Link>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="h-8 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              onClick={() => setWeekOffset((w) => w - 1)}
            >
              Prev
            </button>
            <button
              type="button"
              className="h-8 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              onClick={() => setWeekOffset(0)}
            >
              This week
            </button>
            <button
              type="button"
              className="h-8 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              onClick={() => setWeekOffset((w) => w + 1)}
            >
              Next
            </button>
          </div>
          {isAdmin ? (
            <div className="flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface p-0.5 text-xs">
              <button
                type="button"
                data-testid="timesheet-tab-mine"
                className={`rounded px-2.5 py-1 font-medium ${scopeTab === "mine" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
                onClick={() => setScopeTab("mine")}
              >
                My Timesheet
              </button>
              <button
                type="button"
                data-testid="timesheet-tab-team"
                className={`rounded px-2.5 py-1 font-medium ${scopeTab === "team" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
                onClick={() => setScopeTab("team")}
              >
                Team Approvals ({(weeklySheets.data ?? []).filter((s) => s.status === "submitted").length})
              </button>
            </div>
          ) : null}
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
            onClick={exportCsv}
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <PrimaryButton
            disabled={isMyWeekLocked}
            onClick={() => void run(async () => { await startTimer(workspaceId, taskId || null); })}
          >
            <span className="inline-flex items-center gap-1">
              <Play className="h-3.5 w-3.5" /> Start timer
            </span>
          </PrimaryButton>
        </div>
      }
    >
      {/* Weekly Status & Budget Summary Banner */}
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-cu-text-muted">
            <span>Week Status</span>
            {mySheet?.status === "approved" ? <Lock className="h-3.5 w-3.5 text-emerald-500" /> : null}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span
              data-testid="weekly-timesheet-status"
              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_BADGE[mySheet?.status ?? "draft"]}`}
            >
              {mySheet?.status ?? "draft"}
            </span>
            {scopeTab === "mine" && (!mySheet || mySheet.status === "draft" || mySheet.status === "rejected") ? (
              <button
                type="button"
                data-testid="submit-week-btn"
                className="inline-flex items-center gap-1 rounded-md bg-cu-accent px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                onClick={() =>
                  void run(async () => {
                    await upsertMyWeeklyTimesheet(workspaceId, weekStartKey, {
                      status: "submitted",
                      hourlyRate: Number(hourlyRate) || 0,
                      budgetMinutes: (Number(budgetHours) || 40) * 60,
                    });
                  })
                }
              >
                <Send className="h-3 w-3" /> Submit Week
              </button>
            ) : null}
          </div>
          {mySheet?.reviewNote ? (
            <p className="mt-1.5 text-[11px] text-cu-text-muted">Note: {mySheet.reviewNote}</p>
          ) : null}
        </div>

        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase text-cu-text-muted">Week Tracked</div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-semibold text-cu-text">
            <Clock className="h-4 w-4 text-cu-accent-text" />
            {formatDuration(totalWeekMinutes)}
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-cu-hover">
            <div className="h-1.5 rounded-full bg-cu-accent" style={{ width: `${budgetPct}%` }} />
          </div>
          <div className="mt-1 text-[11px] text-cu-text-muted">{budgetPct}% of {Math.round(budgetMinutes / 60)}h budget</div>
        </div>

        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase text-cu-text-muted">Billable Value</div>
          <div className="mt-1 flex items-center gap-1 text-lg font-semibold text-cu-text">
            <DollarSign className="h-4 w-4 text-emerald-500" />
            {billableValue}
          </div>
          <div className="mt-1 text-[11px] text-cu-text-muted">
            {formatDuration(billableMinutes)} billable @ ${effectiveRate}/hr
          </div>
        </div>

        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase text-cu-text-muted">Rate & Weekly Budget</div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              type="number"
              className={`${fieldClass} w-20`}
              value={hourlyRate}
              onChange={(e) => setHourlyRate(e.target.value)}
              disabled={isMyWeekLocked}
              aria-label="Hourly rate"
              title="Hourly rate ($/hr)"
            />
            <span className="text-[11px] text-cu-text-muted">$/h</span>
            <input
              type="number"
              className={`${fieldClass} w-16`}
              value={budgetHours}
              onChange={(e) => setBudgetHours(e.target.value)}
              disabled={isMyWeekLocked}
              aria-label="Weekly budget hours"
              title="Weekly budget hours"
            />
            <span className="text-[11px] text-cu-text-muted">h</span>
          </div>
        </div>
      </div>

      {/* Team Weekly Approvals Queue (Admin/Owner) */}
      {isAdmin && scopeTab === "team" ? (
        <section className="mb-5 rounded-xl border border-cu-border bg-cu-surface p-4" data-testid="team-approvals-queue">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            Weekly Timesheet Approvals — Week of {weekStartKey}
          </h2>
          {(weeklySheets.data ?? []).length === 0 ? (
            <p className="text-xs text-cu-text-muted">No weekly timesheets submitted for this week yet.</p>
          ) : (
            <div className="divide-y divide-cu-border">
              {(weeklySheets.data ?? []).map((sheet) => (
                <div
                  key={sheet.id}
                  data-testid="team-timesheet-row"
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-cu-text">
                      {memberNames.get(sheet.userId) ?? "Member"}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_BADGE[sheet.status]}`}>
                      {sheet.status}
                    </span>
                    <span className="text-cu-text-muted">Week {sheet.weekStart}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {sheet.status !== "approved" ? (
                      <button
                        type="button"
                        data-testid={`approve-sheet-${sheet.userId}`}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        onClick={() => void run(() => reviewWeeklyTimesheet(sheet.id, "approved", "Approved by admin"))}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve Week
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="rounded-md border border-cu-border px-2.5 py-1 text-xs text-cu-text-secondary hover:bg-cu-hover"
                        onClick={() => void run(() => reviewWeeklyTimesheet(sheet.id, "draft", "Unlocked by admin"))}
                      >
                        Unlock
                      </button>
                    )}
                    {sheet.status !== "rejected" ? (
                      <button
                        type="button"
                        data-testid={`reject-sheet-${sheet.userId}`}
                        className="inline-flex items-center gap-1 rounded-md border border-red-500/30 px-2.5 py-1 text-xs font-medium text-red-500 hover:bg-red-500/10"
                        onClick={() => void run(() => reviewWeeklyTimesheet(sheet.id, "rejected", "Needs revision"))}
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Manual Entry Form */}
      {isMyWeekLocked ? (
        <div
          data-testid="timesheet-locked-banner"
          className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
        >
          <Lock className="h-4 w-4 shrink-0" />
          This week&apos;s timesheet is approved and locked. Contact a workspace Admin to unlock changes.
        </div>
      ) : (
        <form
          className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
          onSubmit={(event) => {
            event.preventDefault();
            const startDate = new Date(started);
            const endDate = new Date(ended);
            if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
              setError("End time must be after start time.");
              return;
            }
            void run(async () => {
              await addManualEntry({
                workspaceId,
                taskId: taskId || null,
                startedAt: startDate.toISOString(),
                endedAt: endDate.toISOString(),
                billable,
                notes,
                tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
              });
              setNotes("");
              setTags("");
              setStarted("");
              setEnded("");
            });
          }}
        >
          <select className={fieldClass} value={taskId} onChange={(event) => setTaskId(event.target.value)} aria-label="Task">
            <option value="">No task</option>
            {(tasks.data ?? []).map((task) => (
              <option key={task.id} value={task.id}>
                {task.name}
              </option>
            ))}
          </select>
          <input className={fieldClass} type="datetime-local" value={started} onChange={(event) => setStarted(event.target.value)} aria-label="Start" required />
          <input className={fieldClass} type="datetime-local" value={ended} onChange={(event) => setEnded(event.target.value)} aria-label="End" required />
          <input className={fieldClass} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Notes" aria-label="Notes" />
          <input className={fieldClass} value={tags} onChange={(event) => setTags(event.target.value)} placeholder="Tags" aria-label="Tags" />
          <label className="flex items-center gap-1.5 text-xs text-cu-text">
            <input type="checkbox" checked={billable} onChange={(event) => setBillable(event.target.checked)} /> Billable
          </label>
          <PrimaryButton type="submit">Add entry</PrimaryButton>
        </form>
      )}

      {scopedEntries.length === 0 ? (
        <EmptyCreate
          title="No time logged yet"
          body="Start the live header timer or log a manual entry for this week."
          label="Start timer"
          onClick={() => void run(async () => { await startTimer(workspaceId, null); })}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-7">
            {grid.map((cell) => (
              <div key={cell.day.toISOString()} className="rounded-lg border border-cu-border bg-cu-surface p-2.5 text-xs">
                <p className="text-cu-text-muted">
                  {cell.day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}
                </p>
                <p className="mt-1 text-sm font-semibold text-cu-text">{formatDuration(cell.minutes)}</p>
              </div>
            ))}
          </div>

          <ul className="mt-4 divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
            {scopedEntries.map((entry) => {
              const locked = !isAdmin && entry.status === "approved";
              const isEditing = editingEntryId === entry.id;
              return (
                <li
                  key={entry.id}
                  data-testid="time-entry-row"
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {scopeTab === "team" ? (
                      <span className="font-semibold text-cu-text">{memberNames.get(entry.userId) ?? "Member"}</span>
                    ) : null}
                    <span className="font-medium text-cu-text">
                      {formatDuration(minutesBetween(entry.startedAt, entry.endedAt, nowMs))}
                      {!entry.endedAt ? " (live)" : ""}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_BADGE[entry.status] ?? STATUS_BADGE.draft}`}>
                      {entry.status}
                    </span>
                    <span className="text-cu-text-muted">{entry.billable ? "Billable" : "Non-billable"}</span>
                    {isEditing ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          className={`${fieldClass} h-7`}
                          value={editingNotes}
                          onChange={(e) => setEditingNotes(e.target.value)}
                          aria-label="Edit entry notes"
                        />
                        <button
                          type="button"
                          className="rounded bg-cu-accent px-2 py-1 text-white"
                          onClick={() =>
                            void run(async () => {
                              await updateTimeEntryNotes(entry.id, editingNotes, entry.billable, effectiveRate);
                              setEditingEntryId(null);
                            })
                          }
                        >
                          Save
                        </button>
                      </span>
                    ) : (
                      <span className="text-cu-text-secondary">{entry.notes || "—"}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {!entry.endedAt && entry.userId === userId ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded border border-cu-border px-2 py-0.5 text-cu-text hover:bg-cu-hover"
                        onClick={() => void run(() => stopTimer(entry.id))}
                      >
                        <Square className="h-3 w-3" /> Stop
                      </button>
                    ) : null}
                    {!locked && entry.userId === userId ? (
                      <button
                        type="button"
                        className="rounded border border-cu-border px-2 py-0.5 text-cu-text-secondary hover:bg-cu-hover"
                        onClick={() => {
                          setEditingEntryId(entry.id);
                          setEditingNotes(entry.notes);
                        }}
                      >
                        Edit
                      </button>
                    ) : null}
                    {!locked && entry.userId === userId && (entry.status === "draft" || entry.status === "rejected") ? (
                      <button
                        type="button"
                        className="rounded border border-cu-border px-2 py-0.5 text-cu-accent-text hover:bg-cu-hover"
                        onClick={() => void run(() => setTimeStatus(entry.id, "submitted"))}
                      >
                        Submit
                      </button>
                    ) : null}
                    {isAdmin ? (
                      <>
                        <button
                          type="button"
                          className="rounded border border-emerald-500/30 px-2 py-0.5 text-emerald-600 hover:bg-emerald-500/10"
                          onClick={() => void run(() => setTimeStatus(entry.id, "approved"))}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="rounded border border-red-500/30 px-2 py-0.5 text-red-500 hover:bg-red-500/10"
                          onClick={() => void run(() => setTimeStatus(entry.id, "rejected"))}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {!locked ? (
                      <button
                        type="button"
                        aria-label="Delete entry"
                        className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                        onClick={() => void run(() => deleteTimeEntry(entry.id))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-cu-text-muted" aria-label="Locked entry" />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </HubFrame>
  );
}
