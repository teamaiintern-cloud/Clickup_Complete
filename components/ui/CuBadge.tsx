"use client";

import React from "react";

export type CuBadgeVariant =
  | "default"
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "outline";

const BADGE_CLASSES: Record<CuBadgeVariant, string> = {
  default: "bg-cu-hover text-cu-text-secondary border-transparent",
  accent: "bg-cu-accent-soft text-cu-accent-text border-transparent",
  success:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-transparent",
  warning:
    "bg-amber-500/14 text-amber-700 dark:text-amber-300 border-transparent",
  danger: "bg-red-500/12 text-red-700 dark:text-red-300 border-transparent",
  outline: "bg-transparent text-cu-text-secondary border-cu-border",
};

export interface CuBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: CuBadgeVariant;
}

export function CuBadge({
  variant = "default",
  className = "",
  ...props
}: CuBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-semibold leading-none ${BADGE_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
}
