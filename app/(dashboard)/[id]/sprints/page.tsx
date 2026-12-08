"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, CheckCircle2, ArrowRightLeft, Trash2, Zap } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  addTaskToSprint,
  createSprint,
  createSprintFolder,
  listSprintFolders,
  listSprintTasks,
  listWorkspaceTasks,
} from "@/lib/supabase/suite";
import {
  listSprintsV2,
  removeTaskFromSprint,
  rolloverSprintRpc,
  SprintV2,
  updateSprint,
  updateSprintTaskPoints,
} from "@/lib/supabase/phase5";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";
import type { BurndownDatum, VelocityDatum } from "../../_components/Sprints/SprintCharts";

const SprintCharts = dynamic(() => import("../../_components/Sprints/SprintCharts"), {
  ssr: false,
  loading: () => (
    <div className="h-52 rounded-xl border border-cu-border bg-cu-surface p-4 text-xs text-cu-text-muted">
      Loading sprint analytics…
    </div>
  ),
});

function SprintCard({
  sprint,
  allSprints,
  sprintRows,
  allTasks,
  taskMap,
  people,
  onRun,
}: {
  sprint: SprintV2;
  allSprints: SprintV2[];
  sprintRows: Array<{ sprintId: string; taskId: string; points: number }>;
  allTasks: Array<{ id: string; name: string; status: string; taskType?: string }>;
  taskMap: Map<string, { id: string; name: string; status: string; taskType?: string }>;
  people: Array<{ id: string; signUpFullName: string; signUpEmail: string }>;
  onRun: (work: () => Promise<void>) => Promise<void>;
}) {
  const [taskId, setTaskId] = useState("");
  const [points, setPoints] = useState("3");
  const [nextSprintId, setNextSprintId] = useState("");
  const [splitTaskId, setSplitTaskId] = useState<string | null>(null);
  const [splitAssigneeId, setSplitAssigneeId] = useState("");
  const [splitPts, setSplitPts] = useState("2");

  const backlog = useMemo(
    () => allTasks.filter((task) => !sprintRows.some((row) => row.taskId === task.id)),
    [allTasks, sprintRows]
  );

  const totalPoints = sprintRows.reduce((sum, row) => sum + row.points, 0);
  const completedPoints = sprintRows.reduce(
    (sum, row) => sum + (taskMap.get(row.taskId)?.status === "completed" ? row.points : 0),
    0
  );
  const pct = totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : 0;

  const badgeStyle =
    sprint.status === "active"
      ? "bg-cu-accent/15 text-cu-accent-text"
      : sprint.status === "completed"
        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
        : "bg-cu-hover text-cu-text-secondary";

  return (
    <section
      data-testid="sprint-card"
      className="rounded-xl border border-cu-border bg-cu-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-cu-text">{sprint.name}</h2>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${badgeStyle}`}>
              {sprint.status}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-cu-text-muted">
            {sprint.startsOn || "No start"} → {sprint.endsOn || "No end"} · {completedPoints}/{totalPoints} pts ({pct}%)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {sprint.status === "planned" ? (
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-medium text-white hover:opacity-90"
              onClick={() => void onRun(() => updateSprint(sprint.id, { status: "active" }))}
            >
              <Play className="h-3 w-3" /> Start Sprint
            </button>
          ) : null}
          {sprint.status !== "completed" ? (
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/30 px-2.5 text-xs font-medium text-emerald-600 hover:bg-emerald-500/10"
              onClick={() =>
                void onRun(async () => {
                  await rolloverSprintRpc(sprint.id, nextSprintId || null);
                })
              }
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Complete & Rollover
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2.5 h-1.5 w-full rounded-full bg-cu-hover">
        <div className="h-1.5 rounded-full bg-cu-accent transition-all" style={{ width: `${pct}%` }} />
      </div>

      <ul className="mt-3 divide-y divide-cu-border text-xs">
        {sprintRows.map((row) => {
          const t = taskMap.get(row.taskId);
          return (
            <li key={row.taskId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="flex items-center gap-2">
                <span className="font-medium text-cu-text">
                  {t?.name ?? row.taskId} {t?.taskType === "milestone" ? "◆" : ""}
                </span>
                <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[11px] capitalize text-cu-text-muted">
                  {t?.status ?? "todo"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={1000}
                  defaultValue={row.points}
                  aria-label={`Points for ${t?.name ?? row.taskId}`}
                  className={`${fieldClass} h-7 w-16 text-center`}
                  onBlur={(e) => {
                    const next = Number(e.target.value);
                    if (!Number.isNaN(next) && next !== row.points) {
                      void onRun(() => updateSprintTaskPoints(sprint.id, row.taskId, next));
                    }
                  }}
                />
                <span className="text-cu-text-muted">pts</span>
                <button
                  type="button"
                  className="text-[11px] text-cu-accent-text hover:underline"
                  onClick={() => setSplitTaskId(splitTaskId === row.taskId ? null : row.taskId)}
                >
                  Split
                </button>
                <button
                  type="button"
                  aria-label="Remove task from sprint"
                  className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                  onClick={() => void onRun(() => removeTaskFromSprint(sprint.id, row.taskId))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {splitTaskId === row.taskId ? (
                <div className="mt-1 flex w-full flex-wrap items-center gap-2 rounded-md bg-cu-page p-2">
                  <select
                    className={`${fieldClass} h-7`}
                    value={splitAssigneeId}
                    onChange={(e) => setSplitAssigneeId(e.target.value)}
                    aria-label="Assignee for points split"
                  >
                    <option value="">Select assignee</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.signUpFullName || p.signUpEmail}
                      </option>
                    ))}
                  </select>
                  <input
                    className={`${fieldClass} h-7 w-16`}
                    type="number"
                    value={splitPts}
                    onChange={(e) => setSplitPts(e.target.value)}
                    aria-label="Assignee points"
                  />
                  <button
                    type="button"
                    className="rounded bg-cu-accent px-2 py-1 text-[11px] font-medium text-white"
                    onClick={() => {
                      if (!splitAssigneeId) return;
                      void onRun(async () => {
                        await updateSprintTaskPoints(sprint.id, row.taskId, row.points, {
                          [splitAssigneeId]: Number(splitPts) || 0,
                        });
                        setSplitTaskId(null);
                      });
                    }}
                  >
                    Save Split
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
        {sprintRows.length === 0 ? (
          <li className="py-3 text-cu-text-muted">No tasks pulled into this sprint yet.</li>
        ) : null}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-cu-border pt-3">
        <select
          className={fieldClass}
          value={taskId}
          onChange={(event) => setTaskId(event.target.value)}
          aria-label="Backlog task"
        >
          <option value="">Pull from backlog…</option>
          {backlog.map((task) => (
            <option key={task.id} value={task.id}>
              {task.name}
            </option>
          ))}
        </select>
        <input
          className={`${fieldClass} w-16`}
          type="number"
          value={points}
          onChange={(event) => setPoints(event.target.value)}
          aria-label="Points"
        />
        <button
          type="button"
          className="h-8 rounded-md bg-cu-accent px-3 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          disabled={!taskId}
          onClick={() =>
            void onRun(async () => {
              if (!taskId) return;
              await addTaskToSprint(sprint.id, taskId, Number(points) || 0);
              setTaskId("");
            })
          }
        >
          Add
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            className={fieldClass}
            value={nextSprintId}
            onChange={(event) => setNextSprintId(event.target.value)}
            aria-label="Next sprint"
          >
            <option value="">Rollover target sprint…</option>
            {allSprints
              .filter((item) => item.id !== sprint.id)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!nextSprintId}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text hover:bg-cu-hover disabled:opacity-50"
            onClick={() =>
              void onRun(async () => {
                if (!nextSprintId) return;
                await rolloverSprintRpc(sprint.id, nextSprintId);
              })
            }
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> Move unfinished
          </button>
        </div>
      </div>
    </section>
  );
}

export default function SprintsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [folderName, setFolderName] = useState("");
  const [sprintName, setSprintName] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [folderId, setFolderId] = useState("");

  const folders = useQuery({
    queryKey: ["sprintFolders", workspaceId],
    queryFn: () => listSprintFolders(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const folderIdsKey = (folders.data ?? []).map((f) => f.id).join(",");
  const sprints = useQuery({
    queryKey: ["sprintsV2", folderIdsKey],
    queryFn: () => listSprintsV2((folders.data ?? []).map((f) => f.id)),
    enabled: Boolean(folders.data),
  });
  const sprintIdsKey = (sprints.data ?? []).map((s) => s.id).join(",");
  const sprintTasks = useQuery({
    queryKey: ["sprintTasks", sprintIdsKey],
    queryFn: () => listSprintTasks((sprints.data ?? []).map((s) => s.id)),
    enabled: Boolean(sprints.data),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["sprintPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const taskMap = useMemo(
    () => new Map((tasks.data ?? []).map((task) => [task.id, task])),
    [tasks.data]
  );

  const velocityData = useMemo<VelocityDatum[]>(() => {
    return (sprints.data ?? []).slice(0, 6).reverse().map((s) => {
      const rows = (sprintTasks.data ?? []).filter((r) => r.sprintId === s.id);
      const committed = rows.reduce((sum, r) => sum + r.points, 0);
      const completed =
        s.velocityPoints > 0
          ? s.velocityPoints
          : rows.reduce((sum, r) => sum + (taskMap.get(r.taskId)?.status === "completed" ? r.points : 0), 0);
      return { name: s.name, committed, completed };
    });
  }, [sprints.data, sprintTasks.data, taskMap]);

  const burndownData = useMemo<BurndownDatum[]>(() => {
    const active = (sprints.data ?? []).find((s) => s.status === "active") ?? (sprints.data ?? [])[0];
    if (!active) {
      return [
        { day: "D1", ideal: 20, remaining: 20, completed: 0 },
        { day: "D5", ideal: 10, remaining: 12, completed: 8 },
        { day: "D10", ideal: 0, remaining: 0, completed: 20 },
      ];
    }
    const rows = (sprintTasks.data ?? []).filter((r) => r.sprintId === active.id);
    const total = Math.max(1, rows.reduce((sum, r) => sum + r.points, 0));
    const done = rows.reduce((sum, r) => sum + (taskMap.get(r.taskId)?.status === "completed" ? r.points : 0), 0);
    const steps = 6;
    return Array.from({ length: steps }, (_, i) => {
      const ratio = i / (steps - 1);
      const ideal = Math.round(total * (1 - ratio));
      const completedSoFar = Math.round(done * ratio);
      const remaining = Math.max(0, total - completedSoFar);
      return { day: `Day ${i * 2 + 1}`, ideal, remaining, completed: completedSoFar };
    });
  }, [sprints.data, sprintTasks.data, taskMap]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["sprintFolders", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: ["sprintsV2"] });
    await queryClient.invalidateQueries({ queryKey: ["sprintTasks"] });
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update sprints.");
    }
  };

  const effectiveFolderId = folderId || folders.data?.[0]?.id || "";

  return (
    <HubFrame
      title="Sprints"
      subtitle="Sprint Folders, lifecycle controls, per-assignee points split, rollover RPC, and live Burndown/Burnup/Velocity."
      error={error}
      actions={
        <PrimaryButton
          onClick={() =>
            void run(async () => {
              await createSprintFolder(workspaceId, folderName || "Sprint Folder", null);
              setFolderName("");
            })
          }
        >
          <span className="inline-flex items-center gap-1">
            <Zap className="h-3.5 w-3.5" /> New folder
          </span>
        </PrimaryButton>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3">
        <input
          className={fieldClass}
          value={folderName}
          onChange={(event) => setFolderName(event.target.value)}
          placeholder="Sprint folder name"
          aria-label="Folder name"
        />
        <select
          className={fieldClass}
          value={effectiveFolderId}
          onChange={(event) => setFolderId(event.target.value)}
          aria-label="Sprint folder"
        >
          <option value="">Select folder…</option>
          {(folders.data ?? []).map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.name}
            </option>
          ))}
        </select>
        <input
          className={fieldClass}
          value={sprintName}
          onChange={(event) => setSprintName(event.target.value)}
          placeholder="Sprint name (e.g. Sprint 12)"
          aria-label="Sprint name"
        />
        <input className={fieldClass} type="date" value={starts} onChange={(event) => setStarts(event.target.value)} aria-label="Start date" />
        <input className={fieldClass} type="date" value={ends} onChange={(event) => setEnds(event.target.value)} aria-label="End date" />
        <PrimaryButton
          onClick={() =>
            void run(async () => {
              if (!effectiveFolderId) throw new Error("Create or select a Sprint Folder first.");
              await createSprint(effectiveFolderId, sprintName || "New Sprint", starts, ends);
              setSprintName("");
            })
          }
        >
          Add sprint
        </PrimaryButton>
      </div>

      {(sprints.data ?? []).length > 0 ? (
        <div className="mb-5">
          <SprintCharts velocityData={velocityData} burndownData={burndownData} />
        </div>
      ) : null}

      {(folders.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No sprint folders"
          body="Create a Sprint Folder, add dated sprints, estimate points, and track burndown & velocity."
          label="Create sprint folder"
          onClick={() => void run(() => createSprintFolder(workspaceId, "Sprint Folder", null).then(() => undefined))}
        />
      ) : (
        <div className="space-y-4">
          {(sprints.data ?? []).map((sprint) => (
            <SprintCard
              key={sprint.id}
              sprint={sprint}
              allSprints={sprints.data ?? []}
              sprintRows={(sprintTasks.data ?? []).filter((row) => row.sprintId === sprint.id)}
              allTasks={tasks.data ?? []}
              taskMap={taskMap}
              people={people.data ?? []}
              onRun={run}
            />
          ))}
          {(sprints.data ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-6 text-center text-xs text-cu-text-muted">
              Folder ready — add your first sprint above.
            </p>
          ) : null}
        </div>
      )}
    </HubFrame>
  );
}
