"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Kanban,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Plus,
  Sparkles,
} from "lucide-react";
import WidgetHeader from "../../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../../_components/ShellStates/ShellBreadcrumbs";
import { PermissionDeniedState } from "../../../_components/ShellStates/PermissionDeniedState";
import { ClickAppsPanel } from "../../../_components/Suite/ClickAppsPanel";
import {
  ContainerTasksViews,
  type ContainerTaskItem,
  type ContainerViewMode,
} from "../../../_components/Views/ContainerTasksViews";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useInvalidateHierarchy } from "@/hooks/useWorkspaceHierarchy";
import { createClient } from "@/lib/supabase/client";
import { createDoc, listDocs } from "@/lib/supabase/docs";
import { createFolder, createListInHierarchy } from "@/lib/supabase/hierarchy";

const COLOR_MAP: Record<string, string> = {
  "indigo-500": "#6366f1",
  "blue-500": "#3b82f6",
  "emerald-600": "#059669",
  "amber-500": "#f59e0b",
  "rose-500": "#f43f5e",
  "purple-500": "#a855f7",
  "teal-500": "#14b8a6",
  "slate-500": "#64748b",
};

type SpaceTab = "overview" | ContainerViewMode;

export default function SpaceOverviewPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const invalidateHierarchy = useInvalidateHierarchy();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  // Route folder is [workspaceId] by legacy naming, representing the Space ID
  const spaceId = typeof params?.workspaceId === "string" ? params.workspaceId : "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);

  const [activeTab, setActiveTab] = useState<SpaceTab>("overview");
  const [newListName, setNewListName] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingList, setCreatingList] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [creatingDoc, setCreatingDoc] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [error, setError] = useState("");

  const spaceQuery = useQuery({
    queryKey: ["spaceOverview", spaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: space, error: spaceErr } = await supabase
        .from("spaces")
        .select("*")
        .eq("id", spaceId)
        .maybeSingle();
      if (spaceErr) throw new Error(spaceErr.message);
      if (!space) return null;

      const [{ data: folders }, { data: lists }] = await Promise.all([
        supabase
          .from("folders")
          .select("id, name, color, is_private, parent_folder_id")
          .eq("space_id", spaceId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position", { ascending: true }),
        supabase
          .from("lists")
          .select("id, name, folder_id, is_private, priority, info")
          .eq("space_id", spaceId)
          .eq("is_personal", false)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position", { ascending: true }),
      ]);

      const listRows = lists ?? [];
      const listIds = listRows.map((l) => String(l.id));
      const listNameById = new Map(listRows.map((l) => [String(l.id), String(l.name)]));

      let tasks: ContainerTaskItem[] = [];
      if (listIds.length > 0) {
        const [{ data: primaryTasks }, { data: timlLinks }] = await Promise.all([
          supabase
            .from("tasks")
            .select("id, custom_id, list_id, task_name, status, priority, due_date, task_type")
            .in("list_id", listIds)
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("updated_at", { ascending: false }),
          supabase
            .from("task_lists")
            .select("task_id, list_id")
            .in("list_id", listIds),
        ]);

        const linkedMap = new Map<string, string[]>();
        for (const link of timlLinks ?? []) {
          const tid = String(link.task_id);
          const lid = String(link.list_id);
          const arr = linkedMap.get(tid) ?? [];
          if (!arr.includes(lid)) arr.push(lid);
          linkedMap.set(tid, arr);
        }

        const primaryIds = new Set((primaryTasks ?? []).map((t) => String(t.id)));
        const extraTaskIds = Array.from(linkedMap.keys()).filter((tid) => !primaryIds.has(tid));
        let extraTasks: typeof primaryTasks = [];
        if (extraTaskIds.length > 0) {
          const { data: extraRows } = await supabase
            .from("tasks")
            .select("id, custom_id, list_id, task_name, status, priority, due_date, task_type")
            .in("id", extraTaskIds)
            .is("deleted_at", null)
            .is("archived_at", null);
          extraTasks = extraRows ?? [];
        }

        tasks = [...(primaryTasks ?? []), ...(extraTasks ?? [])].map((t) => {
          const id = String(t.id);
          const listId = String(t.list_id);
          const linked = linkedMap.get(id) ?? [listId];
          if (!linked.includes(listId)) linked.unshift(listId);
          return {
            id,
            customId: t.custom_id ? String(t.custom_id) : null,
            listId,
            listName: listNameById.get(listId) ?? "List",
            taskName: String(t.task_name),
            status: String(t.status),
            priority: String(t.priority ?? ""),
            dueDate: t.due_date ? String(t.due_date) : null,
            taskType: t.task_type ? String(t.task_type) : "task",
            linkedListIds: linked,
          };
        });
      }

      return {
        space: {
          id: String(space.id),
          name: String(space.name),
          description: space.description ? String(space.description) : "",
          isPrivate: Boolean(space.is_private),
          color: COLOR_MAP[String(space.icon_active_color ?? "indigo-500")] ?? "#6366f1",
        },
        folders: (folders ?? []).map((f) => ({
          id: String(f.id),
          name: String(f.name),
          parentFolderId: f.parent_folder_id ? String(f.parent_folder_id) : null,
          color: COLOR_MAP[String(f.color ?? "indigo-500")] ?? "#6366f1",
          isPrivate: Boolean(f.is_private),
        })),
        lists: listRows.map((l) => ({
          id: String(l.id),
          name: String(l.name),
          folderId: l.folder_id ? String(l.folder_id) : null,
          isPrivate: Boolean(l.is_private),
          info: l.info ? String(l.info) : "",
        })),
        tasks,
      };
    },
    enabled: Boolean(spaceId),
  });

  const docsQuery = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const listNameById = useMemo(
    () => new Map((spaceQuery.data?.lists ?? []).map((l) => [l.id, l.name])),
    [spaceQuery.data?.lists]
  );

  if (spaceQuery.isLoading) {
    return (
      <div className="flex flex-1 flex-col bg-cu-page p-6 space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-cu-surface" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl bg-cu-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (!spaceQuery.data) {
    return (
      <PermissionDeniedState
        title="Space unavailable"
        description="This space does not exist or you do not have access to view it."
        backHref={workspaceId ? `/${workspaceId}/home` : "/"}
      />
    );
  }

  const { space, folders, lists, tasks } = spaceQuery.data;
  const todoCount = tasks.filter((t) => t.status === "todo").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const doneCount = tasks.filter((t) => t.status === "completed").length;
  const totalTasks = tasks.length;

  const allDocs = (docsQuery.data ?? []).filter((d) => !d.isTemplate);
  const spaceDocs = allDocs.filter((d) => d.spaceId === space.id);
  const shownDocs = spaceDocs.length > 0 ? spaceDocs : allDocs.slice(0, 6);

  const refreshSpace = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["spaceOverview", spaceId] }),
      invalidateHierarchy(workspaceId),
    ]);
  };

  const handleSaveDescription = async () => {
    setEditingDesc(false);
    const supabase = createClient();
    const { error: err } = await supabase
      .from("spaces")
      .update({ description: descDraft.trim() })
      .eq("id", space.id);
    if (err) {
      setError(err.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["spaceOverview", spaceId] });
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    setError("");
    try {
      const created = await createFolder({
        spaceId: space.id,
        name: newFolderName.trim(),
      });
      setNewFolderName("");
      await refreshSpace();
      router.push(`/${workspaceId}/f/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create folder.");
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    setCreatingList(true);
    setError("");
    try {
      const created = await createListInHierarchy({ spaceId: space.id, name: newListName.trim() });
      setNewListName("");
      await refreshSpace();
      router.push(`/${workspaceId}/l/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create list.");
    } finally {
      setCreatingList(false);
    }
  };

  const handleCreateSpaceDoc = async () => {
    setCreatingDoc(true);
    setError("");
    try {
      const created = await createDoc(workspaceId, `${space.name} Notes`, "doc", { spaceId: space.id });
      await queryClient.invalidateQueries({ queryKey: ["docs", workspaceId] });
      router.push(`/${workspaceId}/docs/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create doc.");
    } finally {
      setCreatingDoc(false);
    }
  };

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
            { label: space.name },
          ]}
        />
        <span className="shrink-0 rounded-md bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
          Space · {totalTasks} tasks
        </span>
      </WidgetHeader>

      {/* Unified 40px Space View Bar */}
      <div
        data-testid="unified-view-bar"
        className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-4 overflow-x-auto"
      >
        <div className="flex items-center gap-1">
          {(
            [
              ["overview", LayoutGrid, "Overview"],
              ["list", ListIcon, "List"],
              ["board", Kanban, "Board"],
              ["calendar", CalendarIcon, "Calendar"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`space-tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                activeTab === id
                  ? "text-cu-accent-text"
                  : "text-cu-text-secondary hover:text-cu-text"
              }`}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{label}</span>
              {activeTab === id && (
                <span className="absolute bottom-0 left-1 right-1 h-0.5 rounded-full bg-cu-accent" />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
        {/* Space Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-cu-border bg-cu-surface p-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-cu-1"
              style={{ backgroundColor: space.color }}
            >
              {space.name.trim().charAt(0).toUpperCase() || "S"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-cu-text">{space.name}</h1>
                {space.isPrivate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <Lock className="h-3 w-3" /> Private Space
                  </span>
                )}
              </div>

              {editingDesc ? (
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    autoFocus
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    onBlur={() => void handleSaveDescription()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleSaveDescription();
                      if (e.key === "Escape") setEditingDesc(false);
                    }}
                    placeholder="Add a description for this space..."
                    className="h-7 w-full max-w-md rounded-md border border-cu-accent bg-cu-page px-2 text-xs text-cu-text focus:outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDescDraft(space.description);
                    setEditingDesc(true);
                  }}
                  className="mt-0.5 text-left text-xs text-cu-text-secondary hover:text-cu-text"
                >
                  {space.description || "Click to add a space description..."}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleCreateFolder} className="flex items-center gap-1">
              <input
                data-testid="space-new-folder-input"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder..."
                className="h-7 w-32 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <button
                type="submit"
                data-testid="space-new-folder-submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover disabled:opacity-50"
              >
                <FolderPlus className="h-3.5 w-3.5 text-cu-accent" />
                <span>Add Folder</span>
              </button>
            </form>

            <form onSubmit={handleCreateList} className="flex items-center gap-1">
              <input
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="New list..."
                className="h-7 w-32 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingList || !newListName.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add List</span>
              </button>
            </form>

            <button
              type="button"
              disabled={creatingDoc}
              onClick={() => void handleCreateSpaceDoc()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5 text-cu-accent" />
              <span>{creatingDoc ? "Creating..." : "+ Space Doc"}</span>
            </button>
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        {activeTab !== "overview" ? (
          <ContainerTasksViews
            tasks={tasks}
            view={activeTab}
            showSwitcher={false}
            defaultListId={lists[0]?.id}
            onTasksChanged={() => void refreshSpace()}
            listNameById={listNameById}
            emptyLabel="No tasks in this space yet. Add a list or create a task above."
          />
        ) : (
          <>
            <ClickAppsPanel spaceId={space.id} />

            {/* Status Breakdown Card */}
            <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-cu-text">Task Status Breakdown</h2>
                <span className="text-xs text-cu-text-muted">{totalTasks} total tasks</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-cu-surface">
                {totalTasks > 0 ? (
                  <>
                    <div
                      style={{ width: `${(doneCount / totalTasks) * 100}%` }}
                      className="bg-[#16a34a]"
                      title={`Completed: ${doneCount}`}
                    />
                    <div
                      style={{ width: `${(inProgressCount / totalTasks) * 100}%` }}
                      className="bg-[#1090e0]"
                      title={`In Progress: ${inProgressCount}`}
                    />
                    <div
                      style={{ width: `${(todoCount / totalTasks) * 100}%` }}
                      className="bg-[#87909e]"
                      title={`To do: ${todoCount}`}
                    />
                  </>
                ) : (
                  <div className="w-full bg-cu-border" />
                )}
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-cu-text-secondary">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#87909e]" /> To do: {todoCount}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1090e0]" /> In Progress: {inProgressCount}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#16a34a]" /> Completed: {doneCount}
                </span>
              </div>
            </section>

            {/* Folders & Lists Directory */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-cu-text">Folders & Lists</h2>
                  <span className="text-xs text-cu-text-muted">
                    {folders.length} folders · {lists.length} lists
                  </span>
                </div>

                {folders.length === 0 && lists.length === 0 ? (
                  <p className="text-xs text-cu-text-muted">No folders or lists in this space yet.</p>
                ) : (
                  <div className="space-y-2">
                    {folders.map((folder) => {
                      const childLists = lists.filter((l) => l.folderId === folder.id);
                      return (
                        <div
                          key={folder.id}
                          className="rounded-lg border border-cu-border bg-cu-surface p-2.5 space-y-1.5"
                        >
                          <Link
                            href={`/${workspaceId}/f/${folder.id}`}
                            className="flex items-center justify-between gap-2 text-xs font-semibold text-cu-text hover:text-cu-accent-text"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <FolderIcon className="h-3.5 w-3.5 shrink-0" style={{ color: folder.color }} />
                              <span className="truncate">{folder.name}</span>
                              {folder.isPrivate && <Lock className="h-3 w-3 text-cu-text-muted" />}
                            </span>
                            <span className="text-[11px] font-normal text-cu-text-muted">
                              Open Folder →
                            </span>
                          </Link>
                          <div className="space-y-1 pl-4">
                            {childLists.length === 0 ? (
                              <p className="text-[11px] text-cu-text-muted">Empty folder</p>
                            ) : (
                              childLists.map((list) => (
                                <Link
                                  key={list.id}
                                  href={`/${workspaceId}/l/${list.id}`}
                                  className="flex items-center justify-between rounded-md px-2 py-1 text-xs text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                                >
                                  <span className="flex items-center gap-1.5">
                                    <ListIcon className="h-3 w-3" />
                                    {list.name}
                                  </span>
                                  <span className="text-[11px] text-cu-text-muted">
                                    {tasks.filter((t) => t.listId === list.id).length} tasks
                                  </span>
                                </Link>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {lists
                      .filter((l) => !l.folderId)
                      .map((list) => (
                        <Link
                          key={list.id}
                          href={`/${workspaceId}/l/${list.id}`}
                          className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs font-medium text-cu-text hover:border-cu-accent/60 hover:bg-cu-hover"
                        >
                          <span className="flex items-center gap-2">
                            <ListIcon className="h-3.5 w-3.5 text-cu-accent" />
                            <span>{list.name}</span>
                            {list.isPrivate && <Lock className="h-3 w-3 text-cu-text-muted" />}
                          </span>
                          <span className="text-[11px] text-cu-text-muted">
                            {tasks.filter((t) => t.listId === list.id).length} tasks
                          </span>
                        </Link>
                      ))}
                  </div>
                )}
              </section>

              {/* Recent Tasks & Space Docs */}
              <div className="space-y-6">
                <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-cu-text">Space Tasks</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("list")}
                      className="text-xs font-medium text-cu-accent-text hover:underline"
                    >
                      View all ({tasks.length})
                    </button>
                  </div>
                  {tasks.length === 0 ? (
                    <p className="text-xs text-cu-text-muted">No tasks in this space yet.</p>
                  ) : (
                    <div className="divide-y divide-cu-border-subtle">
                      {tasks.slice(0, 10).map((task) => (
                        <Link
                          key={task.id}
                          href={`/t/${task.id}`}
                          className="flex items-center justify-between gap-2 py-2 text-xs hover:text-cu-accent-text"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <CheckCircle2
                              className={`h-3.5 w-3.5 shrink-0 ${
                                task.status === "completed"
                                  ? "text-[#16a34a]"
                                  : task.status === "in_progress"
                                    ? "text-[#1090e0]"
                                    : "text-[#87909e]"
                              }`}
                            />
                            <span className="truncate font-medium text-cu-text">{task.taskName}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-cu-text-muted">
                            {task.dueDate ? task.dueDate.slice(0, 10) : task.status.replace("_", " ")}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-cu-text">
                      {spaceDocs.length > 0 ? "Space Docs" : "Workspace Docs"}
                    </h2>
                    <Link href={`/${workspaceId}/docs`} className="text-xs text-cu-accent-text hover:underline">
                      All Docs
                    </Link>
                  </div>
                  {shownDocs.length === 0 ? (
                    <p className="text-xs text-cu-text-muted">
                      No docs linked yet. Click + Space Doc above to create one.
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {shownDocs.map((doc) => (
                        <Link
                          key={doc.id}
                          href={`/${workspaceId}/docs/${doc.id}`}
                          className="flex items-center gap-2 rounded-lg border border-cu-border bg-cu-surface p-2.5 text-xs hover:border-cu-accent/60 hover:bg-cu-hover"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-cu-accent" />
                          <span className="truncate font-medium text-cu-text">{doc.title}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
