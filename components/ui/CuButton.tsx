"use client";

import React from "react";

export type CuButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "subtle"
  | "danger";
export type CuButtonSize = "xs" | "sm" | "md" | "icon";

export interface CuButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: CuButtonVariant;
  size?: CuButtonSize;
}

const VARIANT_CLASSES: Record<CuButtonVariant, string> = {
  primary:
    "bg-cu-accent text-white hover:bg-cu-accent-hover border border-transparent shadow-cu-1",
  secondary:
    "bg-cu-page text-cu-text border border-cu-border hover:bg-cu-hover hover:border-cu-border-strong",
  subtle:
    "bg-cu-surface text-cu-text-secondary border border-transparent hover:bg-cu-hover hover:text-cu-text",
  ghost:
    "bg-transparent text-cu-text-secondary border border-transparent hover:bg-cu-hover hover:text-cu-text",
  danger:
    "bg-red-600 text-white hover:bg-red-700 border border-transparent",
};

const SIZE_CLASSES: Record<CuButtonSize, string> = {
  xs: "h-6 px-2 text-[11px] gap-1 rounded-[5px]",
  sm: "h-7 px-2.5 text-[12px] gap-1.5 rounded-[6px]",
  md: "h-8 px-3 text-[13px] gap-1.5 rounded-[6px]",
  icon: "h-7 w-7 p-0 justify-center rounded-[6px]",
};

export const CuButton = React.forwardRef<HTMLButtonElement, CuButtonProps>(
  (
    {
      variant = "secondary",
      size = "sm",
      className = "",
      type = "button",
      ...props
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex shrink-0 items-center font-medium transition-colors duration-100 focus-visible:outline-none focus-visible:shadow-cu-focus disabled:pointer-events-none disabled:opacity-45 select-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  )
);

CuButton.displayName = "CuButton";
