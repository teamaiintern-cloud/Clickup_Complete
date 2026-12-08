"use client";

import React from "react";
import Link from "next/link";

export interface SidebarRowProps {
  href?: string;
  onClick?: () => void;
  active?: boolean;
  icon?: React.ReactNode;
  badge?: number | string | null;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function SidebarRow({
  href,
  onClick,
  active = false,
  icon,
  badge,
  trailing,
  children,
  className = "",
}: SidebarRowProps) {
  const baseClass = `group flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-[13px] transition-colors duration-100 select-none ${
    active
      ? "bg-cu-accent-soft font-medium text-cu-accent-text"
      : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
  } ${className}`;

  const content = (
    <>
      {icon ? (
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center ${
            active ? "text-cu-accent-text" : "text-cu-text-muted group-hover:text-cu-text"
          }`}
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      {badge !== undefined && badge !== null && badge !== 0 ? (
        <span className="shrink-0 rounded-full bg-cu-accent px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
          {badge}
        </span>
      ) : null}
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
    </>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className={baseClass}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" onClick={onClick} className={baseClass}>
      {content}
    </button>
  );
}
