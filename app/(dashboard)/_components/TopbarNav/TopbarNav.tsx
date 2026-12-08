"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import Logo from "../../../img/logo.svg";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useTheme } from "@/context/ThemeProvider/ThemeProvider";
import SearchBar from "./components/SearchBar/SearchBar";
import TaskBar from "./components/TaskBar/TaskBar";
import UserProfilBar from "./components/UserProfilBar/UserProfilBar";
import ItemBar from "./components/ItemBar/ItemBar";
import WorkspaceSwitcher from "./components/WorkspaceSwitcher";
import { HeaderTimer } from "../Suite/HeaderTimer";
import { ShortcutsModal } from "../Suite/ShortcutsModal";
import { FloatingNotepadDock } from "../Suite/FloatingNotepadDock";
import { FloatingRemindersDock } from "../Suite/FloatingRemindersDock";

interface TopbarNavProps {
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export default function TopbarNav({
  isSidebarOpen = true,
  onToggleSidebar,
}: TopbarNavProps) {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { mode, toggleMode } = useTheme();

  return (
    <header
      data-testid="topbar-nav"
      className="z-40 flex h-10 w-full shrink-0 items-center justify-between gap-2 border-b border-cu-topbar-border bg-cu-topbar px-2.5 sm:px-3 select-none"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {onToggleSidebar ? (
          <button
            type="button"
            data-testid="sidebar-toggle"
            onClick={onToggleSidebar}
            aria-label="Toggle sidebar"
            title="Toggle sidebar (Ctrl+\)"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text transition-colors"
          >
            {isSidebarOpen ? (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        ) : null}

        <Link
          href={workspaceId ? `/${workspaceId}/home` : "/"}
          prefetch={Boolean(workspaceId)}
          aria-label="ClickUp Home"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-cu-topbar-pill-hover transition-colors"
        >
          <Image src={Logo} alt="ClickUp Logo" height={16} />
        </Link>

        <WorkspaceSwitcher />
      </div>

      <SearchBar />

      <div className="flex shrink-0 items-center justify-end gap-1">
        <ItemBar />
        <HeaderTimer workspaceId={workspaceId} />
        <div className="hidden items-center gap-0.5 md:flex">
          <FloatingRemindersDock workspaceId={workspaceId} />
          <FloatingNotepadDock workspaceId={workspaceId} />
        </div>
        <ShortcutsModal />
        <div className="mx-0.5 hidden h-4 w-px bg-cu-topbar-border sm:block" />
        <TaskBar />
        <button
          type="button"
          data-testid="theme-toggle"
          onClick={toggleMode}
          aria-label={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={mode === "dark" ? "Light mode" : "Dark mode"}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text transition-colors sm:flex"
        >
          {mode === "dark" ? (
            <Sun className="h-4 w-4" strokeWidth={1.75} />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={1.75} />
          )}
        </button>
        <UserProfilBar />
      </div>
    </header>
  );
}
