"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar as CalendarIcon, Kanban, List as ListIcon, Search } from "lucide-react";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import {
  ContainerTasksViews,
  type ContainerTaskItem,
  type ContainerViewMode,
} from "../../_components/Views/ContainerTasksViews";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import { createClient } from "@/lib/supabase/client";

export default function AllTasksPage() {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { data: hierarchy } = useWorkspaceHierarchy(workspaceId);

  const [view, setView] = useState<ContainerViewMode>("list");
  const [spaceFilter, setSpaceFilter] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [search, setSearch] = useState("");

  const tasksQuery = useQuery({
    queryKey: ["allWorkspaceTasksRollup", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id, custom_id, list_id, task_name, status, priority, due_date, task_type, lists!tasks_list_id_fkey!inner(id, name, folder_id, space_id, is_personal, spaces!inner(id, name, workspace_id))"
        )
        .eq("lists.spaces.workspace_id", workspaceId)
        .eq("lists.is_personal", false)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("updated_at", { ascending: false });
      if (error) throw new Error(error.message);

      return (data ?? []).map((row) => {
        const listObj = Array.isArray(row.lists) ? row.lists[0] : row.lists;
        const spaceObj =
          listObj && "spaces" in listObj
            ? Array.isArray(listObj.spaces)
              ? listObj.spaces[0]
              : listObj.spaces
            : null;
        return {
          id: String(row.id),
          customId: row.custom_id ? String(row.custom_id) : null,
          listId: String(row.list_id),
          listName: listObj?.name ? String(listObj.name) : "List",
          spaceId: listObj?.space_id ? String(listObj.space_id) : "",
          folderId: listObj?.folder_id ? String(listObj.folder_id) : "",
          spaceName: spaceObj?.name ? String(spaceObj.name) : "Space",
          taskName: String(row.task_name),
          status: String(row.status),
          priority: String(row.priority ?? ""),
          dueDate: row.due_date ? String(row.due_date) : null,
          taskType: row.task_type ? String(row.task_type) : "task",
        };
      });
    },
    enabled: Boolean(workspaceId),
  });

  const spaces = hierarchy?.spaces ?? [];
  const folders = useMemo(
    () =>
      (hierarchy?.folders ?? []).filter((f) => !spaceFilter || f.spaceId === spaceFilter),
    [hierarchy?.folders, spaceFilter]
  );

  const filteredTasks = useMemo<ContainerTaskItem[]>(() => {
    const q = search.trim().toLowerCase();
    return (tasksQuery.data ?? []).filter((t) => {
      if (spaceFilter && t.spaceId !== spaceFilter) return false;
      if (folderFilter && t.folderId !== folderFilter) return false;
      if (q && !t.taskName.toLowerCase().includes(q) && !(t.customId ?? "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [tasksQuery.data, spaceFilter, folderFilter, search]);

  return (
    <div className="flex flex-1 flex-col min-w-0 bg-cu-page text-cu-text">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "All Tasks" },
          ]}
        />
        <span className="shrink-0 rounded-md bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
          {filteredTasks.length} tasks
        </span>
      </WidgetHeader>

      {/* Unified 40px View Bar */}
      <div
        data-testid="unified-view-bar"
        className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-4 overflow-x-auto"
      >
        <div className="flex items-center gap-1">
          {(
            [
              ["list", ListIcon, "List"],
              ["board", Kanban, "Board"],
              ["calendar", CalendarIcon, "Calendar"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`all-tasks-tab-${id}`}
              onClick={() => setView(id)}
              className={`relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                view === id ? "text-cu-accent-text" : "text-cu-text-secondary hover:text-cu-text"
              }`}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{label}</span>
              {view === id && (
                <span className="absolute bottom-0 left-1 right-1 h-0.5 rounded-full bg-cu-accent" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Space / Folder Rollup Filter Bar */}
      <div
        data-testid="view-toolbar"
        className="flex flex-wrap items-center gap-2 border-b border-cu-border bg-cu-surface px-4 py-2"
      >
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-cu-text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all tasks..."
            className="h-7 w-44 rounded-md border border-cu-border bg-cu-page pl-7 pr-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by space"
          value={spaceFilter}
          onChange={(e) => {
            setSpaceFilter(e.target.value);
            setFolderFilter("");
          }}
          className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
        >
          <option value="">All Spaces ({spaces.length})</option>
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by folder"
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
          className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
        >
          <option value="">All Folders ({folders.length})</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6">
        <ContainerTasksViews
          tasks={filteredTasks}
          view={view}
          showSwitcher={false}
          defaultListId={hierarchy?.lists[0]?.id}
          onTasksChanged={() =>
            void queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup", workspaceId] })
          }
          emptyLabel="No matching tasks across this workspace."
        />
      </div>
    </div>
  );
}
