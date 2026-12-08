import { useState, useEffect, useCallback, useMemo } from "react";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useParams } from "next/navigation";
import { Workspace } from "@/app/server-actions/types";
import { useGetWorkspacesForUser } from "@/hooks/useGetWorkspacesForUser";
import { useUser } from "@/context/DataProvider/UserDataProvider";
import { useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";

const DEFAULT_SIDEBAR_WIDTH = 256;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 360;
const STORAGE_KEY = "cu_sidebar_width";

export function useSidebar(onCollapse?: () => void) {
  const [modalState, setModalState] = useState("none");
  const [width, setWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const [userInitial, setUserInitial] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { userData } = useUserProfile();
  const { userId } = useUser();
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY));
      if (
        Number.isFinite(saved) &&
        saved >= MIN_SIDEBAR_WIDTH &&
        saved <= MAX_SIDEBAR_WIDTH
      ) {
        setWidth(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const {
    data: userWorkspaces,
    isLoading: isLoadingUserWorkspaces,
    isRefetching: isRefetchingUserWorkspaces,
  } = useGetWorkspacesForUser(userId);
  const {
    data: currentWorkspace,
    isLoading: isLoadingCurrentWorkspace,
    isRefetching: isRefetchingCurrentWorkspace,
  } = useGetWorkspaceById(workspaceId as Workspace["id"]);

  const queryClient = useQueryClient();

  useEffect(() => {
    if (workspaceId) {
      queryClient.invalidateQueries({ queryKey: ["userWorkspaces"] });
    }
  }, [workspaceId, queryClient]);

  const isLoading =
    isLoadingCurrentWorkspace ||
    isLoadingUserWorkspaces ||
    isRefetchingCurrentWorkspace ||
    isRefetchingUserWorkspaces;

  const workspacesToSwitch = userWorkspaces?.filter(
    (singleWorkspace) => singleWorkspace.id !== currentWorkspace?.id
  );

  const openModal = () => setIsModalOpen(true);
  const closeModal = () => setIsModalOpen(false);

  const fetchUserInitial = useCallback(() => {
    const userName = userData?.signUpFullName || "";
    const firstLetter = userName.trim().charAt(0).toUpperCase() || "U";
    setUserInitial(firstLetter);
  }, [userData]);

  useEffect(() => {
    if (userData) {
      fetchUserInitial();
    }
  }, [userData, fetchUserInitial]);

  const toggleModal = (modal: "none" | "menuFavorite" | "menuSpace") => {
    setModalState(modalState === modal ? "none" : modal);
  };

  const resetWidth = useCallback(() => {
    setWidth(DEFAULT_SIDEBAR_WIDTH);
    try {
      localStorage.setItem(STORAGE_KEY, String(DEFAULT_SIDEBAR_WIDTH));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (isResizing) {
        const nextWidth = e.clientX - 64;
        if (nextWidth < 150) {
          setIsResizing(false);
          onCollapse?.();
        } else {
          const clamped = Math.min(Math.max(nextWidth, MIN_SIDEBAR_WIDTH), MAX_SIDEBAR_WIDTH);
          setWidth(clamped);
          try {
            localStorage.setItem(STORAGE_KEY, String(clamped));
          } catch {
            // Ignore storage errors
          }
        }
      }
    },
    [isResizing, onCollapse]
  );

  const handleMouseUp = useCallback(() => {
    setIsResizing(false);
  }, []);

  const handleMouseDown = useCallback(() => {
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (isResizing) {
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    } else {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    }

    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, handleMouseMove, handleMouseUp]);

  const shrinkSidebar = useCallback(() => {
    onCollapse?.();
  }, [onCollapse]);

  return useMemo(
    () => ({
      isLoading,
      currentWorkspace,
      workspacesToSwitch,
      modalState,
      width,
      isResizing,
      userInitial,
      isModalOpen,
      openModal,
      closeModal,
      toggleModal,
      handleMouseDown,
      resetWidth,
      shrinkSidebar,
    }),
    [
      currentWorkspace,
      isLoading,
      isModalOpen,
      isResizing,
      modalState,
      userInitial,
      workspacesToSwitch,
      width,
      handleMouseDown,
      resetWidth,
      shrinkSidebar,
    ]
  );
}
