"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Layers, X } from "lucide-react";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { forgetOpenTask, listOpenTasks, rememberOpenTask } from "@/lib/supabase/suite";
import { traySpring } from "@/lib/motion";

export function TaskTray({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();
  const tray = useQuery({
    queryKey: ["openTasks", workspaceId, userId],
    queryFn: () => listOpenTasks(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });

  useEffect(() => {
    const match = pathname.match(/^\/t\/([^/]+)/);
    const taskId = match?.[1];
    if (!workspaceId || !taskId || !userId) return;
    void rememberOpenTask(workspaceId, taskId)
      .then(() => queryClient.invalidateQueries({ queryKey: ["openTasks", workspaceId] }))
      .catch(() => undefined);
  }, [pathname, queryClient, userId, workspaceId]);

  const items = tray.data ?? [];
  const activeTaskId = pathname.match(/^\/t\/([^/]+)/)?.[1] ?? "";

  return (
    <AnimatePresence initial={false}>
      {workspaceId && items.length > 0 ? (
        <motion.div
          data-testid="task-tray"
          initial={traySpring.initial}
          animate={traySpring.animate}
          exit={traySpring.exit}
          transition={traySpring.transition}
          className="flex h-9 w-full shrink-0 items-center gap-1.5 overflow-x-auto border-t border-cu-border bg-cu-surface px-3 text-xs"
        >
          <span className="inline-flex shrink-0 items-center gap-1 pr-1 text-[11px] font-medium text-cu-text-muted select-none">
            <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
            Tray
          </span>
          {items.map((item) => {
            const isActive = item.taskId === activeTaskId;
            return (
              <span
                key={item.taskId}
                className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] border px-2 text-[12px] transition-colors ${
                  isActive
                    ? "border-cu-accent bg-cu-accent-soft font-medium text-cu-accent-text"
                    : "border-cu-border bg-cu-page text-cu-text hover:bg-cu-hover"
                }`}
              >
                <Link
                  href={`/t/${item.taskId}`}
                  className="max-w-[150px] truncate"
                >
                  {item.name}
                </Link>
                <button
                  type="button"
                  aria-label={`Close ${item.name}`}
                  className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                  onClick={() => {
                    void forgetOpenTask(item.taskId).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["openTasks", workspaceId] })
                    );
                  }}
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </span>
            );
          })}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
