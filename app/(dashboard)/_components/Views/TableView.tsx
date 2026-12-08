"use client";

import { Fragment, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TaskPriority, TaskStatus } from "@/app/(dashboard)/[id]/home/types";
import { Task } from "@/app/server-actions/types";
import { patchSavedView, persistTaskPlacement, taskDue } from "@/lib/supabase/views";
import { dateFromDayKey, dueDayKey, groupTasks } from "@/lib/views/viewState";
import { createClient } from "@/lib/supabase/client";
import { upsertFieldValue } from "@/lib/supabase/collaboration";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { useData } from "@/context/DataProvider/DataProvider";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useViewControls } from "./ViewControls";
import { getClickApps } from "@/lib/supabase/suite";

const PAGE_SIZE = 20;
const EDITABLE = ["text", "number", "date", "checkbox", "dropdown"];

type FieldRow = { id: string; name: string; field_type: string; config: { options?: string[] } };
type ValueRow = { field_id: string; task_id: string; value: unknown };

function columnSettings(config: Record<string, unknown> | undefined) {
  const columns = config?.columns;
  return columns && typeof columns === "object"
    ? (columns as Record<string, { visible?: boolean; width?: number }>)
    : {};
}

export default function TableView({ tasks }: { tasks: Task[] }) {
  const controls = useViewControls();
  const queryClient = useQueryClient();
  const { listId, spaceId } = useData();
  const { workspaceId } = useGetCurrentWorkspace();
  const apps = useQuery({
    queryKey: ["clickapps", spaceId],
    queryFn: () => getClickApps(spaceId),
    enabled: Boolean(spaceId),
  });
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [liveWidths, setLiveWidths] = useState<Record<string, number>>({});
  const [copiedValue, setCopiedValue] = useState<string>("");

  const selected = controls?.savedViews.find((view) => view.id === controls.selectedId);
  const columns = columnSettings(selected?.config);
  const visible = (key: string) => columns[key]?.visible !== false;
  const widthOf = (key: string, fallback: number) =>
    liveWidths[key] ?? columns[key]?.width ?? fallback;

  const { data: members = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId || ""),
    enabled: Boolean(workspaceId),
  });

  const fields = useQuery({
    queryKey: ["tableFields", listId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: fieldError } = await supabase
        .from("custom_field_definitions")
        .select("id, name, field_type, config")
        .or(`list_id.eq.${listId},list_id.is.null`);
      if (fieldError) throw new Error(fieldError.message);
      return ((data ?? []) as FieldRow[]).filter((field) => EDITABLE.includes(field.field_type));
    },
    enabled: Boolean(listId) && apps.data?.customFields !== false,
  });

  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const values = useQuery({
    queryKey: ["tableFieldValues", taskIds.join(",")],
    queryFn: async () => {
      if (taskIds.length === 0) return [];
      const supabase = createClient();
      const { data, error: valueError } = await supabase
        .from("custom_field_values")
        .select("field_id, task_id, value")
        .in("task_id", taskIds);
      if (valueError) throw new Error(valueError.message);
      return (data ?? []) as ValueRow[];
    },
    enabled: taskIds.length > 0,
  });

  const subtasks = useQuery({
    queryKey: ["tableSubtasks", taskIds.join(",")],
    queryFn: async () => {
      if (taskIds.length === 0) return [];
      const supabase = createClient();
      const { data, error: subtaskError } = await supabase
        .from("subtasks")
        .select("id, name, task_id, status")
        .in("task_id", taskIds)
        .is("deleted_at", null);
      if (subtaskError) throw new Error(subtaskError.message);
      return data ?? [];
    },
    enabled: taskIds.length > 0,
  });

  const pageCount = Math.max(1, Math.ceil(tasks.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const paged = tasks.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const groups = groupTasks(paged, controls?.groupBy ?? "status");
  const mode = String(selected?.config.subtaskMode ?? "collapsed");
  const start = tasks.length === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const end = Math.min(tasks.length, (safePage + 1) * PAGE_SIZE);
  const shownFields = (fields.data ?? []).filter((field) => visible(`field:${field.id}`));

  const visibleColCount =
    1 +
    (visible("status") ? 1 : 0) +
    (visible("assignee") ? 1 : 0) +
    (visible("due") ? 1 : 0) +
    (visible("priority") ? 1 : 0) +
    shownFields.length;

  const save = async (
    task: Task,
    patch: { taskName?: string; status?: TaskStatus; priority?: TaskPriority; dueDate?: Date | null }
  ) => {
    if (!task.id) return;
    setError("");
    try {
      await persistTaskPlacement(task.id, patch);
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the row.");
    }
  };

  const saveAssignee = async (task: Task, nextUserId: string) => {
    if (!task.id || !workspaceId) return;
    setError("");
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase.from("task_assignees").delete().eq("task_id", task.id);
      if (delErr) throw new Error(delErr.message);
      if (nextUserId) {
        const { error: insErr } = await supabase
          .from("task_assignees")
          .insert({ task_id: task.id, user_id: nextUserId });
        if (insErr) throw new Error(insErr.message);
      }
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update assignee.");
    }
  };

  const saveField = async (fieldId: string, taskId: string, value: unknown) => {
    setError("");
    try {
      await upsertFieldValue(fieldId, taskId, value);
      await queryClient.invalidateQueries({ queryKey: ["tableFieldValues"] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the custom field.");
    }
  };

  const startResize = (
    event: ReactPointerEvent<HTMLSpanElement>,
    key: string,
    initialWidth: number
  ) => {
    event.preventDefault();
    const startX = event.clientX;
    let finalWidth = initialWidth;
    const onMove = (moveEvt: PointerEvent) => {
      finalWidth = Math.max(84, Math.min(480, Math.round(initialWidth + (moveEvt.clientX - startX))));
      setLiveWidths((prev) => ({ ...prev, [key]: finalWidth }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      if (selected?.id) {
        const currentCols = columnSettings(selected.config);
        void patchSavedView(selected.id, {
          config: {
            ...selected.config,
            columns: {
              ...currentCols,
              [key]: { ...currentCols[key], width: finalWidth },
            },
          },
        }).then(() => queryClient.invalidateQueries({ queryKey: ["savedViews", listId] }));
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  // Numeric custom field calculations for footer
  const fieldTotals = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const f of shownFields) {
      if (f.field_type !== "number") continue;
      const nums = (values.data ?? [])
        .filter((v) => v.field_id === f.id && Number.isFinite(Number(v.value)))
        .map((v) => Number(v.value));
      map.set(f.id, {
        sum: nums.reduce((a, b) => a + b, 0),
        count: nums.length,
      });
    }
    return map;
  }, [shownFields, values.data]);

  return (
    <div data-testid="table-view" className="min-w-0 overflow-x-auto p-3 text-cu-text">
      <table className="w-full min-w-[720px] border-collapse text-xs">
        <thead className="sticky top-0 z-20 bg-cu-surface text-left text-[11px] font-semibold uppercase tracking-wide text-cu-text-secondary">
          <tr>
            <th
              className="sticky left-0 z-30 border-b border-r border-cu-border bg-cu-surface px-2.5 py-2"
              style={{ width: widthOf("name", 240), minWidth: widthOf("name", 240) }}
            >
              <div className="flex items-center justify-between">
                <span>Task</span>
                <span
                  className="cursor-col-resize select-none px-1 text-cu-text-muted hover:text-cu-accent"
                  onPointerDown={(e) => startResize(e, "name", widthOf("name", 240))}
                >
                  ↔
                </span>
              </div>
            </th>
            {visible("status") ? (
              <th
                className="border-b border-cu-border px-2 py-2"
                style={{ width: widthOf("status", 130) }}
              >
                <div className="flex items-center justify-between">
                  <span>Status</span>
                  <span
                    data-testid="column-resize-status"
                    className="cursor-col-resize select-none px-1 text-cu-text-muted hover:text-cu-accent"
                    onPointerDown={(e) => startResize(e, "status", widthOf("status", 130))}
                  >
                    ↔
                  </span>
                </div>
              </th>
            ) : null}
            {visible("assignee") ? (
              <th
                className="border-b border-cu-border px-2 py-2"
                style={{ width: widthOf("assignee", 140) }}
              >
                Assignee
              </th>
            ) : null}
            {visible("due") ? (
              <th
                className="border-b border-cu-border px-2 py-2"
                style={{ width: widthOf("due", 145) }}
              >
                <div className="flex items-center justify-between">
                  <span>Due</span>
                  <span
                    data-testid="column-resize-due"
                    className="cursor-col-resize select-none px-1 text-cu-text-muted hover:text-cu-accent"
                    onPointerDown={(e) => startResize(e, "due", widthOf("due", 145))}
                  >
                    ↔
                  </span>
                </div>
              </th>
            ) : null}
            {visible("priority") ? (
              <th
                className="border-b border-cu-border px-2 py-2"
                style={{ width: widthOf("priority", 115) }}
              >
                <div className="flex items-center justify-between">
                  <span>Priority</span>
                  <span
                    data-testid="column-resize-priority"
                    className="cursor-col-resize select-none px-1 text-cu-text-muted hover:text-cu-accent"
                    onPointerDown={(e) => startResize(e, "priority", widthOf("priority", 115))}
                  >
                    ↔
                  </span>
                </div>
              </th>
            ) : null}
            {shownFields.map((field) => (
              <th
                key={field.id}
                className="border-b border-cu-border px-2 py-2"
                style={{ width: widthOf(`field:${field.id}`, 145) }}
              >
                <div className="flex items-center justify-between">
                  <span className="truncate">{field.name}</span>
                  <span
                    data-testid={`column-resize-${field.id}`}
                    className="cursor-col-resize select-none px-1 text-cu-text-muted hover:text-cu-accent"
                    onPointerDown={(e) =>
                      startResize(e, `field:${field.id}`, widthOf(`field:${field.id}`, 145))
                    }
                  >
                    ↔
                  </span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <Fragment key={group.id}>
              <tr>
                <td
                  colSpan={visibleColCount}
                  className="border-b border-cu-border bg-cu-surface/60 px-2.5 py-1.5 text-[11px] font-semibold text-cu-text-secondary"
                >
                  {group.label} ({group.tasks.length})
                </td>
              </tr>
              {group.tasks.map((task) => {
                const children = (subtasks.data ?? []).filter(
                  (row) => String(row.task_id) === task.id
                );
                const separate = mode === "separate";
                const primaryAssigneeId = task.assignees?.[0]?.id ?? "";

                return (
                  <Fragment key={task.id}>
                    <tr
                      data-testid="table-row"
                      data-task-name={task.taskName}
                      className="hover:bg-cu-hover/40 transition-colors"
                    >
                      <td
                        className="sticky left-0 z-10 border-b border-r border-cu-border bg-cu-page px-2 py-1"
                        style={{ width: widthOf("name", 240) }}
                      >
                        <div className="flex items-center gap-1">
                          <input
                            aria-label={`Table name ${task.taskName}`}
                            defaultValue={task.taskName}
                            className="h-7 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-xs font-medium text-cu-text hover:border-cu-border focus:border-cu-accent focus:outline-none"
                            onKeyDown={(e) => {
                              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
                                setCopiedValue(e.currentTarget.value);
                              } else if (
                                (e.ctrlKey || e.metaKey) &&
                                e.key.toLowerCase() === "v" &&
                                copiedValue
                              ) {
                                e.currentTarget.value = copiedValue;
                              }
                            }}
                            onBlur={(event) => {
                              const next = event.target.value.trim();
                              if (next && next !== task.taskName) {
                                void save(task, { taskName: next });
                              }
                            }}
                          />
                          {task.id && (
                            <Link
                              href={`/t/${task.id}`}
                              className="shrink-0 text-[10px] text-cu-accent-text hover:underline"
                            >
                              Open
                            </Link>
                          )}
                        </div>
                        {mode === "collapsed" && children.length > 0 ? (
                          <p className="px-1 text-[10px] text-cu-text-muted">
                            {children.length} subtasks
                          </p>
                        ) : null}
                      </td>

                      {visible("status") ? (
                        <td className="border-b border-cu-border px-2 py-1">
                          <select
                            aria-label={`Table status ${task.taskName}`}
                            value={task.status}
                            onChange={(e) =>
                              void save(task, { status: e.target.value as TaskStatus })
                            }
                            className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
                          >
                            <option value={TaskStatus.todo}>To do</option>
                            <option value={TaskStatus.inProgress}>In Progress</option>
                            <option value={TaskStatus.completed}>Completed</option>
                          </select>
                        </td>
                      ) : null}

                      {visible("assignee") ? (
                        <td className="border-b border-cu-border px-2 py-1">
                          <select
                            aria-label={`Table assignee ${task.taskName}`}
                            value={primaryAssigneeId}
                            onChange={(e) => void saveAssignee(task, e.target.value)}
                            className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
                          >
                            <option value="">Unassigned</option>
                            {members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.signUpFullName || m.signUpEmail}
                              </option>
                            ))}
                          </select>
                        </td>
                      ) : null}

                      {visible("due") ? (
                        <td className="border-b border-cu-border px-2 py-1">
                          <input
                            aria-label={`Table due ${task.taskName}`}
                            type="date"
                            defaultValue={dueDayKey(taskDue(task)) ?? ""}
                            className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
                            onChange={(event) => {
                              void save(task, {
                                dueDate: event.target.value
                                  ? dateFromDayKey(event.target.value)
                                  : null,
                              });
                            }}
                          />
                        </td>
                      ) : null}

                      {visible("priority") ? (
                        <td className="border-b border-cu-border px-2 py-1">
                          <select
                            aria-label={`Table priority ${task.taskName}`}
                            value={task.priority || ""}
                            onChange={(e) =>
                              void save(task, { priority: e.target.value as TaskPriority })
                            }
                            className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
                          >
                            <option value="">None</option>
                            <option value={TaskPriority.urgent}>Urgent</option>
                            <option value={TaskPriority.high}>High</option>
                            <option value={TaskPriority.normal}>Normal</option>
                            <option value={TaskPriority.low}>Low</option>
                          </select>
                        </td>
                      ) : null}

                      {shownFields.map((field) => {
                        const current = (values.data ?? []).find(
                          (row) => row.field_id === field.id && row.task_id === task.id
                        );
                        return (
                          <td key={field.id} className="border-b border-cu-border px-2 py-1">
                            <FieldCell
                              field={field}
                              taskId={task.id || ""}
                              value={current?.value}
                              onSave={saveField}
                            />
                          </td>
                        );
                      })}
                    </tr>

                    {(mode === "expanded" || separate) &&
                      children.map((child) => (
                        <tr
                          key={String(child.id)}
                          data-testid="subtask-row"
                          data-task-name={separate ? String(child.name) : undefined}
                          className="bg-cu-surface/30"
                        >
                          <td
                            className={`sticky left-0 z-10 border-b border-r border-cu-border bg-cu-page py-1 text-xs text-cu-text-secondary ${
                              separate ? "px-2" : "px-6"
                            }`}
                          >
                            ↳ {String(child.name)}
                          </td>
                          {visible("status") ? (
                            <td className="border-b border-cu-border px-2 py-1 text-xs text-cu-text-muted">
                              {String(child.status)}
                            </td>
                          ) : null}
                          {visible("assignee") ? (
                            <td className="border-b border-cu-border px-2 py-1 text-xs text-cu-text-muted">
                              —
                            </td>
                          ) : null}
                          {visible("due") ? (
                            <td className="border-b border-cu-border px-2 py-1 text-xs text-cu-text-muted">
                              —
                            </td>
                          ) : null}
                          {visible("priority") ? (
                            <td className="border-b border-cu-border px-2 py-1 text-xs text-cu-text-muted">
                              —
                            </td>
                          ) : null}
                          {shownFields.map((f) => (
                            <td
                              key={`sub-${child.id}-${f.id}`}
                              className="border-b border-cu-border px-2 py-1 text-xs text-cu-text-muted"
                            >
                              —
                            </td>
                          ))}
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </Fragment>
          ))}
        </tbody>
        <tfoot data-testid="table-footer" className="bg-cu-surface text-[11px] font-medium text-cu-text-secondary">
          <tr>
            <td className="sticky left-0 z-10 border-t border-r border-cu-border bg-cu-surface px-2.5 py-2">
              Total Tasks: {tasks.length}
            </td>
            {visible("status") ? (
              <td className="border-t border-cu-border px-2 py-2">
                Done: {tasks.filter((t) => t.status === TaskStatus.completed).length}
              </td>
            ) : null}
            {visible("assignee") ? <td className="border-t border-cu-border px-2 py-2">—</td> : null}
            {visible("due") ? (
              <td className="border-t border-cu-border px-2 py-2">
                Scheduled: {tasks.filter((t) => Boolean(t.dueDate)).length}
              </td>
            ) : null}
            {visible("priority") ? <td className="border-t border-cu-border px-2 py-2">—</td> : null}
            {shownFields.map((f) => {
              const stat = fieldTotals.get(f.id);
              return (
                <td key={`foot-${f.id}`} className="border-t border-cu-border px-2 py-2">
                  {stat
                    ? `Sum ${stat.sum} · Avg ${stat.count ? (stat.sum / stat.count).toFixed(1) : "—"}`
                    : "—"}
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>

      <div className="mt-2.5 flex items-center gap-2 text-xs text-cu-text-secondary">
        <button
          type="button"
          data-testid="table-previous"
          onClick={() => setPage((value) => Math.max(0, value - 1))}
          className="h-7 rounded border border-cu-border bg-cu-surface px-2.5 hover:bg-cu-hover"
        >
          Previous
        </button>
        <span data-testid="table-range">
          {start}–{end} of {tasks.length}
        </span>
        <button
          type="button"
          data-testid="table-next"
          onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
          className="h-7 rounded border border-cu-border bg-cu-surface px-2.5 hover:bg-cu-hover"
        >
          Next
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FieldCell({
  field,
  taskId,
  value,
  onSave,
}: {
  field: FieldRow;
  taskId: string;
  value: unknown;
  onSave: (fieldId: string, taskId: string, value: unknown) => Promise<void>;
}) {
  const text = value == null ? "" : String(value);
  if (field.field_type === "checkbox") {
    return (
      <input
        data-testid="custom-field-cell"
        aria-label={field.name}
        type="checkbox"
        defaultChecked={value === true || value === "true"}
        className="accent-cu-accent"
        onChange={(event) => void onSave(field.id, taskId, event.target.checked)}
      />
    );
  }
  if (field.field_type === "dropdown") {
    const options = Array.isArray(field.config?.options) ? field.config.options : [];
    return (
      <select
        data-testid="custom-field-cell"
        aria-label={field.name}
        defaultValue={text}
        className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1 text-xs text-cu-text"
        onChange={(event) => void onSave(field.id, taskId, event.target.value)}
      >
        <option value="">—</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      data-testid="custom-field-cell"
      aria-label={field.name}
      type={
        field.field_type === "number"
          ? "number"
          : field.field_type === "date"
            ? "date"
            : "text"
      }
      defaultValue={field.field_type === "date" ? text.slice(0, 10) : text}
      className="h-7 w-full rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
      onBlur={(event) => {
        const next =
          field.field_type === "number" ? Number(event.target.value) : event.target.value;
        void onSave(field.id, taskId, next);
      }}
    />
  );
}
