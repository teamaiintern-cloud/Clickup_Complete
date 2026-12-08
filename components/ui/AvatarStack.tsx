"use client";

import React from "react";

export interface AvatarItem {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

const PALETTE = [
  "bg-violet-600",
  "bg-sky-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-indigo-600",
];

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function colorFor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function AvatarStack({
  items,
  max = 4,
  size = "sm",
  className = "",
}: {
  items: AvatarItem[];
  max?: number;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const dim =
    size === "xs"
      ? "h-5 w-5 text-[9px]"
      : size === "md"
        ? "h-7 w-7 text-[11px]"
        : "h-6 w-6 text-[10px]";

  const visible = items.slice(0, max);
  const overflow = Math.max(0, items.length - max);

  return (
    <div className={`flex items-center -space-x-1.5 ${className}`}>
      {visible.map((item) => (
        <span
          key={item.id}
          title={item.name}
          className={`inline-flex ${dim} shrink-0 items-center justify-center rounded-full border-2 border-cu-page font-semibold text-white overflow-hidden ${colorFor(
            item.id
          )}`}
        >
          {item.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.avatarUrl}
              alt={item.name}
              className="h-full w-full object-cover"
            />
          ) : (
            initialsFor(item.name)
          )}
        </span>
      ))}
      {overflow > 0 ? (
        <span
          className={`inline-flex ${dim} shrink-0 items-center justify-center rounded-full border-2 border-cu-page bg-cu-hover font-semibold text-cu-text-secondary`}
        >
          +{overflow}
        </span>
      ) : null}
    </div>
  );
}
