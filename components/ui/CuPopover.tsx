"use client";

import React from "react";
import * as Popover from "@radix-ui/react-popover";
import { motion } from "motion/react";
import { popoverSpring } from "@/lib/motion";

export interface CuPopoverProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger: React.ReactNode;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  portal?: boolean;
  contentClassName?: string;
  children: React.ReactNode;
}

export function CuPopover({
  open,
  onOpenChange,
  trigger,
  align = "start",
  side = "bottom",
  sideOffset = 6,
  portal = true,
  contentClassName = "w-56 p-1.5",
  children,
}: CuPopoverProps) {
  const content = (
    <Popover.Content
      align={align}
      side={side}
      sideOffset={sideOffset}
      collisionPadding={8}
      asChild
    >
      <motion.div
        initial={popoverSpring.initial}
        animate={popoverSpring.animate}
        exit={popoverSpring.exit}
        transition={popoverSpring.transition}
        className={`z-[60] rounded-[10px] border border-cu-border bg-cu-elevated text-cu-text shadow-cu-4 focus:outline-none ${contentClassName}`}
      >
        {children}
      </motion.div>
    </Popover.Content>
  );

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      {portal ? <Popover.Portal>{content}</Popover.Portal> : content}
    </Popover.Root>
  );
}
