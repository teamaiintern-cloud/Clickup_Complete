"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import SidebarContainer from "./_components/SidebarContainer/SidebarContainer";
import TopbarNav from "./_components/TopbarNav/TopbarNav";
import AppRail from "./_components/AppShell/AppRail";
import CustomizeNavModal, { type CustomizeTab } from "./_components/AppShell/CustomizeNavModal";
import { TaskTray } from "./_components/Suite/TaskTray";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useWorkspaceRealtime } from "@/hooks/useWorkspaceRealtime";
import { DEFAULT_NAV } from "@/lib/shell/nav";
import { loadNavLayout, saveNavLayout } from "@/lib/supabase/shell";

function isEditableTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const isSettingsRoute = pathname.includes("/setting");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [peekOpen, setPeekOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customizeTab, setCustomizeTab] = useState<CustomizeTab>("navigation");
  const peekTimerRef = useRef<number | null>(null);
  const chordRef = useRef<{ key: string; at: number } | null>(null);

  const { data: navLayout = DEFAULT_NAV } = useQuery({
    queryKey: ["navLayout", workspaceId],
    queryFn: () => loadNavLayout(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    const onOpenCustomize = (ev: Event) => {
      const detail = (ev as CustomEvent<CustomizeTab | undefined>).detail;
      const valid: CustomizeTab[] = ["navigation", "home", "sections", "themes"];
      setCustomizeTab(detail && valid.includes(detail) ? detail : "navigation");
      setCustomizeOpen(true);
    };
    window.addEventListener("cu:open-customize", onOpenCustomize);
    return () => window.removeEventListener("cu:open-customize", onOpenCustomize);
  }, []);

  useWorkspaceRealtime(workspaceId);

  useEffect(() => {
    const syncViewport = () => {
      if (window.innerWidth < 768) {
        setIsSidebarOpen(false);
        setPeekOpen(false);
      }
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  // Global ClickUp 4.0 keyboard shortcuts (Ctrl/Cmd+\, c, /, g+h/i/d)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "\\") {
        event.preventDefault();
        setIsSidebarOpen((prev) => !prev);
        setPeekOpen(false);
        return;
      }

      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      const key = event.key.toLowerCase();
      const now = Date.now();

      // Handle second key of "g then ..." chord
      if (chordRef.current && chordRef.current.key === "g" && now - chordRef.current.at < 900) {
        chordRef.current = null;
        if (workspaceId) {
          if (key === "h") {
            event.preventDefault();
            router.push(`/${workspaceId}/home`);
            return;
          }
          if (key === "i") {
            event.preventDefault();
            router.push(`/${workspaceId}/inbox`);
            return;
          }
          if (key === "d") {
            event.preventDefault();
            router.push(`/${workspaceId}/docs`);
            return;
          }
        }
      }

      if (key === "g") {
        chordRef.current = { key: "g", at: now };
        return;
      }

      if (key === "c") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Task" }));
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("cu:open-search"));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, workspaceId]);

  const closeSidebarOnMobile = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
    setPeekOpen(false);
  };

  const handlePeekEnter = () => {
    if (isSidebarOpen || isSettingsRoute) return;
    if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    setPeekOpen(true);
  };

  const handlePeekLeave = () => {
    if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    peekTimerRef.current = window.setTimeout(() => setPeekOpen(false), 160);
  };

  useEffect(() => {
    return () => {
      if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    };
  }, []);

  return (
    <div
      data-testid="app-shell"
      className="flex h-screen w-full flex-col overflow-hidden bg-cu-page text-cu-text"
    >
      {/* Full-width 40px ClickUp 4.0 Global Topbar */}
      <TopbarNav
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => {
          setIsSidebarOpen((prev) => !prev);
          setPeekOpen(false);
        }}
      />

      {/* Converged Body: 64px Global Rail + 256px Contextual Sidebar + Main */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <AppRail
          onHoverPeekStart={handlePeekEnter}
          onHoverPeekEnd={handlePeekLeave}
        />

        {!isSettingsRoute && (
          <SidebarContainer
            isOpen={isSidebarOpen}
            peekOpen={!isSidebarOpen && peekOpen}
            onPeekEnter={handlePeekEnter}
            onPeekLeave={handlePeekLeave}
            onClose={() => {
              setIsSidebarOpen(false);
              setPeekOpen(false);
            }}
            onNavigate={closeSidebarOnMobile}
          />
        )}

        <main
          key={pathname}
          className="cu-page-fade flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-cu-page"
        >
          {children}
        </main>
      </div>

      {/* Bottom-docked spring TaskTray */}
      <TaskTray workspaceId={workspaceId} />

      {/* Global ClickUp 4.0 Customize Navigation / Home / Sections / Themes Modal */}
      {customizeOpen && workspaceId ? (
        <CustomizeNavModal
          open={customizeOpen}
          initialTab={customizeTab}
          layout={navLayout}
          onClose={() => setCustomizeOpen(false)}
          onSave={async (next) => {
            const saved = await saveNavLayout(workspaceId, next);
            queryClient.setQueryData(["navLayout", workspaceId], saved);
            queryClient.invalidateQueries({ queryKey: ["navLayout", workspaceId] });
          }}
        />
      ) : null}
    </div>
  );
}
