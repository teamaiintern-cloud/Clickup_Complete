import type { Transition, Variants } from "motion/react";

export const CU_EASE = [0.2, 0, 0, 1] as const;
export const CU_SNAPPY_EASE = [0.6, 0, 0.05, 0.95] as const;

export const sidebarSlide: {
  transition: Transition;
  variants: Variants;
} = {
  transition: { duration: 0.2, ease: CU_EASE },
  variants: {
    open: { opacity: 1, x: 0 },
    closed: { opacity: 0, x: -12 },
  },
};

export const hoverFlyout: {
  initial: Record<string, number>;
  animate: Record<string, number>;
  exit: Record<string, number>;
  transition: Transition;
} = {
  initial: { opacity: 0, x: -8, scale: 0.98 },
  animate: { opacity: 1, x: 0, scale: 1 },
  exit: { opacity: 0, x: -6, scale: 0.98 },
  transition: { duration: 0.15, ease: CU_EASE },
};

export const popoverSpring: {
  initial: Record<string, number>;
  animate: Record<string, number>;
  exit: Record<string, number>;
  transition: Transition;
} = {
  initial: { opacity: 0, scale: 0.96, y: 4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.96, y: 4 },
  transition: { duration: 0.12, ease: CU_EASE },
};

export const taskModalSpring: {
  initial: Record<string, number>;
  animate: Record<string, number>;
  exit: Record<string, number>;
  transition: Transition;
} = {
  initial: { opacity: 0, scale: 0.97, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: 8 },
  transition: { type: "spring", stiffness: 420, damping: 34, mass: 0.9 },
};

export const kanbanCardLift: {
  rest: Record<string, number | string>;
  dragging: Record<string, number | string>;
  transition: Transition;
} = {
  rest: { scale: 1, rotate: 0 },
  dragging: { scale: 1.02, rotate: 0.8 },
  transition: { duration: 0.14, ease: CU_EASE },
};

export const checkboxBurst: {
  initial: Record<string, number>;
  checked: Record<string, number | number[]>;
  transition: Transition;
} = {
  initial: { scale: 1 },
  checked: { scale: [0.85, 1.16, 1] },
  transition: { duration: 0.22, ease: CU_EASE },
};

export const traySpring: {
  initial: Record<string, number>;
  animate: Record<string, number>;
  exit: Record<string, number>;
  transition: Transition;
} = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 12 },
  transition: { type: "spring", stiffness: 450, damping: 36 },
};
