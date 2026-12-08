"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  applyListTemplate,
  applyTaskTemplate,
  listListTemplates,
  listTaskTemplates,
  saveListTemplate,
  saveTaskTemplate,
} from "@/lib/supabase/suite";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function TemplatesPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [taskName, setTaskName] = useState("");
  const [listName, setListName] = useState("");
  const [error, setError] = useState("");
  const tasks = useQuery({ queryKey: ["taskTemplates", workspaceId], queryFn: () => listTaskTemplates(workspaceId), enabled: Boolean(workspaceId) });
  const lists = useQuery({ queryKey: ["listTemplates", workspaceId], queryFn: () => listListTemplates(workspaceId), enabled: Boolean(workspaceId) });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["taskTemplates", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: ["listTemplates", workspaceId] });
  };

  return (
    <HubFrame title="Templates" subtitle="Save a task template or a list template, then apply it." error={error}>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className={fieldClass} value={taskName} onChange={(event) => setTaskName(event.target.value)} placeholder="Task template" aria-label="Task template" />
        <PrimaryButton onClick={() => void saveTaskTemplate(workspaceId, taskName || "Task template", { task_name: taskName || "Task template", details: "" }).then(refresh).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save."))}>Save task template</PrimaryButton>
        <input className={fieldClass} value={listName} onChange={(event) => setListName(event.target.value)} placeholder="List template" aria-label="List template" />
        <PrimaryButton onClick={() => void saveListTemplate(workspaceId, listName || "List template", { name: listName || "List template", tasks: ["First task", "Second task"] }).then(refresh).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save."))}>Save list template</PrimaryButton>
      </div>
      {(tasks.data ?? []).length + (lists.data ?? []).length === 0 ? (
        <EmptyCreate title="No templates" body="Save a task or list template to reuse it." label="Save task template" onClick={() => void saveTaskTemplate(workspaceId, "Task template", { task_name: "Task template", details: "" }).then(refresh)} />
      ) : null}
      <ul className="space-y-2">
        {(tasks.data ?? []).map((template) => (
          <li key={template.id} className="flex items-center justify-between rounded-lg border border-cu-border px-3 py-2 text-sm">
            <span>Task · {template.name}</span>
            <button type="button" className="text-xs" onClick={() => void applyTaskTemplate(workspaceId, template.payload).then((task) => router.push(`/t/${task.id}`)).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not apply."))}>Apply</button>
          </li>
        ))}
        {(lists.data ?? []).map((template) => (
          <li key={template.id} className="flex items-center justify-between rounded-lg border border-cu-border px-3 py-2 text-sm">
            <span>List · {template.name}</span>
            <button type="button" className="text-xs" onClick={() => void applyListTemplate(workspaceId, template.payload).then((list) => router.push(`/${workspaceId}/l/${list.listId}`)).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not apply."))}>Apply</button>
          </li>
        ))}
      </ul>
    </HubFrame>
  );
}
