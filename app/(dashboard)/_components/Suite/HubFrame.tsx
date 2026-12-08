"use client";

import { ReactNode } from "react";

export function HubFrame({
  title,
  subtitle,
  actions,
  error,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-cu-page">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-4 py-1.5">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-cu-text">{title}</h1>
          {subtitle ? <p className="truncate text-xs text-cu-text-muted">{subtitle}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      {error ? (
        <div role="alert" className="border-b border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-[13px]">{children}</div>
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-8 items-center rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function EmptyCreate({
  title,
  body,
  label,
  onClick,
}: {
  title: string;
  body: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-8 text-center">
      <h2 className="text-sm font-semibold text-cu-text">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-xs text-cu-text-secondary">{body}</p>
      <div className="mt-3">
        <PrimaryButton onClick={onClick}>{label}</PrimaryButton>
      </div>
    </div>
  );
}

export const fieldClass =
  "h-8 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text";
