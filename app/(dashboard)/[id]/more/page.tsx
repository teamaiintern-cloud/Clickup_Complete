"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Calendar,
  Clock,
  FileInput,
  FileText,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  MessageSquare,
  PenTool,
  Pin,
  Puzzle,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  Upload,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { loadNavLayout, saveNavLayout } from "@/lib/supabase/shell";
import {
  DEFAULT_NAV,
  PINNABLE_RAIL_FEATURES,
  RAIL_LABEL,
  railHref,
  type RailId,
} from "@/lib/shell/nav";
import { HubFrame } from "../../_components/Suite/HubFrame";

const HUB_ICONS: Partial<Record<RailId, React.ReactNode>> = {
  spaces: <Layers className="h-4 w-4" />,
  chat: <MessageSquare className="h-4 w-4" />,
  planner: <Calendar className="h-4 w-4" />,
  ai: <Sparkles className="h-4 w-4" />,
  teams: <Users className="h-4 w-4" />,
  docs: <FileText className="h-4 w-4" />,
  dashboard: <LayoutDashboard className="h-4 w-4" />,
  whiteboards: <PenTool className="h-4 w-4" />,
  forms: <FileInput className="h-4 w-4" />,
  clips: <Video className="h-4 w-4" />,
  goals: <Target className="h-4 w-4" />,
  timesheets: <Clock className="h-4 w-4" />,
  pulse: <Activity className="h-4 w-4" />,
  sprints: <Zap className="h-4 w-4" />,
  automations: <SlidersHorizontal className="h-4 w-4" />,
  templates: <LayoutTemplate className="h-4 w-4" />,
  import: <Upload className="h-4 w-4" />,
  apps: <Puzzle className="h-4 w-4" />,
  trash: <Trash2 className="h-4 w-4" />,
};

export default function MorePage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");

  const nav = useQuery({
    queryKey: ["navLayout", workspaceId],
    queryFn: () => loadNavLayout(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const layout = nav.data ?? DEFAULT_NAV;
  const pinnedSet = new Set(layout.pinnedRail);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PINNABLE_RAIL_FEATURES.filter(
      (id) => id !== "home" && id !== "inbox" && (!q || RAIL_LABEL[id].toLowerCase().includes(q))
    );
  }, [search]);

  const togglePin = async (id: RailId) => {
    const exists = pinnedSet.has(id);
    const nextPinned: RailId[] = exists
      ? layout.pinnedRail.filter((x) => x !== id)
      : [...layout.pinnedRail, id];
    const next = {
      ...layout,
      pinnedRail: nextPinned,
      railTop: [...nextPinned, "more"] as RailId[],
      hidden: exists ? Array.from(new Set([...layout.hidden, id])) : layout.hidden.filter((x) => x !== id),
    };
    await saveNavLayout(workspaceId, next);
    await queryClient.invalidateQueries({ queryKey: ["navLayout", workspaceId] });
    toast.success(exists ? `Unpinned ${RAIL_LABEL[id]}` : `Pinned ${RAIL_LABEL[id]}`);
  };

  return (
    <HubFrame
      title="More"
      subtitle="Browse every ClickUp 4.0 Hub and pin your favorites to the Global Navigation Rail."
      error={nav.error instanceof Error ? nav.error.message : ""}
      actions={
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-48 items-center gap-1.5 rounded-md border border-cu-border bg-cu-page px-2.5">
            <Search className="h-3.5 w-3.5 text-cu-text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter Hubs…"
              className="w-full bg-transparent text-xs text-cu-text focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("cu:open-customize", { detail: "navigation" }))}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> Customize navigation
          </button>
        </div>
      }
    >
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((id) => {
          const href = railHref(id, workspaceId);
          const isPinned = pinnedSet.has(id);
          if (!href) return null;
          return (
            <div
              key={id}
              className="group flex items-center justify-between rounded-xl border border-cu-border bg-cu-surface px-3.5 py-2.5 transition-colors hover:border-cu-accent"
            >
              <Link href={href} className="flex min-w-0 flex-1 items-center gap-2.5 text-xs font-semibold text-cu-text hover:text-cu-accent-text">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cu-page text-cu-accent-text border border-cu-border">
                  {HUB_ICONS[id]}
                </span>
                <span className="truncate">{RAIL_LABEL[id]}</span>
              </Link>
              <button
                type="button"
                aria-label={isPinned ? `Unpin ${RAIL_LABEL[id]}` : `Pin ${RAIL_LABEL[id]}`}
                onClick={() => void togglePin(id)}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md ${
                  isPinned
                    ? "bg-cu-accent-soft text-cu-accent-text"
                    : "text-cu-text-muted opacity-50 hover:bg-cu-hover hover:opacity-100"
                }`}
              >
                <Pin className={`h-3.5 w-3.5 ${isPinned ? "fill-current" : ""}`} />
              </button>
            </div>
          );
        })}
      </div>
    </HubFrame>
  );
}
