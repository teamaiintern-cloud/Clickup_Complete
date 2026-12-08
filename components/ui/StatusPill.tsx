"use client";

import React from "react";

const STATUS_STYLES: Record<string, { bg: string; dot: string; label: string }> = {
  todo: { bg: "bg-cu-hover text-cu-text-secondary", dot: "bg-[#8d8d8d]", label: "TO DO" },
  "to do": { bg: "bg-cu-hover text-cu-text-secondary", dot: "bg-[#8d8d8d]", label: "TO DO" },
  in_progress: {
    bg: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-[#0091ff]",
    label: "IN PROGRESS",
  },
  "in progress": {
    bg: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    dot: "bg-[#0091ff]",
    label: "IN PROGRESS",
  },
  completed: {
    bg: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    dot: "bg-[#16a34a]",
    label: "COMPLETE",
  },
  done: {
    bg: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    dot: "bg-[#16a34a]",
    label: "DONE",
  },
};

export function StatusPill({
  status,
  customLabel,
  color,
  className = "",
}: {
  status?: string | null;
  customLabel?: string | null;
  color?: string | null;
  className?: string;
}) {
  const key = (status ?? "todo").toLowerCase();
  const preset = STATUS_STYLES[key] ?? {
    bg: "bg-cu-accent-soft text-cu-accent-text",
    dot: "bg-cu-accent",
    label: (status || "OPEN").toUpperCase(),
  };

  return (
    <span
      className={`inline-flex h-5 items-center gap-1.5 rounded-[4px] px-2 text-[10px] font-semibold tracking-wide uppercase select-none ${
        color ? "" : preset.bg
      } ${className}`}
      style={
        color
          ? { backgroundColor: `${color}1f`, color }
          : undefined
      }
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${color ? "" : preset.dot}`}
        style={color ? { backgroundColor: color } : undefined}
      />
      <span className="truncate">{customLabel || preset.label}</span>
    </span>
  );
}
