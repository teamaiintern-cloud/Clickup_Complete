"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, Clock, Layers } from "lucide-react";
import { useTasksQuery } from "@/hooks/useTaskQuery";
import { useData } from "@/context/DataProvider/DataProvider";
import { TaskTable } from "@/app/(dashboard)/_components/Task/TaskTable";
import { Space, Task } from "@/app/server-actions/types";
import { useWorkspaceFormContext } from "@/context/FormProviders/WorkspaceFormProvider";
import { StatusBadge } from "@/app/(dashboard)/_components/Task/StatusBadge";
import ButtonIcon from "@/app/(dashboard)/ui/ButtonIcon";
import { Icons } from "@/icons/icons";
import { Button } from "@/components/Button";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { TaskStatus } from "@/app/(dashboard)/[id]/home/types";
import { BulkActionToolbar } from "@/app/(dashboard)/_components/Task/BulkActionToolbar";
import { TagManagerModal } from "@/app/(dashboard)/_components/Task/TagManagerModal";
import { StatusManagerModal } from "@/app/(dashboard)/_components/Task/StatusManagerModal";
import { applyViewQuery, groupTasks } from "@/lib/views/viewState";
import { useViewControls } from "@/app/(dashboard)/_components/Views/ViewControls";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import { useCustomValues } from "@/app/(dashboard)/_components/Views/useCustomValues";
import { getClickApps } from "@/lib/supabase/suite";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { formatMinutesLabel } from "@/lib/dateHelpers";

export type NewTaskVisibility = {
  status: TaskStatus;
  newTaskVisibility: "top" | "bottom" | "none";
};

type SubtaskMini = {
  id: string;
  name: string;
  task_id: string;
  status: string;
  parent_subtask_id: string | null;
};

const List = () => {
  const { formData } = useWorkspaceFormContext();
  const { spaceId, listId } = useData();
  const queryClient = useQueryClient();
  const apps = useQuery({
    queryKey: ["clickapps", spaceId],
    queryFn: () => getClickApps(spaceId),
    enabled: Boolean(spaceId),
  });
  const { workspaceId } = useGetCurrentWorkspace();

  const { data: tasks = [] } = useTasksQuery(
    workspaceId as string,
    spaceId,
    listId
  );

  const { data: profiles = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId || ""),
    enabled: Boolean(workspaceId),
  });

  const [openedNewTask, setOpenedNewTask] = useState<NewTaskVisibility>({
    status: TaskStatus.todo,
    newTaskVisibility: "none",
  });

  const [visibleGroups, setVisibleGroups] = useState<string[]>([]);
  const [visibleGroupsLoaded, setVisibleGroupsLoaded] = useState(false);
  const [expandedSubtaskParents, setExpandedSubtaskParents] = useState<Record<string, boolean>>({});
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [statusManagerOpen, setStatusManagerOpen] = useState(false);

  useEffect(() => {
    const saveVisibleGroup = localStorage.getItem("visibleGroups");
    setVisibleGroups(
      saveVisibleGroup
        ? (JSON.parse(saveVisibleGroup) as string[])
        : [TaskStatus.inProgress, TaskStatus.todo]
    );
    setVisibleGroupsLoaded(true);
  }, []);

  useEffect(() => {
    if (visibleGroupsLoaded) {
      localStorage.setItem("visibleGroups", JSON.stringify(visibleGroups));
    }
  }, [visibleGroups, visibleGroupsLoaded]);

  useEffect(() => {
    setSelectedTaskIds([]);
  }, [listId]);

  const handleVisibleGroups = (groupKey: string) => {
    setVisibleGroups((prev) =>
      prev.includes(groupKey) ? prev.filter((s) => s !== groupKey) : [...prev, groupKey]
    );
  };

  const toggleSelectTask = (taskId: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  };

  const toggleSelectGroup = (groupTasksList: Task[]) => {
    const ids = groupTasksList.map((t) => t.id).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    const allSelected = ids.every((id) => selectedTaskIds.includes(id));
    if (allSelected) {
      setSelectedTaskIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedTaskIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const applyFilters = (items: Task[], filtersState: Space["filtersState"]) => {
    return items.filter((task) => {
      if (
        filtersState?.searchQuery &&
        !task.taskName
          .toLowerCase()
          .includes(filtersState.searchQuery.toLowerCase()) &&
        !(task.customId || "")
          .toLowerCase()
          .includes(filtersState.searchQuery.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  };

  const controls = useViewControls();
  const { userId } = useCurrentAuthUser();
  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const customValues = useCustomValues(taskIds);
  const subtasks = useQuery({
    queryKey: ["listSubtasks", taskIds.join(",")],
    queryFn: async () => {
      if (taskIds.length === 0) return [] as SubtaskMini[];
      const supabase = createClient();
      const { data, error } = await supabase
        .from("subtasks")
        .select("id, name, task_id, status, parent_subtask_id")
        .in("task_id", taskIds)
        .is("deleted_at", null)
        .order("position", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as SubtaskMini[];
    },
    enabled: taskIds.length > 0,
  });

  const subtasksByTask = useMemo(() => {
    const map = new Map<string, SubtaskMini[]>();
    for (const sub of subtasks.data ?? []) {
      const tid = String(sub.task_id);
      map.set(tid, [...(map.get(tid) ?? []), sub]);
    }
    return map;
  }, [subtasks.data]);

  const assigneeNames = useMemo(
    () =>
      Object.fromEntries(
        profiles.map((p) => [p.id, p.signUpFullName || p.signUpEmail])
      ),
    [profiles]
  );

  const subtaskMode = String(
    controls?.savedViews.find((view) => view.id === controls.selectedId)?.config.subtaskMode ??
      "collapsed"
  );

  const viewTasks = applyFilters(tasks, formData.filtersState).map((task) => ({
    ...task,
    assigneeIds: (task.assignees ?? []).map((assignee) => assignee.id).filter(Boolean),
    tagNames: (task.tags ?? []).map((tag) => tag.name),
    customValues: customValues.data?.[task.id || ""] ?? {},
  }));

  const filteredTasks = applyViewQuery(
    viewTasks,
    controls ?? {
      filter: { status: "", priority: "", search: "" },
      sortField: "position",
      sortDirection: "asc",
      groupBy: "status",
    },
    { userId: userId ?? undefined }
  );

  const activeGroupBy = controls?.groupBy ?? "status";

  const toggleSubtaskStatus = async (sub: SubtaskMini) => {
    const supabase = createClient();
    const next = sub.status === "completed" ? "todo" : "completed";
    await supabase.from("subtasks").update({ status: next }).eq("id", sub.id);
    await queryClient.invalidateQueries({ queryKey: ["listSubtasks"] });
  };

  const renderGroupRollupFooter = (groupTasksList: Task[]) => {
    const totalMinutes = groupTasksList.reduce(
      (sum, t) => sum + (t.timeEstimateMinutes ?? 0),
      0
    );
    const completed = groupTasksList.filter((t) => t.status === TaskStatus.completed).length;
    return (
      <div
        data-testid="list-group-rollup"
        className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-b-md border-x border-b border-cu-border bg-cu-surface/50 px-3 py-1.5 text-[11px] text-cu-text-muted"
      >
        <span>
          Count: <strong className="text-cu-text">{groupTasksList.length}</strong> · Done:{" "}
          <strong className="text-cu-text">{completed}</strong>
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          Est. Rollup: <strong className="text-cu-text">{totalMinutes > 0 ? formatMinutesLabel(totalMinutes) : "0m"}</strong>
        </span>
      </div>
    );
  };

  const renderExpandableSubtasksPanel = (groupTasksList: Task[]) => {
    const parentsWithSubs = groupTasksList.filter(
      (t) => t.id && (subtasksByTask.get(t.id)?.length ?? 0) > 0
    );
    if (parentsWithSubs.length === 0) return null;
    return (
      <div className="mt-1.5 space-y-1 pl-5">
        {parentsWithSubs.map((parent) => {
          const children = subtasksByTask.get(parent.id!) ?? [];
          const isOpen =
            subtaskMode === "expanded" ||
            subtaskMode === "separate" ||
            Boolean(expandedSubtaskParents[parent.id!]);
          return (
            <div key={`sub-${parent.id}`} className="rounded-md border border-cu-border/70 bg-cu-surface/40">
              <button
                type="button"
                data-testid={`expand-subtasks-${parent.id}`}
                onClick={() =>
                  setExpandedSubtaskParents((prev) => ({
                    ...prev,
                    [parent.id!]: !isOpen,
                  }))
                }
                className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
              >
                {isOpen ? (
                  <ChevronDown className="h-3 w-3 shrink-0" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0" />
                )}
                <Layers className="h-3 w-3 text-cu-accent" />
                <span className="truncate">{parent.taskName}</span>
                <span className="ml-auto rounded-full bg-cu-page px-1.5 py-0.5 text-[10px] text-cu-text-muted">
                  {children.length} subtasks
                </span>
              </button>
              {isOpen && (
                <div className="divide-y divide-cu-border-subtle border-t border-cu-border/60">
                  {children.map((sub) => (
                    <div
                      key={sub.id}
                      data-testid="list-subtask-item"
                      className={`flex items-center justify-between gap-2 py-1 pr-3 text-xs ${
                        sub.parent_subtask_id ? "pl-8" : "pl-4"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void toggleSubtaskStatus(sub)}
                        className="flex min-w-0 items-center gap-2 text-left text-cu-text hover:text-cu-accent-text"
                      >
                        {sub.status === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
                        )}
                        <span
                          className={`truncate ${
                            sub.status === "completed" ? "line-through text-cu-text-muted" : ""
                          }`}
                        >
                          {sub.name}
                        </span>
                      </button>
                      <Link
                        href={`/t/${parent.id}`}
                        className="shrink-0 text-[10px] text-cu-accent-text hover:underline"
                      >
                        Open
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const tasksGroupedByStatus = {
    [TaskStatus.todo]: filteredTasks.filter(
      (task) => task.status === TaskStatus.todo
    ),
    [TaskStatus.inProgress]: filteredTasks.filter(
      (task) => task.status === TaskStatus.inProgress
    ),
    [TaskStatus.completed]: filteredTasks.filter(
      (task) => task.status === TaskStatus.completed
    ),
  };

  const tableOrder = formData.filtersState?.statuses?.includes(
    TaskStatus.completed
  )
    ? [TaskStatus.completed, TaskStatus.inProgress, TaskStatus.todo]
    : [TaskStatus.inProgress, TaskStatus.todo, ...(tasksGroupedByStatus[TaskStatus.completed].length > 0 ? [TaskStatus.completed] : [])];

  const dynamicGroups =
    activeGroupBy !== "status"
      ? groupTasks(filteredTasks, activeGroupBy, { assigneeNames })
      : [];

  return (
    <div data-testid="list-view" className="flex flex-col gap-4 p-5 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-cu-text-muted">
          <span>{filteredTasks.length} tasks</span>
          {activeGroupBy !== "status" && (
            <span className="rounded bg-cu-surface border border-cu-border px-2 py-0.5 text-[11px] font-medium text-cu-text-secondary capitalize">
              Grouped by {activeGroupBy}
            </span>
          )}
          {selectedTaskIds.length > 0 && (
            <span className="rounded bg-cu-accent-soft px-2 py-0.5 font-medium text-cu-accent-text">
              {selectedTaskIds.length} selected
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {apps.data?.tags !== false ? (
            <button
              type="button"
              onClick={() => setTagManagerOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
            >
              <Icons.TagIcon className="text-[12px]" />
              Tags
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setStatusManagerOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <Icons.EmptyCircle className="text-[12px]" />
            Statuses
          </button>
        </div>
      </div>

      {activeGroupBy === "status"
        ? tableOrder.map((status) => {
            const tasksInGroup = tasksGroupedByStatus[status];
            if (tasksInGroup.length === 0 && status !== TaskStatus.todo)
              return null;

            const isGroupVisible = visibleGroups.includes(status);

            return (
              <div key={status}>
                <div className="flex flex-row items-center gap-3 text-cu-text-secondary">
                  <ButtonIcon
                    icon={
                      isGroupVisible ? (
                        <Icons.IoMdArrowDropdown />
                      ) : (
                        <Icons.IoMdArrowDropright />
                      )
                    }
                    onClick={() => handleVisibleGroups(status)}
                    className="flex items-center justify-center w-5 h-5 hover:bg-cu-hover rounded"
                  />
                  <StatusBadge taskStatus={status} />
                  <p className="text-xs font-semibold">{tasksInGroup.length}</p>
                  {openedNewTask.newTaskVisibility !== "top" && (
                    <Button
                      color="gray"
                      className="px-0.5 gap-[8px] rounded-md text-xs font-semibold hover:bg-cu-hover border-transparent"
                      onClick={() =>
                        setOpenedNewTask({
                          status: status,
                          newTaskVisibility: "top",
                        })
                      }
                    >
                      <div className="flex flex-row items-center gap-1 text-cu-text-secondary">
                        <Icons.PlusIco size={14} />
                        Add Task
                      </div>
                    </Button>
                  )}
                </div>
                {isGroupVisible && (
                  <>
                    <TaskTable
                      tasks={tasksInGroup}
                      status={status}
                      openedNewTask={openedNewTask}
                      setOpenedNewTask={setOpenedNewTask}
                      selectedTaskIds={selectedTaskIds}
                      onToggleSelectTask={toggleSelectTask}
                      onToggleSelectAll={() => toggleSelectGroup(tasksInGroup)}
                    />
                    {renderExpandableSubtasksPanel(tasksInGroup)}
                    {renderGroupRollupFooter(tasksInGroup)}
                  </>
                )}
              </div>
            );
          })
        : dynamicGroups.map((group) => {
            const isCollapsed = visibleGroups.includes(`collapsed:${group.id}`);
            return (
              <div key={group.id} data-testid={`list-group-${group.id}`}>
                <div className="mb-1 flex flex-row items-center gap-2 text-cu-text-secondary">
                  <ButtonIcon
                    icon={
                      !isCollapsed ? (
                        <Icons.IoMdArrowDropdown />
                      ) : (
                        <Icons.IoMdArrowDropright />
                      )
                    }
                    onClick={() => handleVisibleGroups(`collapsed:${group.id}`)}
                    className="flex items-center justify-center w-5 h-5 hover:bg-cu-hover rounded"
                  />
                  <span className="rounded-md bg-cu-surface border border-cu-border px-2 py-0.5 text-xs font-semibold text-cu-text">
                    {group.label}
                  </span>
                  <span className="text-xs font-semibold text-cu-text-muted">
                    {group.tasks.length}
                  </span>
                </div>
                {!isCollapsed && (
                  <>
                    <TaskTable
                      tasks={group.tasks}
                      status={TaskStatus.todo}
                      openedNewTask={openedNewTask}
                      setOpenedNewTask={setOpenedNewTask}
                      selectedTaskIds={selectedTaskIds}
                      onToggleSelectTask={toggleSelectTask}
                      onToggleSelectAll={() => toggleSelectGroup(group.tasks)}
                    />
                    {renderExpandableSubtasksPanel(group.tasks)}
                    {renderGroupRollupFooter(group.tasks)}
                  </>
                )}
              </div>
            );
          })}

      {workspaceId && (
        <BulkActionToolbar
          workspaceId={workspaceId}
          selectedTaskIds={selectedTaskIds}
          onClearSelection={() => setSelectedTaskIds([])}
        />
      )}

      {tagManagerOpen && workspaceId && (
        <TagManagerModal
          open={tagManagerOpen}
          workspaceId={workspaceId}
          onClose={() => setTagManagerOpen(false)}
        />
      )}

      {statusManagerOpen && workspaceId && (
        <StatusManagerModal
          open={statusManagerOpen}
          workspaceId={workspaceId}
          listId={listId || undefined}
          onClose={() => setStatusManagerOpen(false)}
        />
      )}
    </div>
  );
};

export default List;
