"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

export default function TaskRealtime({ taskId }: { taskId: string }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!taskId) return;
    const supabase = createClient();
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["taskComments", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskReactions", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskActivity", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskDependencies", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskRelationships", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskFieldValues", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskAttachments", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
    };

    const refreshReactions = () => {
      void queryClient.invalidateQueries({ queryKey: ["taskReactions", taskId] });
    };

    const refreshTask = () => {
      void queryClient.invalidateQueries({ queryKey: ["task", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["subtasks", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskChrome", taskId] });
      refresh();
    };

    const refreshSchema = () => {
      void queryClient.invalidateQueries({ queryKey: ["customTaskTypes"] });
      void queryClient.invalidateQueries({ queryKey: ["taskFields"] });
      void queryClient.invalidateQueries({ queryKey: ["taskFieldValues", taskId] });
    };

    const refreshProofing = () => {
      void queryClient.invalidateQueries({ queryKey: ["taskAnnotations", taskId] });
      void queryClient.invalidateQueries({ queryKey: ["taskAttachments", taskId] });
    };

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session?.access_token) {
        await supabase.realtime.setAuth(data.session.access_token);
      }
      if (!active) return;
      channel = supabase
        .channel(`task-collab-${taskId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "comments", filter: `task_id=eq.${taskId}` },
          refresh
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "task_activity", filter: `task_id=eq.${taskId}` },
          refresh
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "task_dependencies",
            filter: `source_task_id=eq.${taskId}`,
          },
          refresh
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "task_dependencies",
            filter: `target_task_id=eq.${taskId}`,
          },
          refresh
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "task_relationships",
            filter: `source_task_id=eq.${taskId}`,
          },
          refresh
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "task_relationships",
            filter: `target_task_id=eq.${taskId}`,
          },
          refresh
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "custom_field_values",
            filter: `task_id=eq.${taskId}`,
          },
          refresh
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "custom_field_definitions" },
          refreshSchema
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "custom_task_types" },
          refreshSchema
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "attachments", filter: `task_id=eq.${taskId}` },
          refreshProofing
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "proofing_annotations" },
          refreshProofing
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks", filter: `id=eq.${taskId}` },
          refreshTask
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "subtasks", filter: `task_id=eq.${taskId}` },
          refreshTask
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "comment_reactions" },
          refreshReactions
        )
        .subscribe((status) => {
          if (!active) return;
          queryClient.setQueryData(
            ["taskLive", taskId],
            status === "SUBSCRIBED" ? "live" : status.toLowerCase()
          );
        });
    })();

    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [queryClient, taskId]);

  return null;
}
