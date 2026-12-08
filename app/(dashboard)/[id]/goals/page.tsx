"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Target, Trash2, RefreshCw, Plus, MessageSquarePlus, FolderOpen } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  createGoal,
  createGoalFolder,
  createQuickTask,
  listGoalFolders,
  listWorkspaceTasks,
  setGoalTargetValue,
  setTaskType,
} from "@/lib/supabase/suite";
import {
  addGoalTargetV2,
  computeGoalRollupRpc,
  deleteGoal,
  deleteGoalTarget,
  GoalCheckIn,
  GoalTargetV2,
  GoalV2,
  listGoalsV2,
  listGoalTargetsV2,
  listWorkspaceSpaces,
  updateGoal,
} from "@/lib/supabase/phase5";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

function GoalCard({
  goal,
  targets,
  tasks,
  spaces,
  ownerName,
  currentUserName,
  workspaceId,
  onRun,
}: {
  goal: GoalV2;
  targets: GoalTargetV2[];
  tasks: Array<{ id: string; name: string }>;
  spaces: Array<{ id: string; name: string }>;
  ownerName: string;
  currentUserName: string;
  workspaceId: string;
  onRun: (work: () => Promise<void>) => Promise<void>;
}) {
  const [kind, setKind] = useState<GoalTargetV2["kind"]>("number");
  const [label, setLabel] = useState("");
  const [targetValue, setTargetValue] = useState("10");
  const [linkedTaskId, setLinkedTaskId] = useState("");
  const [linkedSpaceId, setLinkedSpaceId] = useState("");
  const [checkInNote, setCheckInNote] = useState("");
  const [checkInStatus, setCheckInStatus] = useState<GoalCheckIn["status"]>("on_track");
  const [showCheckIn, setShowCheckIn] = useState(false);

  const progress =
    targets.length === 0
      ? 0
      : Math.round(
          (targets.reduce(
            (sum, row) => sum + (row.targetValue <= 0 ? 0 : Math.min(1, row.currentValue / row.targetValue)),
            0
          ) /
            targets.length) *
            100
        );

  const latestCheckIn = goal.checkIns[0];
  const checkInColor =
    latestCheckIn?.status === "off_track"
      ? "bg-red-500/15 text-red-500"
      : latestCheckIn?.status === "at_risk"
        ? "bg-amber-500/15 text-amber-500"
        : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";

  return (
    <section data-testid="goal-card" className="rounded-xl border border-cu-border bg-cu-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-cu-accent-text" />
            <h2 className="text-sm font-semibold text-cu-text">{goal.name}</h2>
            {latestCheckIn ? (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${checkInColor}`}>
                {latestCheckIn.status.replace("_", " ")}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-cu-text-muted">
            Owner: {ownerName} · Due: {goal.deadline ? new Date(goal.deadline).toLocaleDateString() : "No deadline"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-cu-text">{progress}%</span>
          <button
            type="button"
            title="Recalculate auto-rollup targets"
            className="rounded border border-cu-border p-1 text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => void onRun(async () => { await computeGoalRollupRpc(goal.id); })}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Add check-in"
            className="rounded border border-cu-border p-1 text-cu-text-secondary hover:bg-cu-hover"
            onClick={() => setShowCheckIn((prev) => !prev)}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={`Delete goal ${goal.name}`}
            className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
            onClick={() => void onRun(() => deleteGoal(goal.id))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 h-2 w-full rounded-full bg-cu-hover">
        <div className="h-2 rounded-full bg-cu-accent transition-all" style={{ width: `${progress}%` }} />
      </div>

      <ul className="mt-3 divide-y divide-cu-border text-xs">
        {targets.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex items-center gap-2">
              <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cu-text-muted">
                {row.kind}
              </span>
              <span className="font-medium text-cu-text">{row.label}</span>
              <span className="text-cu-text-muted">
                ({row.currentValue}/{row.targetValue})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {row.kind === "boolean" ? (
                <button
                  type="button"
                  className="rounded border border-cu-border px-2 py-0.5 text-cu-text hover:bg-cu-hover"
                  onClick={() => void onRun(() => setGoalTargetValue(row.id, row.currentValue >= 1 ? 0 : 1))}
                >
                  {row.currentValue >= 1 ? "Done" : "Not done"}
                </button>
              ) : row.autoRollup || row.kind === "task" || row.kind === "milestone" ? (
                <span className="text-[11px] text-cu-accent-text">Auto-rollup</span>
              ) : (
                <input
                  className={`${fieldClass} h-7 w-20`}
                  type="number"
                  defaultValue={row.currentValue}
                  aria-label={`Current value for ${row.label}`}
                  onBlur={(event) => void onRun(() => setGoalTargetValue(row.id, Number(event.target.value) || 0))}
                />
              )}
              <button
                type="button"
                aria-label="Delete target"
                className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                onClick={() => void onRun(() => deleteGoalTarget(row.id))}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {showCheckIn ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs">
          <select
            className={`${fieldClass} h-7`}
            value={checkInStatus}
            onChange={(e) => setCheckInStatus(e.target.value as GoalCheckIn["status"])}
            aria-label="Check-in status"
          >
            <option value="on_track">On track</option>
            <option value="at_risk">At risk</option>
            <option value="off_track">Off track</option>
          </select>
          <input
            className={`${fieldClass} h-7 flex-1`}
            value={checkInNote}
            onChange={(e) => setCheckInNote(e.target.value)}
            placeholder="Share a progress update…"
          />
          <PrimaryButton
            onClick={() => {
              if (!checkInNote.trim()) return;
              const entry: GoalCheckIn = {
                id: crypto.randomUUID(),
                author: currentUserName,
                status: checkInStatus,
                note: checkInNote.trim(),
                createdAt: new Date().toISOString(),
              };
              void onRun(async () => {
                await updateGoal(goal.id, { checkIns: [entry, ...goal.checkIns].slice(0, 20) });
                setCheckInNote("");
                setShowCheckIn(false);
              });
            }}
          >
            Post check-in
          </PrimaryButton>
        </div>
      ) : null}

      {goal.checkIns.length > 0 ? (
        <div className="mt-2.5 rounded-lg bg-cu-page px-3 py-2 text-[11px] text-cu-text-secondary">
          <span className="font-semibold text-cu-text">{goal.checkIns[0].author}:</span> {goal.checkIns[0].note}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-cu-border pt-3">
        <select
          className={fieldClass}
          value={kind}
          onChange={(event) => setKind(event.target.value as GoalTargetV2["kind"])}
          aria-label="Target type"
        >
          <option value="number">Number</option>
          <option value="currency">Currency ($)</option>
          <option value="boolean">True/False</option>
          <option value="task">Linked Task</option>
          <option value="milestone">Milestone</option>
          <option value="space">Space Auto-Rollup</option>
        </select>
        <input
          className={fieldClass}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Target label"
          aria-label="Target label"
        />
        {kind === "number" || kind === "currency" ? (
          <input
            className={`${fieldClass} w-20`}
            type="number"
            value={targetValue}
            onChange={(event) => setTargetValue(event.target.value)}
            aria-label="Target value"
          />
        ) : null}
        {kind === "task" || kind === "milestone" ? (
          <select
            className={fieldClass}
            value={linkedTaskId}
            onChange={(event) => setLinkedTaskId(event.target.value)}
            aria-label="Linked task"
          >
            <option value="">Auto-create or pick task…</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.name}
              </option>
            ))}
          </select>
        ) : null}
        {kind === "space" ? (
          <select
            className={fieldClass}
            value={linkedSpaceId}
            onChange={(event) => setLinkedSpaceId(event.target.value)}
            aria-label="Linked space"
          >
            <option value="">Select Space to roll up…</option>
            {spaces.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 text-xs font-medium text-white hover:opacity-90"
          onClick={() =>
            void onRun(async () => {
              let taskRef = linkedTaskId;
              if ((kind === "task" || kind === "milestone") && !taskRef) {
                const created = await createQuickTask(
                  workspaceId,
                  label || `${goal.name} target`,
                  "",
                  kind === "milestone" ? "milestone" : "task"
                );
                taskRef = created.id;
                if (kind === "milestone") await setTaskType(created.id, "milestone");
              }
              if (kind === "milestone" && taskRef) await setTaskType(taskRef, "milestone");
              await addGoalTargetV2({
                goalId: goal.id,
                kind,
                label: label || (kind === "space" ? "Space tasks rollup" : kind),
                targetValue: kind === "boolean" ? 1 : Number(targetValue) || 1,
                taskId: taskRef || null,
                sourceSpaceId: kind === "space" ? linkedSpaceId || spaces[0]?.id || null : null,
              });
              setLabel("");
              setLinkedTaskId("");
            })
          }
        >
          <Plus className="h-3.5 w-3.5" /> Add target
        </button>
      </div>
    </section>
  );
}

export default function GoalsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [folderName, setFolderName] = useState("");
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<string>("all");
  const [name, setName] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [folderId, setFolderId] = useState("");

  const folders = useQuery({
    queryKey: ["goalFolders", workspaceId],
    queryFn: () => listGoalFolders(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const goals = useQuery({
    queryKey: ["goalsV2", workspaceId],
    queryFn: () => listGoalsV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const goalIdsKey = (goals.data ?? []).map((g) => g.id).join(",");
  const targets = useQuery({
    queryKey: ["goalTargetsV2", goalIdsKey],
    queryFn: () => listGoalTargetsV2((goals.data ?? []).map((g) => g.id)),
    enabled: Boolean(goals.data),
  });
  const people = useQuery({
    queryKey: ["goalPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spaces = useQuery({
    queryKey: ["goalSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const peopleMap = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || "Member"])),
    [people.data]
  );
  const currentUserName = peopleMap.get(userId ?? "") ?? "You";

  const visibleGoals = useMemo(() => {
    const all = goals.data ?? [];
    if (selectedFolderFilter === "all") return all;
    if (selectedFolderFilter === "unfiled") return all.filter((g) => !g.folderId);
    return all.filter((g) => g.folderId === selectedFolderFilter);
  }, [goals.data, selectedFolderFilter]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["goalsV2", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: ["goalTargetsV2"] });
    await queryClient.invalidateQueries({ queryKey: ["goalFolders", workspaceId] });
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update goals.");
    }
  };

  return (
    <HubFrame
      title="Goals"
      subtitle="OKRs, Folders, auto-rollup targets from Tasks & Spaces, and status check-ins."
      error={error}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3">
        <input
          className={fieldClass}
          value={folderName}
          onChange={(event) => setFolderName(event.target.value)}
          placeholder="New folder"
          aria-label="Goal folder"
        />
        <PrimaryButton
          onClick={() =>
            void run(async () => {
              await createGoalFolder(workspaceId, folderName || "Q1 OKRs");
              setFolderName("");
            })
          }
        >
          Add folder
        </PrimaryButton>
        <div className="h-6 w-px bg-cu-border mx-1 hidden sm:block" />
        <input
          className={fieldClass}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Goal title"
          aria-label="Goal name"
        />
        <select className={fieldClass} value={folderId} onChange={(event) => setFolderId(event.target.value)} aria-label="Folder">
          <option value="">No folder</option>
          {(folders.data ?? []).map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.name}
            </option>
          ))}
        </select>
        <select className={fieldClass} value={ownerId} onChange={(event) => setOwnerId(event.target.value)} aria-label="Owner">
          <option value="">Owner</option>
          {(people.data ?? []).map((person) => (
            <option key={person.id} value={person.id}>
              {person.signUpFullName || person.signUpEmail}
            </option>
          ))}
        </select>
        <input className={fieldClass} type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} aria-label="Deadline" />
        <PrimaryButton
          onClick={() =>
            void run(async () => {
              await createGoal({
                workspaceId,
                folderId: folderId || null,
                ownerId: ownerId || null,
                name: name || "New Goal",
                deadline: deadline ? new Date(deadline).toISOString() : null,
              });
              setName("");
            })
          }
        >
          Add goal
        </PrimaryButton>
      </div>

      {/* Folder Tabs */}
      {(folders.data ?? []).length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setSelectedFolderFilter("all")}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${selectedFolderFilter === "all" ? "bg-cu-accent text-white" : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"}`}
          >
            All ({(goals.data ?? []).length})
          </button>
          {(folders.data ?? []).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFolderFilter(f.id)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${selectedFolderFilter === f.id ? "bg-cu-accent text-white" : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"}`}
            >
              <FolderOpen className="h-3 w-3" /> {f.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedFolderFilter("unfiled")}
            className={`rounded-full px-3 py-1 font-medium ${selectedFolderFilter === "unfiled" ? "bg-cu-accent text-white" : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"}`}
          >
            Unfiled
          </button>
        </div>
      ) : null}

      {(goals.data ?? []).length === 0 ? (
        <EmptyCreate
          title="No goals yet"
          body="Create a Goal, attach Number, Currency, Task, or Space auto-rollup targets, and post status check-ins."
          label="Create goal"
          onClick={() =>
            void run(() =>
              createGoal({ workspaceId, folderId: null, ownerId: userId ?? null, name: "Launch Q1 Milestone", deadline: null }).then(
                () => undefined
              )
            )
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleGoals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              targets={(targets.data ?? []).filter((t) => t.goalId === goal.id)}
              tasks={tasks.data ?? []}
              spaces={spaces.data ?? []}
              ownerName={goal.ownerId ? peopleMap.get(goal.ownerId) ?? "Unassigned" : "Unassigned"}
              currentUserName={currentUserName}
              workspaceId={workspaceId}
              onRun={run}
            />
          ))}
        </div>
      )}
    </HubFrame>
  );
}
