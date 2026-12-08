"use client";

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { taskModalSpring } from "@/lib/motion";

export interface CuDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  hideHeader?: boolean;
  align?: "center" | "top";
  contentClassName?: string;
  children: React.ReactNode;
}

export function CuDialog({
  open,
  onOpenChange,
  title,
  description,
  hideHeader = false,
  align = "center",
  contentClassName = "max-w-md",
  children,
}: CuDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
        <div
          className={`fixed inset-0 z-50 flex justify-center p-3 sm:p-4 pointer-events-none ${
            align === "top" ? "items-start sm:pt-16" : "items-center"
          }`}
        >
          <Dialog.Content
            asChild
            aria-describedby={description ? undefined : undefined}
          >
            <motion.div
              initial={taskModalSpring.initial}
              animate={taskModalSpring.animate}
              exit={taskModalSpring.exit}
              transition={taskModalSpring.transition}
              className={`pointer-events-auto relative flex max-h-[85vh] w-full flex-col overflow-hidden rounded-[12px] border border-cu-border bg-cu-elevated text-cu-text shadow-cu-5 focus:outline-none ${contentClassName}`}
            >
              {hideHeader ? (
                <Dialog.Title className="sr-only">
                  {title || "Dialog"}
                </Dialog.Title>
              ) : (
                <div className="flex items-center justify-between gap-3 border-b border-cu-border px-4 py-3">
                  <div className="min-w-0">
                    <Dialog.Title className="truncate text-[14px] font-semibold text-cu-text">
                      {title || "Dialog"}
                    </Dialog.Title>
                    {description ? (
                      <Dialog.Description className="mt-0.5 text-[12px] text-cu-text-secondary">
                        {description}
                      </Dialog.Description>
                    ) : null}
                  </div>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      aria-label="Close dialog"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-hover hover:text-cu-text transition-colors"
                    >
                      <X className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </Dialog.Close>
                </div>
              )}
              {children}
            </motion.div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
