"use client";
import React, { ReactNode } from "react";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { TaskTableRow } from "./TaskTableRow";
import { Task } from "@/app/server-actions/types";
import { NewTask } from "./NewTask";
import { TaskStatus } from "../../[id]/home/types";
import { Button } from "@/components/Button";
import { Icons } from "@/icons/icons";
import { NewTaskVisibility } from "../../[id]/l/[projectId]/components/TasksList";
import { useData } from "@/context/DataProvider/DataProvider";
import { useQuery } from "@tanstack/react-query";
import { getClickApps } from "@/lib/supabase/suite";

type TableProps = {
  tasks: Task[];
  openedNewTask: NewTaskVisibility;
  setOpenedNewTask: (arg: NewTaskVisibility) => void;
  status?: TaskStatus;
  selectedTaskIds?: string[];
  onToggleSelectTask?: (taskId: string) => void;
  onToggleSelectAll?: () => void;
};

export const TaskTable = ({
  tasks,
  openedNewTask,
  setOpenedNewTask,
  status,
  selectedTaskIds = [],
  onToggleSelectTask,
  onToggleSelectAll,
}: TableProps) => {
  const { spaceId } = useData();
  const apps = useQuery({
    queryKey: ["clickapps", spaceId],
    queryFn: () => getClickApps(spaceId),
    enabled: Boolean(spaceId),
  });
  const showPriority = apps.data?.priority !== false;
  const showTime = apps.data?.timeTracking !== false;
  const allSelected =
    tasks.length > 0 &&
    tasks.every((t) => t.id && selectedTaskIds.includes(t.id));

  const columns: ColumnDef<Task, ReactNode>[] = [
    {
      accessorKey: "status-icon",
      header: () => (
        <div className="flex items-center justify-center gap-1.5">
          {onToggleSelectAll && (
            <input
              type="checkbox"
              aria-label="Select all tasks in group"
              checked={allSelected}
              onChange={onToggleSelectAll}
              className="h-3.5 w-3.5 rounded border-cu-border accent-cu-accent cursor-pointer"
            />
          )}
        </div>
      ),
    },
    {
      accessorKey: "title",
      header: () => <div className="text-left">Name</div>,
    },
    {
      accessorKey: "assignees",
      header: () => <div className="text-left w-36">Assignee</div>,
    },
    {
      accessorKey: "dueDate",
      header: () => <div className="text-left w-24">Due date</div>,
    },
    {
      accessorKey: "timeEstimate",
      header: () => <div className="text-left w-20">Estimate</div>,
    },
    {
      accessorKey: "priority",
      header: () => <div className="text-left w-24">Priority</div>,
    },
    {
      accessorKey: "status",
      header: () => <div className="text-left w-28">Status</div>,
    },
  ].filter((column) => {
    const key = "accessorKey" in column ? column.accessorKey : "";
    if (key === "priority" && !showPriority) return false;
    if (key === "timeEstimate" && !showTime) return false;
    return true;
  });

  const table = useReactTable({
    data: tasks,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <table className="w-full min-w-[680px]">
      <thead className="w-full h-8">
        {table.getHeaderGroups().map((headerGroup) => (
          <tr key={headerGroup.id} className="w-full text-xs h-8">
            {headerGroup.headers.map((header) => (
              <th
                key={header.id}
                className="font-medium text-cu-text-muted border-b border-cu-border p-1.5"
              >
                {flexRender(
                  header.column.columnDef.header,
                  header.getContext()
                )}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {openedNewTask.status === status &&
          openedNewTask.newTaskVisibility === "top" && (
            <NewTask
              status={status}
              openedNewTask={openedNewTask}
              setOpenedNewTask={setOpenedNewTask}
            />
          )}
        {table.getRowModel().rows.map((singleRow) => {
          const tid = singleRow.original.id || "";
          return (
            <TaskTableRow
              key={singleRow.id}
              row={singleRow}
              showPriority={showPriority}
              showTime={showTime}
              isSelected={Boolean(tid && selectedTaskIds.includes(tid))}
              onToggleSelect={
                onToggleSelectTask && tid
                  ? () => onToggleSelectTask(tid)
                  : undefined
              }
            />
          );
        })}
        {openedNewTask.status === status &&
        openedNewTask.newTaskVisibility === "bottom" ? (
          <NewTask
            status={status}
            openedNewTask={openedNewTask}
            setOpenedNewTask={setOpenedNewTask}
          />
        ) : (
          status && (
            <tr>
              <td
                key="status-icon"
                className="text-center text-cu-text-muted py-1.5"
              >
                <Icons.PlusIco size={14} className="inline" />
              </td>
              <td colSpan={Math.max(1, columns.length - 1)} className="items-center min-w-56">
                <Button
                  color="gray"
                  className="gap-[8px] rounded-md text-xs font-semibold hover:bg-cu-hover border-transparent"
                  onClick={() =>
                    setOpenedNewTask({
                      status: status,
                      newTaskVisibility: "bottom",
                    })
                  }
                >
                  <p className="text-cu-text-muted">Add Task</p>
                </Button>
              </td>
            </tr>
          )
        )}
      </tbody>
    </table>
  );
};
