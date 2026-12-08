"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  buildConnectorSvgPath,
  resolveConnectorPoints,
  type WhiteboardItem,
} from "@/lib/whiteboards/canvas";

type SharedWhiteboard = {
  id: string;
  title: string;
  updatedAt?: string;
  items: WhiteboardItem[];
};

export default function SharedWhiteboardPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const [board, setBoard] = useState<SharedWhiteboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const supabase = createClient();
    void (async () => {
      try {
        const { data } = await supabase.rpc("read_shared_whiteboard", { p_token: token });
        setBoard((data as SharedWhiteboard | null) ?? null);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const itemsById = useMemo(
    () => new Map((board?.items ?? []).map((item) => [item.id, item])),
    [board]
  );

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cu-page text-xs text-cu-text-muted">
        Loading shared whiteboard…
      </main>
    );
  }

  if (!board) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-cu-page p-6 text-center text-cu-text">
        <h1 className="text-base font-semibold">Shared whiteboard unavailable</h1>
        <p className="mt-1 text-xs text-cu-text-muted">
          This public whiteboard link is disabled or invalid.
        </p>
      </main>
    );
  }

  const connectors = board.items.filter((i) => i.kind === "connector");
  const nodes = board.items.filter((i) => i.kind !== "connector");

  return (
    <main
      data-testid="public-whiteboard-view"
      className="flex min-h-screen flex-col bg-cu-page text-cu-text"
    >
      <header className="flex h-12 items-center justify-between border-b border-cu-border bg-cu-surface px-4">
        <div className="flex items-center gap-2">
          <span className="rounded bg-cu-accent/15 px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            Public View
          </span>
          <h1 className="text-sm font-semibold">{board.title}</h1>
        </div>
        <span className="text-xs text-cu-text-muted">{board.items.length} elements</span>
      </header>
      <div
        className="relative flex-1 overflow-auto"
        style={{
          backgroundImage: "radial-gradient(var(--cu-border-strong) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        <div className="relative min-h-[700px] min-w-[1100px]">
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            {connectors.map((c) => {
              const pts = resolveConnectorPoints(c, itemsById);
              if (!pts) return null;
              const d = buildConnectorSvgPath(pts, c.style?.connectorStyle ?? "straight");
              return (
                <path
                  key={c.id}
                  d={d}
                  fill="none"
                  stroke={c.color || "#5F55EE"}
                  strokeWidth={2}
                />
              );
            })}
          </svg>
          {nodes.map((item) => (
            <div
              key={item.id}
              data-testid="public-wb-item"
              style={{
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                backgroundColor: item.kind === "frame" ? "var(--cu-frame-surface)" : item.color,
                transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
              }}
              className={`absolute flex items-center justify-center rounded-lg border border-cu-border p-2.5 text-xs ${
                item.kind === "frame"
                  ? "items-start justify-start border-dashed font-semibold text-cu-text-secondary"
                  : item.kind === "ellipse" || item.kind === "pill"
                    ? "rounded-full text-slate-900 shadow-sm"
                    : "text-slate-900 shadow-sm"
              }`}
            >
              <span className="whitespace-pre-wrap text-center">{item.textContent}</span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
