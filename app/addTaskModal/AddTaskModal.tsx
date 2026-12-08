"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "motion/react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import TaskModal from "./TaskModal";
import TaskTopMenu from "./TaskTopMenu";
import { findTaskLocation } from "@/lib/supabase/data";
import { rememberOpenTask } from "@/lib/supabase/suite";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { taskModalSpring } from "@/lib/motion";

export default function AddTaskModal() {
  const [open, setOpen] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(true);
  const router = useRouter();
  const params = useParams();
  const queryClient = useQueryClient();
  const taskId = String(params?.taskId ?? "");
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();

  const locationQuery = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });

  const navigateAwaySafely = () => {
    setOpen(false);
    const wsId = locationQuery.data?.workspaceId || activeWorkspaceId;
    const listId = locationQuery.data?.listId;
    const hasInAppHistory =
      typeof window !== "undefined" &&
      window.history.length > 1 &&
      Boolean(document.referrer) &&
      document.referrer.startsWith(window.location.origin);

    if (hasInAppHistory) {
      router.back();
      return;
    }
    if (wsId && listId) {
      router.push(`/${wsId}/l/${listId}`);
      return;
    }
    if (wsId) {
      router.push(`/${wsId}/home`);
      return;
    }
    router.push("/");
  };

  const minimizeToTray = async () => {
    const wsId = locationQuery.data?.workspaceId || activeWorkspaceId;
    if (wsId && taskId) {
      try {
        await rememberOpenTask(wsId, taskId);
        await queryClient.invalidateQueries({ queryKey: ["openTasks", wsId] });
      } catch {
        // Fallback still navigates smoothly
      }
    }
    navigateAwaySafely();
  };

  const toggleMenu = () => setIsMenuOpen((prev) => !prev);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) navigateAwaySafely();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            // Allow nested popovers/inputs to handle Escape cleanly before closing modal
            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) {
              event.preventDefault();
              activeEl.blur();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 focus:outline-none pointer-events-none"
        >
          <Dialog.Title className="sr-only">Task Detail</Dialog.Title>
          <motion.div
            data-testid="task-detail"
            initial={taskModalSpring.initial}
            animate={taskModalSpring.animate}
            exit={taskModalSpring.exit}
            transition={taskModalSpring.transition}
            className="pointer-events-auto flex min-w-0 w-full max-w-[1400px] h-[92vh] flex-col overflow-hidden rounded-xl border border-cu-border bg-cu-page text-cu-text shadow-cu-5"
          >
            <TaskTopMenu
              onClose={navigateAwaySafely}
              onMinimize={() => void minimizeToTray()}
              isMenuOpen={isMenuOpen}
              toggleMenu={toggleMenu}
            />
            <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
              <TaskModal isMenuOpen={isMenuOpen} onToggleMenu={toggleMenu} />
            </div>
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
