"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Link2, MessageSquare, Network, X } from "lucide-react";
import MenuRightTask, { type RightPanelTab } from "./MenuRightTask";
import MainContentTask from "./MainContentTask";
import TaskRealtime from "./collaboration/TaskRealtime";
import { getTaskChrome } from "@/lib/supabase/collaboration";

export default function TaskModal({
  isMenuOpen,
  onToggleMenu,
}: {
  isMenuOpen: boolean;
  onToggleMenu?: () => void;
}) {
  const params = useParams();
  const taskId = String(params.taskId ?? "");
  const [mobileDrawerTab, setMobileDrawerTab] = useState<RightPanelTab | null>(null);
  const [desktopTab, setDesktopTab] = useState<RightPanelTab>("activity");
  const { data: chrome } = useQuery({
    queryKey: ["taskChrome", taskId],
    queryFn: () => getTaskChrome(taskId),
    enabled: Boolean(taskId),
  });
  const layout = chrome?.detailLayout ?? "default";
  const showDesktopSidebar = layout !== "focus" && isMenuOpen;

  return (
    <>
      <TaskRealtime taskId={taskId} />
      <div className="relative flex h-full w-full min-w-0 overflow-hidden bg-cu-page">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <MainContentTask />

          {/* Responsive compact bar below xl to open Activity / Links / Relationships drawer */}
          {layout !== "focus" && (
            <div className="flex shrink-0 items-center justify-around border-t border-cu-border bg-cu-surface px-2 py-1.5 xl:hidden">
              {(
                [
                  ["activity", MessageSquare, "Activity"],
                  ["links", Link2, "Links"],
                  ["relationships", Network, "Relationships"],
                ] as const
              ).map(([tabId, Icon, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setMobileDrawerTab(tabId)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop (xl+) collapsible 30% right sidebar + slim rail with ZERO blank strip on collapse */}
        {layout !== "focus" ? (
          <div
            className={`hidden xl:flex h-full shrink-0 border-l border-cu-border bg-cu-surface transition-[width] duration-200 ease-out ${
              showDesktopSidebar ? "w-[360px] 2xl:w-[400px]" : "w-[48px]"
            }`}
          >
            <MenuRightTask
              expanded={showDesktopSidebar}
              activeTab={desktopTab}
              onSelectTab={(tab) => {
                if (showDesktopSidebar && desktopTab === tab) {
                  onToggleMenu?.();
                } else {
                  setDesktopTab(tab);
                  if (!showDesktopSidebar) onToggleMenu?.();
                }
              }}
            />
          </div>
        ) : null}

        {/* Mobile / Tablet (< xl) overlay drawer for right sidebar panels */}
        {mobileDrawerTab && (
          <div className="absolute inset-0 z-30 flex justify-end bg-black/40 xl:hidden">
            <div className="flex h-full w-full max-w-md flex-col bg-cu-page shadow-cu-5 border-l border-cu-border">
              <div className="flex h-10 shrink-0 items-center justify-between border-b border-cu-border bg-cu-surface px-3">
                <div className="flex items-center gap-1">
                  {(
                    [
                      ["activity", "Activity"],
                      ["links", "Links"],
                      ["relationships", "Relationships"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMobileDrawerTab(id)}
                      className={`rounded-md px-2 py-1 text-xs font-medium ${
                        mobileDrawerTab === id
                          ? "bg-cu-accent-soft text-cu-accent-text"
                          : "text-cu-text-secondary hover:bg-cu-hover"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Close panel"
                  onClick={() => setMobileDrawerTab(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <MenuRightTask
                  expanded
                  hideRail
                  activeTab={mobileDrawerTab}
                  onSelectTab={setMobileDrawerTab}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
