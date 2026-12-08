"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Link2, MessageSquare, Network } from "lucide-react";
import CommentsPanel from "./collaboration/CommentsPanel";
import LinksTask from "./componentsMenuRight/LinksTask";
import RelationshipTask from "./componentsMenuRight/RelationshipTask";
import { TaskTimer } from "@/app/(dashboard)/_components/Suite/TaskTimer";
import { LinkedDocsPanel } from "@/app/(dashboard)/_components/Suite/LinkedDocsPanel";
import { listTaskRelationships } from "@/lib/supabase/collaboration";

export type RightPanelTab = "activity" | "links" | "relationships";

export default function MenuRightTask({
  expanded = true,
  hideRail = false,
  activeTab = "activity",
  onSelectTab,
}: {
  wide?: boolean;
  expanded?: boolean;
  hideRail?: boolean;
  activeTab?: RightPanelTab;
  onSelectTab?: (tab: RightPanelTab) => void;
}) {
  const params = useParams();
  const taskId = String(params?.taskId ?? "");
  const { data: relationships = [] } = useQuery({
    queryKey: ["taskRelationships", taskId],
    queryFn: () => listTaskRelationships(taskId),
    enabled: Boolean(taskId),
  });

  const urlLinkCount = relationships.filter((r) => r.targetType === "url" || r.targetType === "doc").length;

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 bg-cu-page text-cu-text">
      {expanded && (
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-cu-page">
          {activeTab === "activity" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <TaskTimer />
              <LinkedDocsPanel />
              <CommentsPanel />
            </div>
          )}
          {activeTab === "links" && <LinksTask />}
          {activeTab === "relationships" && <RelationshipTask />}
        </div>
      )}

      {!hideRail && (
        <div className="flex h-full w-[48px] shrink-0 flex-col items-center gap-3 border-l border-cu-border bg-cu-surface py-3">
          {(
            [
              { id: "activity" as const, icon: MessageSquare, label: "Activity", count: 0 },
              { id: "links" as const, icon: Link2, label: "Links", count: urlLinkCount },
              { id: "relationships" as const, icon: Network, label: "Relate", count: relationships.length },
            ]
          ).map((item) => {
            const Icon = item.icon;
            const isActive = expanded && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`task-rail-${item.id}`}
                title={item.label}
                aria-label={item.label}
                onClick={() => onSelectTab?.(item.id)}
                className="group relative flex flex-col items-center gap-0.5"
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    isActive
                      ? "bg-cu-accent-soft text-cu-accent-text"
                      : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <span
                  className={`text-[9px] font-medium leading-none ${
                    isActive ? "text-cu-accent-text" : "text-cu-text-muted"
                  }`}
                >
                  {item.label}
                </span>
                {item.count > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-cu-accent px-1 text-[9px] font-bold text-white">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
