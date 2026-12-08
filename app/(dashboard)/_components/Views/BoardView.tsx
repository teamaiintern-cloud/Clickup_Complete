"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Calendar, Flag, GripVertical, Layers, Plus } from "lucide-react";
import { TaskStatus } from "@/app/(dashboard)/[id]/home/types";
import { Task } from "@/app/server-actions/types";
import { persistTaskPlacement } from "@/lib/supabase/views";
import { createClient } from "@/lib/supabase/client";
import { requireCurrentUserId } from "@/lib/supabase/auth";
import { createAttachmentSignedUrl } from "@/lib/supabase/collaboration";
import { STATUS_ORDER, groupTasks, GroupBy } from "@/lib/views/viewState";
import { useData } from "@/context/DataProvider/DataProvider";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useViewControls } from "./ViewControls";
import { formatRelativeDate } from "@/lib/dateHelpers";

function priorityColor(priority: string) {
  switch (priority.toLowerCase()) {
    case "urgent":
      return "text-red-500";
    case "high":
      return "text-amber-500";
    case "normal":
      return "text-sky-500";
    default:
      return "text-cu-text-muted";
  }
}

function CardCover({ path }: { path: string }) {
  const { data: url } = useQuery({
    queryKey: ["boardCover", path],
    queryFn: () => createAttachmentSignedUrl(path),
    staleTime: 240_000,
  });
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      className="mb-2 h-24 w-full rounded-md object-cover border border-cu-border"
    />
  );
}

function SortableBoardCard({ task }: { task: Task }) {
  const id = task.id || task.taskName;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, data: { status: task.status } });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  const due = formatRelativeDate(task.dueDate);
  const extraLists = (task.linkedListIds ?? []).filter(
    (lid) => lid && lid !== task.listId
  );

  return (
    <article
      ref={setNodeRef}
      style={style}
      data-testid="board-card"
      data-task-id={task.id || ""}
      data-task-name={task.taskName}
      {...listeners}
      {...attributes}
      className={`group cursor-grab active:cursor-grabbing rounded-[10px] border border-cu-border bg-cu-page p-3 shadow-cu-1 transition-all hover:border-cu-border-strong ${
        isDragging ? "opacity-75 shadow-cu-4 ring-2 ring-cu-accent/50" : ""
      }`}
    >
      {task.coverStoragePath ? <CardCover path={task.coverStoragePath} /> : null}

      <div className="flex items-start gap-1.5">
        <span
          aria-label={`Drag ${task.taskName}`}
          className="mt-0.5 shrink-0 rounded p-0.5 text-cu-text-muted opacity-50 group-hover:opacity-100"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </span>

        <div className="min-w-0 flex-1">
          {task.customId && (
            <span className="mb-1 inline-block rounded bg-cu-surface px-1 py-0.5 font-mono text-[10px] text-cu-text-muted">
              {task.customId}
            </span>
          )}
          <Link
            href={task.id ? `/t/${task.id}` : "#"}
            className="block text-[13px] font-medium leading-snug text-cu-text hover:text-cu-accent-text"
          >
            {task.taskName}
          </Link>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-cu-text-secondary">
        <div className="flex flex-wrap items-center gap-1.5">
          {task.priority && (
            <span
              className={`inline-flex items-center gap-0.5 capitalize ${priorityColor(
                task.priority
              )}`}
            >
              <Flag className="h-3 w-3" />
              {task.priority}
            </span>
          )}
          {task.dueDate && (
            <span
              className={`inline-flex items-center gap-1 ${
                due.tone === "overdue" ? "font-semibold text-red-500" : "text-cu-text-muted"
              }`}
            >
              <Calendar className="h-3 w-3" />
              {due.label}
            </span>
          )}
          {extraLists.length > 0 && (
            <span
              data-testid="timl-badge"
              className="inline-flex items-center gap-0.5 rounded bg-cu-accent-soft px-1 py-0.5 text-[10px] font-medium text-cu-accent-text"
            >
              <Layers className="h-2.5 w-2.5" />+{extraLists.length}
            </span>
          )}
        </div>

        {(task.assignees ?? []).length > 0 && (
          <div className="flex -space-x-1.5">
            {(task.assignees ?? []).slice(0, 3).map((assignee) => (
              <span
                key={assignee.id}
                title={assignee.signUpFullName || assignee.signUpEmail}
                className="flex h-5 w-5 items-center justify-center rounded-full border border-cu-page bg-cu-accent text-[9px] font-bold text-white"
              >
                {(assignee.signUpFullName || assignee.signUpEmail || "U")
                  .charAt(0)
                  .toUpperCase()}
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function statusPillStyle(status: string, customColor?: string) {
  if (customColor) return { backgroundColor: customColor, color: "#fff" };
  if (status === "In Progress") return { backgroundColor: "#1090e0", color: "#fff" };
  if (status === "Completed") return { backgroundColor: "#16a34a", color: "#fff" };
  return undefined;
}

function BoardColumn({
  status,
  color,
  tasks,
  subgroup,
  wip,
  onAddTask,
}: {
  status: string;
  color?: string;
  tasks: Task[];
  subgroup: GroupBy;
  wip: number;
  onAddTask: (status: string, name: string) => Promise<void>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `column:${status}` });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const sortableIds = useMemo(
    () => tasks.map((t) => t.id || t.taskName),
    [tasks]
  );

  const submitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setSaving(true);
    try {
      await onAddTask(status, draft.trim());
      setDraft("");
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  const overWip = wip > 0 && tasks.length > wip;

  return (
    <section
      ref={setNodeRef}
      data-testid={`board-column-${status}`}
      className={`flex min-w-[272px] max-w-[340px] flex-1 flex-col rounded-xl border bg-cu-surface p-2.5 transition-colors ${
        isOver
          ? "border-cu-accent bg-cu-accent-soft/20"
          : overWip
            ? "border-red-500/50"
            : "border-cu-border"
      }`}
    >
      <header className="mb-2.5 flex items-center justify-between gap-2 px-0.5 text-xs font-semibold">
        <span
          style={statusPillStyle(status, color)}
          className="inline-flex items-center rounded-md bg-cu-hover px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-cu-text"
        >
          {status}
        </span>
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-cu-text-muted">
          <span className="rounded-full bg-cu-page px-1.5 py-0.5 border border-cu-border">
            {tasks.length}
            {wip > 0 ? ` / ${wip}` : ""}
          </span>
          {overWip ? (
            <span
              data-testid="wip-warning"
              className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400"
            >
              Over WIP
            </span>
          ) : null}
        </span>
      </header>

      <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
        <div className="flex flex-1 flex-col gap-2">
          {(subgroup === "none"
            ? [{ id: "all", label: "", tasks }]
            : groupTasks(tasks, subgroup)
          ).map((section) => (
            <div key={section.id} data-testid="board-subgroup" className="space-y-2">
              {section.label ? (
                <p className="px-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                  {section.label} ({section.tasks.length})
                </p>
              ) : null}
              {section.tasks.map((task) => (
                <SortableBoardCard key={task.id || task.taskName} task={task} />
              ))}
            </div>
          ))}
        </div>
      </SortableContext>

      <div className="mt-2.5 pt-2 border-t border-cu-border/60">
        {adding ? (
          <form onSubmit={submitAdd} className="space-y-1.5">
            <input
              autoFocus
              data-testid={`board-add-input-${status}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Task name..."
              className="h-8 w-full rounded-md border border-cu-accent bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === "Escape") setAdding(false);
              }}
            />
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={saving || !draft.trim()}
                className="h-7 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                {saving ? "Adding..." : "Save"}
              </button>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text-secondary hover:bg-cu-hover"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            data-testid={`board-add-task-${status}`}
            onClick={() => setAdding(true)}
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Task</span>
          </button>
        )}
      </div>
    </section>
  );
}

export default function BoardView({ tasks }: { tasks: Task[] }) {
  const queryClient = useQueryClient();
  const controls = useViewControls();
  const { listId } = useData();
  const { workspaceId } = useGetCurrentWorkspace();
  const [error, setError] = useState("");
  const [localTasks, setLocalTasks] = useState(tasks);

  useEffect(() => {
    if (!error) setLocalTasks(tasks);
  }, [error, tasks]);

  const { data: customStatuses = [] } = useQuery({
    queryKey: ["boardCustomStatuses", workspaceId, listId],
    queryFn: async () => {
      if (!workspaceId) return [];
      const supabase = createClient();
      const { data } = await supabase
        .from("custom_statuses")
        .select("id, name, color, status_group, position")
        .eq("workspace_id", workspaceId)
        .or(listId ? `list_id.eq.${listId},list_id.is.null` : "list_id.is.null")
        .order("position", { ascending: true });
      return data ?? [];
    },
    enabled: Boolean(workspaceId),
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const sourceTasks = localTasks.length ? localTasks : tasks;
  const subgroup =
    controls?.subgroup && controls.subgroup !== "status" ? controls.subgroup : "none";
  const selected = controls?.savedViews.find((view) => view.id === controls.selectedId);
  const wipMap =
    selected?.config.wip && typeof selected.config.wip === "object"
      ? (selected.config.wip as Record<string, number>)
      : {};

  const columns = useMemo(() => {
    const colorByLabel = new Map<string, string>();
    for (const cs of customStatuses) {
      colorByLabel.set(String(cs.name), String(cs.color));
    }
    return STATUS_ORDER.map((label) => ({
      id: label,
      label,
      color: colorByLabel.get(label),
      tasks: sourceTasks
        .filter((t) => t.status === label)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    }));
  }, [sourceTasks, customStatuses]);

  const computeFractionalRank = (orderedSiblings: Task[], insertIndex: number): Array<{ id: string; position: number }> => {
    const prev = orderedSiblings[insertIndex - 1]?.position;
    const next = orderedSiblings[insertIndex]?.position;
    if (prev !== undefined && next !== undefined && next - prev > 1) {
      return [{ id: "__MOVED__", position: Math.floor((prev + next) / 2) }];
    }
    if (prev === undefined && next !== undefined && next > 1) {
      return [{ id: "__MOVED__", position: Math.floor(next / 2) }];
    }
    if (prev !== undefined && next === undefined) {
      return [{ id: "__MOVED__", position: prev + 1000 }];
    }
    if (orderedSiblings.length === 0) {
      return [{ id: "__MOVED__", position: 1000 }];
    }
    // Rebalance full column with 1000-step spacing
    const allIds = orderedSiblings.map((t) => t.id || "");
    allIds.splice(insertIndex, 0, "__MOVED__");
    return allIds.filter(Boolean).map((id, idx) => ({ id, position: (idx + 1) * 1000 }));
  };

  const place = async (task: Task, targetStatus: TaskStatus, insertIndex: number) => {
    if (!task.id) return;
    setError("");
    const previous = sourceTasks;
    const siblings = previous
      .filter((item) => item.status === targetStatus && item.id !== task.id)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const clampedIdx = Math.max(0, Math.min(insertIndex, siblings.length));
    const updates = computeFractionalRank(siblings, clampedIdx).map((u) => ({
      id: u.id === "__MOVED__" ? task.id! : u.id,
      position: u.position,
    }));

    const posMap = new Map(updates.map((u) => [u.id, u.position]));
    setLocalTasks(
      previous.map((item) =>
        item.id === task.id
          ? { ...item, status: targetStatus, position: posMap.get(task.id ?? "") ?? item.position }
          : posMap.has(item.id || "")
            ? { ...item, position: posMap.get(item.id || "") }
            : item
      )
    );

    try {
      await Promise.all(
        updates.map((u) =>
          persistTaskPlacement(u.id, {
            ...(u.id === task.id ? { status: targetStatus } : {}),
            position: u.position,
          })
        )
      );
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setLocalTasks(previous);
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      setError(caught instanceof Error ? caught.message : "Could not save the board order.");
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    const activeId = String(event.active.id || "");
    const overId = String(event.over?.id || "");
    if (!activeId || !overId || activeId === overId) return;

    const dragged = sourceTasks.find((t) => (t.id || t.taskName) === activeId);
    if (!dragged || !dragged.id) return;

    if (overId.startsWith("column:")) {
      const targetStatus = overId.slice("column:".length) as TaskStatus;
      const count = sourceTasks.filter(
        (t) => t.status === targetStatus && t.id !== dragged.id
      ).length;
      void place(dragged, targetStatus, count);
      return;
    }

    const overTask = sourceTasks.find((t) => (t.id || t.taskName) === overId);
    if (!overTask) return;
    const targetStatus = overTask.status as TaskStatus;
    const targetColTasks = sourceTasks
      .filter((t) => t.status === targetStatus && t.id !== dragged.id)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const overIndex = targetColTasks.findIndex((t) => (t.id || t.taskName) === overId);
    void place(dragged, targetStatus, overIndex >= 0 ? overIndex : targetColTasks.length);
  };

  const handleAddTask = async (statusLabel: string, name: string) => {
    if (!listId) return;
    setError("");
    const userId = await requireCurrentUserId();
    const supabase = createClient();
    const dbStatus =
      statusLabel === "In Progress"
        ? "in_progress"
        : statusLabel === "Completed"
          ? "completed"
          : "todo";
    const colTasks = sourceTasks.filter((t) => t.status === statusLabel);
    const maxPos = colTasks.reduce((max, t) => Math.max(max, t.position ?? 0), 0);
    const { error: insertErr } = await supabase.from("tasks").insert({
      list_id: listId,
      creator_id: userId,
      task_name: name,
      status: dbStatus,
      position: maxPos + 1000,
    });
    if (insertErr) {
      setError(insertErr.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragEnd={onDragEnd}
    >
      <div data-testid="board-view" className="flex min-w-0 gap-3 overflow-x-auto p-3">
        {columns.map((column) => (
          <BoardColumn
            key={column.id}
            status={column.label}
            color={column.color}
            tasks={column.tasks}
            subgroup={subgroup}
            wip={Number(wipMap[column.label] ?? 0)}
            onAddTask={handleAddTask}
          />
        ))}
      </div>
      {error ? (
        <p data-testid="board-error" className="px-3 pb-3 text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}
    </DndContext>
  );
}
