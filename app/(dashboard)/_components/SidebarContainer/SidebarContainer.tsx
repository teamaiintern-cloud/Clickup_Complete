"use client";

import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import HomePanel from "../AppShell/HomePanel";
import {
  AppCategorySidebar,
  DashboardListSidebar,
  DocListSidebar,
  WhiteboardListSidebar,
} from "../AppShell/RouteSidebars";
import ResizeHandle from "./components/ResizeHandle";
import SidebarModal from "./components/SidebarModal/SidebarModal";
import { useSidebar } from "./components/useSidebar";
import { hoverFlyout } from "@/lib/motion";

interface SidebarContainerProps {
  isOpen: boolean;
  peekOpen?: boolean;
  onPeekEnter?: () => void;
  onPeekLeave?: () => void;
  onClose: () => void;
  onNavigate?: () => void;
}

export default function SidebarContainer({
  isOpen,
  peekOpen = false,
  onPeekEnter,
  onPeekLeave,
  onClose,
  onNavigate,
}: SidebarContainerProps) {
  const {
    width,
    isResizing,
    isModalOpen,
    closeModal,
    handleMouseDown,
    resetWidth,
  } = useSidebar(onClose);
  const pathname = usePathname();
  const handleNavigate = onNavigate ?? onClose;

  const panel = pathname.includes("/docs") ? (
    <DocListSidebar onNavigate={handleNavigate} />
  ) : pathname.includes("/whiteboards") ? (
    <WhiteboardListSidebar onNavigate={handleNavigate} />
  ) : pathname.includes("/dashboards") ? (
    <DashboardListSidebar onNavigate={handleNavigate} />
  ) : pathname.includes("/apps") ? (
    <AppCategorySidebar onNavigate={handleNavigate} />
  ) : (
    <HomePanel width={width} onNavigate={handleNavigate} />
  );

  if (!isOpen) {
    return (
      <>
        <AnimatePresence>
          {peekOpen ? (
            <motion.aside
              data-testid="sidebar-hover-flyout"
              aria-label="Workspace sidebar preview"
              initial={hoverFlyout.initial}
              animate={hoverFlyout.animate}
              exit={hoverFlyout.exit}
              transition={hoverFlyout.transition}
              onMouseEnter={onPeekEnter}
              onMouseLeave={onPeekLeave}
              style={{ width: `${width}px` }}
              className="fixed bottom-2 left-[68px] top-[44px] z-40 hidden flex-col overflow-y-auto rounded-[10px] border border-cu-border bg-cu-sidebar text-cu-text shadow-cu-4 custom-scrollbar md:flex"
            >
              {panel}
            </motion.aside>
          ) : null}
        </AnimatePresence>
        <SidebarModal isModalOpen={isModalOpen} closeModal={closeModal} />
      </>
    );
  }

  return (
    <>
      {/* Mobile backdrop */}
      <div
        className="fixed inset-0 top-10 z-30 bg-black/45 md:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed bottom-0 left-0 top-10 z-40 flex h-[calc(100vh-40px)] shrink-0 items-stretch md:relative md:top-0 md:z-20 md:h-full">
        <aside
          data-testid="workspace-sidebar"
          aria-label="Workspace sidebar"
          style={{ width: `${width}px` }}
          className={`flex h-full max-w-[calc(100vw-32px)] flex-col overflow-y-auto border-r border-cu-border bg-cu-sidebar text-cu-text custom-scrollbar ${
            isResizing ? "" : "transition-[width] duration-200 ease-out"
          }`}
        >
          {panel}
        </aside>

        <div className="hidden md:flex">
          <ResizeHandle
            width={width}
            isResizing={isResizing}
            onMouseDown={handleMouseDown}
            onDoubleClick={resetWidth}
          />
        </div>
      </div>

      <SidebarModal isModalOpen={isModalOpen} closeModal={closeModal} />
    </>
  );
}
