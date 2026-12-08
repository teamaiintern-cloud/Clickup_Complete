"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

/**
 * Centralized workspace-scoped Realtime listener.
 * Subscribes to core collaborative tables (tasks, lists, folders, spaces, inbox_items)
 * and invalidates matching TanStack Query caches with proper auth + unmount cleanup.
 */
export function useWorkspaceRealtime(workspaceId?: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const refreshTasks = () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["assignedToMe", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["homeTasks"] });
    };

    const refreshHierarchy = () => {
      queryClient.invalidateQueries({ queryKey: ["hierarchy", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["spaces"] });
      queryClient.invalidateQueries({ queryKey: ["lists"] });
    };

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session?.access_token) {
        supabase.realtime.setAuth(data.session.access_token);
      }
      if (!active) return;

      channel = supabase
        .channel(`ws:${workspaceId}:core`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks" },
          refreshTasks
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "subtasks" },
          refreshTasks
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "lists" },
          refreshHierarchy
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "folders" },
          refreshHierarchy
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "spaces",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          refreshHierarchy
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "inbox_items",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          () => {
            queryClient.invalidateQueries({ queryKey: ["inbox", workspaceId] });
          }
        )
        .subscribe();
    })();

    return () => {
      active = false;
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [workspaceId, queryClient]);
}
