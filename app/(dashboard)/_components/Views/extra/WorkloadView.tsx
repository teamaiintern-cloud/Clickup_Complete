"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Task } from "@/app/server-actions/types";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { taskDue } from "@/lib/supabase/views";
import { dueDayKey, localDayKey, shiftDayKey, workloadCapacityScope } from "@/lib/views/viewState";

type WorkloadSettingRow = {
  user_id: string;
  daily_capacity_minutes: number;
  workday_start_minutes: number;
  workday_end_minutes: number;
  time_off_dates: string[] | null;
};

function numericPoint(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value && typeof value === "object" && "amount" in value) {
    return Number((value as { amount: unknown }).amount) || 0;
  }
  return Number(value) || 0;
}

function minutesToTime(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return Math.max(0, Math.min(1440, hours * 60 + minutes));
}

export default function WorkloadView({
  tasks,
  workspaceId,
  measure,
  onSaveConfig,
  teamMode = false,
}: {
  tasks: Task[];
  workspaceId: string;
  measure: "time" | "points";
  onSaveConfig: (patch: Record<string, unknown>) => Promise<void>;
  teamMode?: boolean;
}) {
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();
  const [windowDays, setWindowDays] = useState<7 | 14 | 28>(14);
  const [offsetDays, setOffsetDays] = useState(0);
  const [groupLevel, setGroupLevel] = useState<"assignee" | "status_assignee">("assignee");
  const [ptoDraft, setPtoDraft] = useState("");

  const capacityScope = workloadCapacityScope(workspaceId || "", userId || "");
  const taskIds = tasks.map((t) => t.id).filter((id): id is string => Boolean(id));

  const capacity = useQuery({
    queryKey: ["dailyCapacity", capacityScope.workspaceId, capacityScope.userId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("user_workspace_settings")
        .select("daily_capacity_minutes, workday_start_minutes, workday_end_minutes, time_off_dates")
        .eq("workspace_id", capacityScope.workspaceId)
        .eq("user_id", capacityScope.userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return {
        daily: Number(data?.daily_capacity_minutes ?? 480),
        start: Number(data?.workday_start_minutes ?? 540),
        end: Number(data?.workday_end_minutes ?? 1020),
        timeOff: Array.isArray(data?.time_off_dates) ? data.time_off_dates.map(String) : [],
      };
    },
    enabled: Boolean(capacityScope.workspaceId && capacityScope.userId),
  });

  const teamSettings = useQuery({
    queryKey: ["workloadTeamSettings", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("list_workspace_workload_settings", {
        p_workspace_id: workspaceId,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as WorkloadSettingRow[];
    },
    enabled: Boolean(workspaceId),
  });

  const members = useQuery({
    queryKey: ["workloadProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId || ""),
    enabled: Boolean(workspaceId),
  });

  const pointValues = useQuery({
    queryKey: ["workloadPoints", workspaceId, taskIds.join(",")],
    queryFn: async () => {
      if (!workspaceId || taskIds.length === 0) return new Map<string, number>();
      const supabase = createClient();
      const { data: fields } = await supabase
        .from("custom_field_definitions")
        .select("id")
        .eq("workspace_id", workspaceId)
        .ilike("name", "points");
      const fieldIds = (fields ?? []).map((f) => String(f.id));
      if (fieldIds.length === 0) return new Map<string, number>();
      const { data } = await supabase
        .from("custom_field_values")
        .select("task_id, value")
        .in("field_id", fieldIds)
        .in("task_id", taskIds);
      const totals = new Map<string, number>();
      for (const row of data ?? []) {
        const id = String(row.task_id);
        totals.set(id, (totals.get(id) ?? 0) + numericPoint(row.value));
      }
      return totals;
    },
    enabled: measure === "points" && Boolean(workspaceId),
  });

  const startDay = shiftDayKey(localDayKey(new Date()), offsetDays);
  const days = useMemo(
    () => Array.from({ length: windowDays }, (_, i) => shiftDayKey(startDay, i)),
    [startDay, windowDays]
  );

  const settingsByUser = useMemo(() => {
    const map = new Map<string, WorkloadSettingRow>();
    for (const row of teamSettings.data ?? []) map.set(row.user_id, row);
    return map;
  }, [teamSettings.data]);

  const rows = useMemo(() => {
    const people = members.data ?? [];
    if (people.length === 0) {
      return [
        {
          id: userId || "unassigned",
          name: "Workspace Workload",
          groupLabel: "All",
          tasks,
        },
      ];
    }
    const list = people.map((person) => ({
      id: person.id,
      name: person.signUpFullName || person.signUpEmail,
      groupLabel: groupLevel === "status_assignee" ? "Active Members" : "",
      tasks: tasks.filter((t) => (t.assignees ?? []).some((a) => a.id === person.id)),
    }));
    const unassigned = tasks.filter((t) => (t.assignees ?? []).length === 0);
    if (unassigned.length > 0) {
      list.push({
        id: "unassigned",
        name: "Unassigned",
        groupLabel: groupLevel === "status_assignee" ? "Unassigned Pool" : "",
        tasks: unassigned,
      });
    }
    return list;
  }, [members.data, tasks, userId, groupLevel]);

  const saveMySettings = async (patch: {
    daily_capacity_minutes?: number;
    workday_start_minutes?: number;
    workday_end_minutes?: number;
    time_off_dates?: string[];
  }) => {
    if (!workspaceId || !userId) return;
    const supabase = createClient();
    const { error } = await supabase.from("user_workspace_settings").upsert(
      {
        workspace_id: workspaceId,
        user_id: userId,
        ...patch,
      },
      { onConflict: "workspace_id,user_id" }
    );
    if (error) throw new Error(error.message);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["dailyCapacity"] }),
      queryClient.invalidateQueries({ queryKey: ["workloadTeamSettings", workspaceId] }),
    ]);
  };

  return (
    <div
      data-testid={teamMode ? "team-view" : "workload-view"}
      className="space-y-3 p-3 text-xs text-cu-text"
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          data-testid="workload-measure"
          aria-label="Workload measure"
          value={measure}
          onChange={(e) => void onSaveConfig({ workloadMeasure: e.target.value })}
          className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        >
          <option value="time">Time estimate (min)</option>
          <option value="points">Sprint points</option>
        </select>

        <select
          aria-label="Workload zoom"
          value={windowDays}
          onChange={(e) => setWindowDays(Number(e.target.value) as 7 | 14 | 28)}
          className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        >
          <option value={7}>1 Week</option>
          <option value={14}>2 Weeks</option>
          <option value={28}>4 Weeks</option>
        </select>

        <select
          aria-label="Workload grouping"
          value={groupLevel}
          onChange={(e) => setGroupLevel(e.target.value as "assignee" | "status_assignee")}
          className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
        >
          <option value="assignee">By Assignee</option>
          <option value="status_assignee">Team → Assignee</option>
        </select>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous period"
            onClick={() => setOffsetDays((d) => d - 7)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface hover:bg-cu-hover"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setOffsetDays(0)}
            className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 hover:bg-cu-hover"
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next period"
            onClick={() => setOffsetDays((d) => d + 7)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface hover:bg-cu-hover"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Capacity & PTO settings */}
        <label className="inline-flex items-center gap-1 text-cu-text-secondary">
          Cap (m/d)
          <input
            data-testid="capacity-minutes"
            aria-label="Daily capacity minutes"
            type="number"
            min={0}
            max={1440}
            key={`capacity-${capacity.data?.daily ?? 480}`}
            defaultValue={capacity.data?.daily ?? 480}
            onBlur={(e) => void saveMySettings({ daily_capacity_minutes: Number(e.target.value) || 480 })}
            className="h-7 w-16 rounded border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
          />
        </label>
        <label className="inline-flex items-center gap-1 text-cu-text-secondary">
          Hours
          <input
            data-testid="workday-start"
            aria-label="Workday start"
            type="time"
            key={`start-${capacity.data?.start ?? 540}`}
            defaultValue={minutesToTime(capacity.data?.start ?? 540)}
            onBlur={(e) => void saveMySettings({ workday_start_minutes: timeToMinutes(e.target.value) })}
            className="h-7 rounded border border-cu-border bg-cu-page px-1 text-xs text-cu-text"
          />
          –
          <input
            data-testid="workday-end"
            aria-label="Workday end"
            type="time"
            key={`end-${capacity.data?.end ?? 1020}`}
            defaultValue={minutesToTime(capacity.data?.end ?? 1020)}
            onBlur={(e) => void saveMySettings({ workday_end_minutes: timeToMinutes(e.target.value) })}
            className="h-7 rounded border border-cu-border bg-cu-page px-1 text-xs text-cu-text"
          />
        </label>
        <div className="inline-flex flex-wrap items-center gap-1">
          <input
            data-testid="pto-date"
            aria-label="Time off date"
            type="date"
            value={ptoDraft}
            onChange={(e) => setPtoDraft(e.target.value)}
            className="h-7 rounded border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
          />
          <button
            type="button"
            data-testid="pto-add"
            onClick={() => {
              if (!ptoDraft) return;
              const next = Array.from(new Set([...(capacity.data?.timeOff ?? []), ptoDraft])).sort();
              setPtoDraft("");
              void saveMySettings({ time_off_dates: next });
            }}
            className="h-7 rounded border border-cu-border bg-cu-surface px-2 font-medium text-cu-text hover:bg-cu-hover"
          >
            Add PTO
          </button>
          {(capacity.data?.timeOff ?? []).map((day) => (
            <button
              key={day}
              type="button"
              data-testid="pto-day"
              title="Remove time off"
              onClick={() =>
                void saveMySettings({
                  time_off_dates: (capacity.data?.timeOff ?? []).filter((d) => d !== day),
                })
              }
              className="rounded bg-cu-accent-soft px-2 py-1 text-cu-accent-text"
            >
              {day} ×
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-cu-border bg-cu-page">
        <table className="w-full border-collapse text-xs">
          <thead className="bg-cu-surface text-cu-text-secondary">
            <tr>
              <th className="sticky left-0 z-10 min-w-[160px] border-b border-r border-cu-border bg-cu-surface px-3 py-2 text-left">
                Assignee
              </th>
              {days.map((day) => (
                <th
                  key={day}
                  className="min-w-[78px] border-b border-cu-border px-2 py-2 text-center font-medium"
                >
                  {day.slice(5)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-cu-border/60">
            {rows.map((row) => {
              const userCfg = settingsByUser.get(row.id);
              const dailyCap =
                measure === "points"
                  ? 8
                  : Number(userCfg?.daily_capacity_minutes ?? capacity.data?.daily ?? 480);
              const ptoSet = new Set(
                userCfg?.time_off_dates ?? (row.id === userId ? capacity.data?.timeOff ?? [] : [])
              );

              return (
                <tr key={row.id}>
                  <td className="sticky left-0 z-10 border-r border-cu-border bg-cu-page px-3 py-2 font-medium text-cu-text">
                    {row.groupLabel ? (
                      <span className="block text-[10px] uppercase text-cu-text-muted">
                        {row.groupLabel}
                      </span>
                    ) : null}
                    <span>{row.name}</span>
                  </td>
                  {days.map((day) => {
                    const isPto = ptoSet.has(day);
                    const dayTasks = row.tasks.filter((t) => dueDayKey(taskDue(t)) === day);
                    const load = dayTasks.reduce((sum, t) => {
                      const assigneeDiv = Math.max(1, (t.assignees ?? []).length);
                      if (measure === "points") {
                        return sum + (pointValues.data?.get(t.id || "") ?? 0) / assigneeDiv;
                      }
                      return sum + (t.timeEstimateMinutes ?? 60) / assigneeDiv;
                    }, 0);
                    const pct = isPto ? 0 : Math.round((load / Math.max(1, dailyCap)) * 100);
                    const over = !isPto && load > dailyCap;

                    return (
                      <td
                        key={`${row.id}-${day}`}
                        data-testid="workload-day"
                        className={`border-r border-cu-border/40 p-1.5 text-center align-middle ${
                          isPto
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : over
                              ? "bg-red-500/15 text-red-600 dark:text-red-400"
                              : load > 0
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "text-cu-text-muted"
                        }`}
                      >
                        <span className="sr-only">{day}</span>
                        {isPto ? (
                          <span className="font-semibold">PTO</span>
                        ) : load > 0 ? (
                          <div>
                            <span className="font-semibold">
                              {measure === "points" ? `${load.toFixed(1)}pt` : `${Math.round(load)}m`}
                            </span>
                            <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-cu-surface">
                              <div
                                className={`h-full ${over ? "bg-red-500" : "bg-emerald-500"}`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(capacity.data?.timeOff ?? []).filter((day) => !days.includes(day)).length > 0 ? (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {(capacity.data?.timeOff ?? [])
            .filter((day) => !days.includes(day))
            .map((day) => (
              <span
                key={`summary-${day}`}
                data-testid="workload-day"
                className="rounded border border-amber-300/60 bg-amber-50/70 px-2 py-0.5 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                {day} · PTO
              </span>
            ))}
        </div>
      ) : null}
    </div>
  );
}
