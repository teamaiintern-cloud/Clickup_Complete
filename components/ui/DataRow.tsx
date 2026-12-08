"use client";

import React from "react";

export interface DataRowProps extends React.HTMLAttributes<HTMLDivElement> {
  selected?: boolean;
  interactive?: boolean;
}

export function DataRow({
  selected = false,
  interactive = true,
  className = "",
  ...props
}: DataRowProps) {
  return (
    <div
      className={`flex min-h-[34px] items-center gap-2 border-b border-cu-border-subtle px-3 py-1 text-[13px] text-cu-text transition-colors duration-100 ${
        selected
          ? "bg-cu-accent-soft/60"
          : interactive
            ? "hover:bg-cu-hover/70"
            : ""
      } ${className}`}
      {...props}
    />
  );
}
