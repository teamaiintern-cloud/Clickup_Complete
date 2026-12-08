import React from "react";
import { TaskStatus } from "../../[id]/home/types";
import { StatusIcon } from "./StatusIcon";

type StatusBadgeProps = {
  taskStatus: TaskStatus;
  customLabel?: string | null;
};

export const StatusBadge = ({ taskStatus, customLabel }: StatusBadgeProps) => {
  const status = Object.entries(TaskStatus).find(
    ([, value]) => value === taskStatus
  )?.[0] as keyof typeof TaskStatus;
  const statusColors: Record<keyof typeof TaskStatus, string> = {
    todo: "bg-[#f1f2f4] text-[#4b4e55] dark:bg-[#2a2a2d] dark:text-[#c4c5c8]",
    inProgress: "bg-[#1090e0] text-white",
    completed: "bg-[#16a34a] text-white",
  };
  return (
    <div
      className={`${statusColors[status]} inline-flex flex-row gap-1.5 w-fit uppercase text-[11px] tracking-wide text-nowrap font-bold px-2 py-0.5 h-6 rounded-md items-center`}
    >
      <StatusIcon
        taskStatus={taskStatus}
        color={status !== "todo" ? "white" : undefined}
      />
      {customLabel || taskStatus}
    </div>
  );
};
