"use client";

import { Minimize2, PanelRightClose, PanelRightOpen } from "lucide-react";
import Breadcrumbs from "./TaskTopMenu/Breadcrumbs";
import CreatedAtInfo from "./TaskTopMenu/CreatedAtInfo";
import ShareButton from "./TaskTopMenu/ShareButton";
import { CloseButton } from "./TaskTopMenu/CloseButton";

export default function TaskTopMenu({
  onClose,
  onMinimize,
  isMenuOpen = true,
  toggleMenu,
}: {
  onClose: () => void;
  onMinimize?: () => void;
  isMenuOpen?: boolean;
  toggleMenu: () => void;
}) {
  return (
    <div className="flex h-11 w-full shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-3 text-cu-text">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <button
          type="button"
          data-testid="task-sidebar-toggle"
          aria-label={isMenuOpen ? "Hide right sidebar" : "Show right sidebar"}
          title={isMenuOpen ? "Hide right sidebar" : "Show right sidebar"}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors ${
            isMenuOpen
              ? "border-cu-accent/40 bg-cu-accent-soft text-cu-accent-text"
              : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
          }`}
          onClick={toggleMenu}
        >
          {isMenuOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>

        <div className="min-w-0 flex-1 overflow-hidden">
          <Breadcrumbs />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden md:flex items-center">
          <CreatedAtInfo />
        </div>
        <ShareButton />
        {onMinimize && (
          <button
            type="button"
            data-testid="task-minimize-tray"
            aria-label="Minimize to Task Tray"
            title="Minimize to Task Tray"
            onClick={onMinimize}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text transition-colors"
          >
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
        <div className="mx-0.5 h-5 w-px bg-cu-border" />
        <CloseButton closeEvent={onClose} />
      </div>
    </div>
  );
}
