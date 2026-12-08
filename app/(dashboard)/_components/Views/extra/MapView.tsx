"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Minus, Plus, RotateCcw, ExternalLink, X } from "lucide-react";
import { Task } from "@/app/server-actions/types";
import { createClient } from "@/lib/supabase/client";
import { StatusPill } from "@/components/ui/StatusPill";

function readLocation(value: unknown): { coords: [number, number] | null; text: string } {
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    const lat = Number(row.lat ?? row.latitude);
    const lng = Number(row.lng ?? row.lon ?? row.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { coords: [lat, lng], text: String(row.address ?? row.label ?? `${lat.toFixed(4)}, ${lng.toFixed(4)}`) };
    }
    return { coords: null, text: String(row.address ?? row.label ?? JSON.stringify(value)) };
  }
  const text = value == null ? "" : String(value);
  const match = text.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (match) return { coords: [Number(match[1]), Number(match[2])], text };
  return { coords: null, text };
}

function tilePoint(lat: number, lng: number, zoom: number) {
  const x = ((lng + 180) / 360) * 2 ** zoom;
  const latitude = Math.max(Math.min(lat, 85), -85);
  const y =
    ((1 - Math.log(Math.tan((latitude * Math.PI) / 180) + 1 / Math.cos((latitude * Math.PI) / 180)) / Math.PI) / 2) *
    2 ** zoom;
  return { x, y };
}

export default function MapView({ tasks, workspaceId }: { tasks: Task[]; workspaceId: string }) {
  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const [zoom, setZoom] = useState(3);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const locations = useQuery({
    queryKey: ["locationFields", workspaceId, taskIds.join(",")],
    queryFn: async () => {
      if (!workspaceId || taskIds.length === 0) return [];
      const supabase = createClient();
      const { data: fields, error: fieldError } = await supabase
        .from("custom_field_definitions")
        .select("id")
        .eq("workspace_id", workspaceId)
        .eq("field_type", "location");
      if (fieldError) throw new Error(fieldError.message);
      const ids = (fields ?? []).map((field) => String(field.id));
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from("custom_field_values")
        .select("task_id, value")
        .in("field_id", ids)
        .in("task_id", taskIds);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId && taskIds.length > 0),
  });

  const plotted = (locations.data ?? []).map((row) => {
    const task = tasks.find((item) => item.id === row.task_id);
    return {
      taskId: String(row.task_id),
      name: task?.taskName || "Task",
      status: task?.status || "todo",
      priority: task?.priority || "",
      ...readLocation(row.value),
    };
  });
  const markers = plotted.filter((item) => item.coords);
  const addresses = plotted.filter((item) => !item.coords);
  const center = markers[0]?.coords ?? [20, 0];
  const origin = tilePoint(center[0], center[1], zoom);
  const originX = Math.floor(origin.x);
  const originY = Math.floor(origin.y);
  const maxTile = 2 ** zoom;
  const selectedMarker = markers.find((m) => m.taskId === selectedTaskId) ?? null;

  return (
    <div data-testid="map-view" className="space-y-3 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-cu-text-secondary">
          <MapPin className="h-3.5 w-3.5 text-cu-accent-text" />
          <span>{markers.length} pinned · {addresses.length} address-only</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Map zoom out"
            onClick={() => setZoom((z) => Math.max(2, z - 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center text-[11px] font-medium text-cu-text">Z{zoom}</span>
          <button
            type="button"
            aria-label="Map zoom in"
            onClick={() => setZoom((z) => Math.min(12, z + 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Reset map"
            onClick={() => {
              setZoom(3);
              setPan({ x: 0, y: 0 });
            }}
            className="inline-flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-surface px-2 text-cu-text-secondary hover:bg-cu-hover"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      <div
        data-testid="map-surface"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("[data-map-pin]")) return;
          dragRef.current = {
            startX: event.clientX,
            startY: event.clientY,
            origX: pan.x,
            origY: pan.y,
          };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          setPan({
            x: drag.origX + (event.clientX - drag.startX),
            y: drag.origY + (event.clientY - drag.startY),
          });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerLeave={() => {
          dragRef.current = null;
        }}
        className="relative h-80 cursor-grab select-none overflow-hidden rounded-lg border border-cu-border bg-cu-surface active:cursor-grabbing"
      >
        <div
          className="absolute inset-0"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
        >
          {[-1, 0, 1, 2].flatMap((row) =>
            [-1, 0, 1, 2].map((column) => {
              const tx = ((originX + column) % maxTile + maxTile) % maxTile;
              const ty = originY + row;
              if (ty < 0 || ty >= maxTile) return null;
              return (
                <img
                  key={`${zoom}:${column}:${row}`}
                  alt=""
                  draggable={false}
                  src={`https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`}
                  className="pointer-events-none absolute h-64 w-64 max-w-none opacity-90"
                  style={{
                    left: (column + 1) * 256 - (origin.x - originX) * 256,
                    top: (row + 1) * 256 - (origin.y - originY) * 256,
                  }}
                />
              );
            })
          )}
          {markers.map((marker) => {
            const point = tilePoint(marker.coords?.[0] ?? 0, marker.coords?.[1] ?? 0, zoom);
            const isSelected = marker.taskId === selectedTaskId;
            return (
              <button
                key={marker.taskId}
                type="button"
                data-map-pin="true"
                data-testid="map-marker"
                title={marker.name}
                onClick={() => setSelectedTaskId(isSelected ? null : marker.taskId)}
                className={`absolute z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white shadow-cu-2 transition-transform ${
                  isSelected ? "scale-125 bg-cu-accent" : "bg-red-600 hover:scale-110"
                }`}
                style={{
                  left: (1 + point.x - originX) * 256 - (origin.x - originX) * 256,
                  top: (1 + point.y - originY) * 256 - (origin.y - originY) * 256,
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
              </button>
            );
          })}
        </div>

        {selectedMarker ? (
          <div className="absolute bottom-3 left-3 z-20 w-72 max-w-[calc(100%-24px)] rounded-lg border border-cu-border bg-cu-elevated p-3 shadow-cu-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-cu-text">{selectedMarker.name}</p>
                <p className="mt-0.5 truncate text-[11px] text-cu-text-muted">{selectedMarker.text}</p>
              </div>
              <button
                type="button"
                aria-label="Close pin details"
                onClick={() => setSelectedTaskId(null)}
                className="text-cu-text-muted hover:text-cu-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <StatusPill status={selectedMarker.status} />
              <Link
                href={`/t/${selectedMarker.taskId}`}
                className="inline-flex items-center gap-1 font-medium text-cu-accent-text hover:underline"
              >
                Open task <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>
        ) : null}
      </div>

      {addresses.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-cu-border bg-cu-surface p-2.5 text-xs">
          <p className="font-semibold text-cu-text-secondary">Address-only tasks</p>
          {addresses.map((item) => (
            <div key={item.taskId} data-testid="map-address" className="flex items-center justify-between gap-2 py-0.5">
              <Link href={`/t/${item.taskId}`} className="truncate font-medium text-cu-text hover:text-cu-accent-text">
                {item.name} · {item.text || "Address"}
              </Link>
              <StatusPill status={item.status} />
            </div>
          ))}
        </div>
      ) : null}

      {plotted.length === 0 ? (
        <p className="text-xs text-cu-text-muted">No tasks with Location fields in this view.</p>
      ) : null}
    </div>
  );
}
