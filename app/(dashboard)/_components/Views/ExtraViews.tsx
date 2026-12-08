"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Task } from "@/app/server-actions/types";
import { createClient } from "@/lib/supabase/client";
import { dueDayKey, type GroupBy } from "@/lib/views/viewState";
import { patchSavedView, taskDue, type SavedViewRecord } from "@/lib/supabase/views";
import { useViewControls } from "./ViewControls";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { StatusPill } from "@/components/ui/StatusPill";

const LoadingPanel = () => (
  <div className="p-4 text-xs text-cu-text-muted">Loading view…</div>
);

const TimelineView = dynamic(() => import("./extra/TimelineView"), { ssr: false, loading: LoadingPanel });
const WorkloadView = dynamic(() => import("./extra/WorkloadView"), { ssr: false, loading: LoadingPanel });
const BoxView = dynamic(() => import("./extra/BoxView"), { ssr: false, loading: LoadingPanel });
const MapView = dynamic(() => import("./extra/MapView"), { ssr: false, loading: LoadingPanel });
const ActivityView = dynamic(() => import("./extra/ActivityView"), { ssr: false, loading: LoadingPanel });
const EmbedView = dynamic(() => import("./extra/EmbedView"), { ssr: false, loading: LoadingPanel });

function minutesToTime(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

type WorkloadSettingRow = {
  user_id: string;
  daily_capacity_minutes: number;
  workday_start_minutes: number;
  workday_end_minutes: number;
  time_off_dates: string[] | null;
};

function numericPoint(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value && typeof value === "object" && "amount" in value) return Number((value as { amount: unknown }).amount) || 0;
  return Number(value) || 0;
}

export default function ExtraViews({ view, tasks, listId }: { view: string; tasks: Task[]; listId: string }) {
  const queryClient = useQueryClient();
  const controls = useViewControls();
  const selected = controls?.savedViews.find((item) => item.id === controls.selectedId) ?? controls?.savedViews[0];
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const measure = selected?.config.workloadMeasure === "points" ? "points" : "time";

  const saveViewConfig = async (patch: Record<string, unknown>) => {
    if (!selected) return;
    const key = ["savedViews", listId];
    const previous = queryClient.getQueryData<SavedViewRecord[]>(key);
    const config = { ...selected.config, ...patch };
    queryClient.setQueryData<SavedViewRecord[]>(key, (current) =>
      current?.map((item) => (item.id === selected.id ? { ...item, config } : item))
    );
    try {
      await patchSavedView(selected.id, { config });
      await queryClient.invalidateQueries({ queryKey: key });
    } catch (error) {
      queryClient.setQueryData(key, previous);
      throw error;
    }
  };

  const teamSettings = useQuery({
    queryKey: ["workloadTeamSettings", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("list_workspace_workload_settings", { p_workspace_id: workspaceId });
      if (error) throw new Error(error.message);
      return (data ?? []) as WorkloadSettingRow[];
    },
    enabled: view === "team" && Boolean(workspaceId),
  });

  const members = useQuery({
    queryKey: ["workloadProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId || ""),
    enabled: view === "team" && Boolean(workspaceId),
  });

  const pointValues = useQuery({
    queryKey: ["workloadPoints", workspaceId, taskIds.join(",")],
    queryFn: async () => {
      if (!workspaceId || taskIds.length === 0) return new Map<string, number>();
      const supabase = createClient();
      const { data: fields, error: fieldError } = await supabase
        .from("custom_field_definitions")
        .select("id")
        .eq("workspace_id", workspaceId)
        .ilike("name", "points");
      if (fieldError) throw new Error(fieldError.message);
      const fieldIds = (fields ?? []).map((field) => String(field.id));
      if (fieldIds.length === 0) return new Map<string, number>();
      const { data, error } = await supabase
        .from("custom_field_values")
        .select("task_id, value")
        .in("field_id", fieldIds)
        .in("task_id", taskIds);
      if (error) throw new Error(error.message);
      const totals = new Map<string, number>();
      for (const row of data ?? []) {
        const id = String(row.task_id);
        totals.set(id, (totals.get(id) ?? 0) + numericPoint(row.value));
      }
      return totals;
    },
    enabled: view === "team" && measure === "points" && Boolean(workspaceId),
  });

  const everything = useQuery({
    queryKey: ["everythingTasks", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, status, due_date, lists!tasks_list_id_fkey!inner(spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(80);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: view === "everything" && Boolean(workspaceId),
  });

  if (view === "timeline") {
    const scale =
      selected?.config.timelineScale === "hours" || selected?.config.timelineScale === "weeks"
        ? String(selected.config.timelineScale)
        : "days";
    const groupBy: GroupBy =
      selected?.config.timelineGroup === "status" || selected?.config.timelineGroup === "priority"
        ? (selected.config.timelineGroup as GroupBy)
        : "assignee";
    return <TimelineView tasks={tasks} scale={scale} groupBy={groupBy} onSaveConfig={saveViewConfig} />;
  }
  if (view === "workload") {
    return (
      <WorkloadView
        tasks={tasks}
        workspaceId={workspaceId}
        measure={measure}
        onSaveConfig={saveViewConfig}
      />
    );
  }
  if (view === "box") return <BoxView tasks={tasks} workspaceId={workspaceId} />;
  if (view === "map") return <MapView tasks={tasks} workspaceId={workspaceId} />;
  if (view === "activity") return <ActivityView tasks={tasks} listId={listId} />;

  if (view === "team") {
    const amountFor = (task: Task) =>
      measure === "points" ? pointValues.data?.get(task.id ?? "") ?? 0 : task.timeEstimateMinutes ?? 0;
    const settings = new Map((teamSettings.data ?? []).map((row) => [String(row.user_id), row]));
    return (
      <div data-testid="team-view" className="grid gap-3 p-3 md:grid-cols-2">
        {(members.data ?? []).map((member) => {
          const assigned = tasks.filter((task) => task.assignees.some((person) => person.id === member.id));
          const amount = assigned.reduce((sum, task) => sum + amountFor(task), 0);
          const setting = settings.get(member.id);
          const daily = Number(setting?.daily_capacity_minutes ?? 480);
          const start = Number(setting?.workday_start_minutes ?? 540);
          const end = Number(setting?.workday_end_minutes ?? 1020);
          const timeOff = Array.isArray(setting?.time_off_dates) ? setting.time_off_dates.length : 0;
          return (
            <article key={member.id} data-testid="team-member" className="rounded-lg border border-cu-border bg-cu-surface p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-cu-text">{member.signUpFullName || member.signUpEmail}</h3>
                  <p className="text-xs text-cu-text-muted">{assigned.length} assigned tasks · {timeOff} PTO days</p>
                </div>
                <span className={`rounded px-2 py-1 text-xs ${amount > daily ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-cu-accent-soft text-cu-accent-text"}`}>
                  {amount} / {daily} {measure === "points" ? "pts" : "min"}
                </span>
              </div>
              <p className="mt-2 text-xs text-cu-text-secondary">Working hours {minutesToTime(start)}–{minutesToTime(end)}</p>
              <ul className="mt-2 space-y-1 text-xs text-cu-text-secondary">
                {assigned.map((task) => (
                  <li key={task.id} className="flex items-center justify-between gap-2">
                    <Link href={`/t/${task.id}`} className="truncate hover:text-cu-accent-text hover:underline">{task.taskName}</Link>
                    <span className="shrink-0">{task.status} · {dueDayKey(taskDue(task)) ?? "Unscheduled"}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    );
  }

  if (view === "everything") {
    return (
      <ul data-testid="everything-view" className="divide-y divide-cu-border rounded-lg border border-cu-border bg-cu-surface m-3 text-xs text-cu-text">
        {(everything.data ?? []).map((task) => (
          <li key={String(task.id)} className="flex items-center justify-between gap-2 px-3 py-2">
            <Link href={`/t/${String(task.id)}`} className="truncate font-medium hover:text-cu-accent-text hover:underline">
              {String(task.task_name)}
            </Link>
            <div className="flex shrink-0 items-center gap-2">
              <StatusPill status={String(task.status)} />
              <span className="text-cu-text-muted">{task.due_date ? String(task.due_date).slice(0, 10) : "No due date"}</span>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return <EmbedView selected={selected} listId={listId} />;
}
