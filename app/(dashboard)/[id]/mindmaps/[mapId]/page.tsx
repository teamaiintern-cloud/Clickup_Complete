"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, RotateCcw, Trash2, ExternalLink } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  createQuickTask,
  deleteMindNode,
  insertMindNode,
  listMindMaps,
  listMindNodes,
  listWorkspaceTasks,
  updateMindMap,
  updateMindNode,
  type MindNode,
} from "@/lib/supabase/suite";
import { HubFrame, fieldClass } from "../../../_components/Suite/HubFrame";

const STATUS_COLOR: Record<string, string> = {
  todo: "#94A3B8",
  in_progress: "#5F55EE",
  completed: "#22C55E",
};

function layoutNodes(nodes: MindNode[]): MindNode[] {
  const children = new Map<string, MindNode[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    children.set(
      node.parentId,
      [...(children.get(node.parentId) ?? []), node].sort((a, b) => a.position - b.position)
    );
  }
  const placed = new Map<string, { x: number; y: number }>();
  let row = 0;
  const walk = (node: MindNode, depth: number) => {
    const kids = children.get(node.id) ?? [];
    if (kids.length === 0) {
      placed.set(node.id, { x: 48 + depth * 220, y: 44 + row * 64 });
      row += 1;
      return;
    }
    kids.forEach((child) => walk(child, depth + 1));
    const ys = kids.map((child) => placed.get(child.id)?.y ?? 0);
    placed.set(node.id, { x: 48 + depth * 220, y: (Math.min(...ys) + Math.max(...ys)) / 2 });
  };
  nodes.filter((node) => !node.parentId).forEach((node) => walk(node, 0));
  return nodes.map((node) => ({ ...node, ...(placed.get(node.id) ?? { x: node.x, y: node.y }) }));
}

export default function MindMapEditorPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const mapId = typeof params?.mapId === "string" ? params.mapId : "";
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragRef = useRef<{
    kind: "pan" | "node";
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const maps = useQuery({ queryKey: ["mindmaps", workspaceId], queryFn: () => listMindMaps(workspaceId), enabled: Boolean(workspaceId) });
  const nodes = useQuery({ queryKey: ["mindNodes", mapId], queryFn: () => listMindNodes(mapId), enabled: Boolean(mapId) });
  const tasks = useQuery({ queryKey: ["workspaceTasks", workspaceId], queryFn: () => listWorkspaceTasks(workspaceId), enabled: Boolean(workspaceId) });

  const map = (maps.data ?? []).find((item) => item.id === mapId);
  const rawTree = nodes.data ?? [];
  const tree = useMemo(
    () =>
      dragPreview
        ? rawTree.map((n) => (n.id === dragPreview.id ? { ...n, x: dragPreview.x, y: dragPreview.y } : n))
        : rawTree,
    [rawTree, dragPreview]
  );
  const current = tree.find((node) => node.id === selected) ?? tree[0];
  const taskById = useMemo(() => new Map((tasks.data ?? []).map((task) => [task.id, task])), [tasks.data]);

  useEffect(() => {
    if (!selected && tree[0]) setSelected(tree[0].id);
  }, [selected, tree]);

  // Keep label draft strictly synchronized with selected node
  useEffect(() => {
    setLabel(current?.label ?? "");
  }, [current?.id, current?.label]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["mindNodes", mapId] });
  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the map.");
    }
  };

  const siblings = tree
    .filter((node) => node.parentId === (current?.parentId ?? null))
    .sort((a, b) => a.position - b.position);
  const children = tree
    .filter((node) => node.parentId === current?.id)
    .sort((a, b) => a.position - b.position);

  const onKey = (event: React.KeyboardEvent) => {
    if (!current) return;
    if (event.key === "Tab") {
      event.preventDefault();
      void run(() =>
        insertMindNode({
          mapId,
          parentId: current.id,
          label: "New idea",
          position: children.length,
          x: current.x + 220,
          y: current.y + children.length * 64,
        }).then((id) => {
          setSelected(id);
        })
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      void run(() =>
        insertMindNode({
          mapId,
          parentId: current.parentId,
          label: "New idea",
          position: siblings.length,
          x: current.x,
          y: current.y + 64,
        }).then((id) => {
          setSelected(id);
        })
      );
    } else if ((event.key === "Delete" || event.key === "Backspace") && tree.length > 1) {
      event.preventDefault();
      void run(async () => {
        await deleteMindNode(current.id);
        setSelected("");
      });
    } else if (event.key === "ArrowLeft" && current.parentId) {
      setSelected(current.parentId);
    } else if (event.key === "ArrowRight" && children[0]) {
      setSelected(children[0].id);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const index = siblings.findIndex((node) => node.id === current.id);
      const next = siblings[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) setSelected(next.id);
    }
  };

  return (
    <HubFrame
      title={map?.title || "Mind map"}
      subtitle="Drag nodes to reposition, drag canvas to pan, Tab adds a child, Enter adds a sibling."
      error={error || (nodes.error instanceof Error ? nodes.error.message : "")}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-cu-border bg-cu-surface">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))}
              className="inline-flex h-8 w-7 items-center justify-center text-cu-text-secondary hover:bg-cu-hover"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2 text-[11px] font-medium text-cu-text"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
              className="inline-flex h-8 w-7 items-center justify-center text-cu-text-secondary hover:bg-cu-hover"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          <button
            type="button"
            className="h-8 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              void run(() =>
                updateMindMap(mapId, { mode: map?.mode === "task" ? "blank" : "task" }).then(() =>
                  queryClient.invalidateQueries({ queryKey: ["mindmaps", workspaceId] })
                )
              )
            }
          >
            {map?.mode === "task" ? "Task mode" : "Blank mode"}
          </button>
          <button
            type="button"
            className="h-8 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              void run(async () => {
                const next = map?.colorBy === "list" ? "status" : "list";
                await updateMindMap(mapId, { colorBy: next });
                for (const node of tree) {
                  const task = node.taskId ? taskById.get(node.taskId) : undefined;
                  const color =
                    next === "status"
                      ? STATUS_COLOR[task?.status ?? ""] ?? "#5F55EE"
                      : `#${(task?.listId ?? "5f55ee").replace(/[^0-9a-f]/gi, "").slice(0, 6).padEnd(6, "a")}`;
                  await updateMindNode(node.id, { color });
                }
                await queryClient.invalidateQueries({ queryKey: ["mindmaps", workspaceId] });
              })
            }
          >
            Color by {map?.colorBy === "list" ? "list" : "status"}
          </button>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              void run(async () => {
                const laid = layoutNodes(tree);
                for (const node of laid) await updateMindNode(node.id, { x: node.x, y: node.y });
              })
            }
          >
            <RotateCcw className="h-3 w-3" />
            Auto layout
          </button>
        </div>
      }
    >
      <div
        data-testid="mindmap-canvas"
        className="relative h-[560px] cursor-grab overflow-hidden rounded-xl border border-cu-border bg-cu-surface active:cursor-grabbing"
        tabIndex={0}
        onKeyDown={onKey}
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            const factor = event.deltaY < 0 ? 1.08 : 0.92;
            setZoom((z) => Math.min(2.5, Math.max(0.4, Math.round(z * factor * 100) / 100)));
          } else {
            setPan((p) => ({ x: p.x - event.deltaX, y: p.y - event.deltaY }));
          }
        }}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("[data-mind-node]")) return;
          dragRef.current = {
            kind: "pan",
            startX: event.clientX,
            startY: event.clientY,
            origX: pan.x,
            origY: pan.y,
            moved: false,
          };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          const dx = event.clientX - drag.startX;
          const dy = event.clientY - drag.startY;
          if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
          if (drag.kind === "pan") {
            setPan({ x: drag.origX + dx, y: drag.origY + dy });
          } else if (drag.kind === "node" && drag.nodeId) {
            setDragPreview({
              id: drag.nodeId,
              x: Math.round(drag.origX + dx / zoom),
              y: Math.round(drag.origY + dy / zoom),
            });
          }
        }}
        onPointerUp={() => {
          const drag = dragRef.current;
          dragRef.current = null;
          if (drag?.kind === "node" && drag.nodeId && drag.moved && dragPreview) {
            const { id, x, y } = dragPreview;
            setDragPreview(null);
            void run(() => updateMindNode(id, { x, y }));
          } else {
            setDragPreview(null);
          }
        }}
        style={{
          backgroundImage: "radial-gradient(circle, var(--cu-border-strong) 1px, transparent 1px)",
          backgroundSize: `${Math.max(10, 24 * zoom)}px ${Math.max(10, 24 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        <div
          className="absolute left-0 top-0 h-0 w-0"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
        >
          <svg className="pointer-events-none absolute left-0 top-0 h-1 w-1 overflow-visible">
            {tree
              .filter((node) => node.parentId)
              .map((node) => {
                const parent = tree.find((item) => item.id === node.parentId);
                if (!parent) return null;
                const x1 = parent.x + 90;
                const y1 = parent.y + 18;
                const x2 = node.x;
                const y2 = node.y + 18;
                const cx = (x1 + x2) / 2;
                return (
                  <path
                    key={node.id}
                    d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth="2"
                  />
                );
              })}
          </svg>

          {tree.map((node) => (
            <button
              key={node.id}
              type="button"
              data-mind-node="true"
              data-testid="mindmap-node"
              onClick={() => setSelected(node.id)}
              onPointerDown={(event) => {
                event.stopPropagation();
                setSelected(node.id);
                dragRef.current = {
                  kind: "node",
                  nodeId: node.id,
                  startX: event.clientX,
                  startY: event.clientY,
                  origX: node.x,
                  origY: node.y,
                  moved: false,
                };
              }}
              className={`absolute flex h-9 max-w-[200px] items-center gap-1.5 truncate rounded-full border-2 px-3.5 text-xs font-medium text-white shadow-cu-1 transition-shadow ${
                selected === node.id ? "ring-2 ring-cu-accent ring-offset-2 border-white" : "border-white/70"
              }`}
              style={{ left: node.x, top: node.y, background: node.color || "#5F55EE" }}
            >
              <span className="truncate">{node.label}</span>
            </button>
          ))}
        </div>
      </div>

      {current ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-cu-border bg-cu-surface p-2.5 text-xs">
          <input
            className={fieldClass}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            aria-label="Node label"
          />
          <button
            type="button"
            className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 font-medium text-cu-text hover:bg-cu-hover"
            onClick={() => void run(() => updateMindNode(current.id, { label: label.trim() || current.label }))}
          >
            Rename
          </button>
          <select
            className={fieldClass}
            value={current.parentId ?? ""}
            aria-label="Parent"
            onChange={(event) => void run(() => updateMindNode(current.id, { parentId: event.target.value || null }))}
          >
            <option value="">No parent</option>
            {tree
              .filter((node) => node.id !== current.id)
              .map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
          </select>
          <button
            type="button"
            className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              void run(async () => {
                const index = siblings.findIndex((node) => node.id === current.id);
                const previous = siblings[index - 1];
                if (!previous) return;
                await updateMindNode(current.id, { position: previous.position });
                await updateMindNode(previous.id, { position: current.position });
              })
            }
          >
            Move up
          </button>
          <button
            type="button"
            className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 text-cu-text-secondary hover:bg-cu-hover"
            onClick={() =>
              void run(async () => {
                const created = await createQuickTask(workspaceId, current.label);
                await updateMindNode(current.id, { taskId: created.id });
              })
            }
          >
            Convert to task
          </button>
          {current.taskId ? (
            <Link
              href={`/t/${current.taskId}`}
              className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent-soft px-2.5 font-medium text-cu-accent-text hover:underline"
            >
              Open task
              <ExternalLink className="h-3 w-3" />
            </Link>
          ) : null}
          {map?.mode === "task" ? (
            <button
              type="button"
              className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 text-cu-text-secondary hover:bg-cu-hover"
              onClick={() =>
                void run(async () => {
                  const rootId = tree.find((node) => !node.parentId)?.id ?? null;
                  const existingTaskIds = new Set(tree.map((n) => n.taskId).filter(Boolean));
                  const toImport = (tasks.data ?? []).filter((t) => !existingTaskIds.has(t.id)).slice(0, 12);
                  let pos = tree.length;
                  for (const task of toImport) {
                    const newId = await insertMindNode({
                      mapId,
                      parentId: rootId,
                      label: task.name,
                      position: pos,
                      x: 260,
                      y: 40 + pos * 60,
                      color: STATUS_COLOR[task.status] ?? "#5F55EE",
                    });
                    await updateMindNode(newId, { taskId: task.id });
                    pos += 1;
                  }
                  const fresh = await listMindNodes(mapId);
                  const laid = layoutNodes(fresh);
                  for (const node of laid) {
                    await updateMindNode(node.id, { x: node.x, y: node.y });
                  }
                })
              }
            >
              Import tasks
            </button>
          ) : null}
          {tree.length > 1 ? (
            <button
              type="button"
              data-testid="mindmap-delete-node"
              onClick={() =>
                void run(async () => {
                  await deleteMindNode(current.id);
                  setSelected("");
                })
              }
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete node
            </button>
          ) : null}
        </div>
      ) : null}
    </HubFrame>
  );
}
