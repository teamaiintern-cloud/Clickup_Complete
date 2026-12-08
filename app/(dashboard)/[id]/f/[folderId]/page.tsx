"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar as CalendarIcon,
  Folder as FolderIcon,
  FolderPlus,
  Kanban,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Plus,
} from "lucide-react";
import WidgetHeader from "../../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../../_components/ShellStates/ShellBreadcrumbs";
import { PermissionDeniedState } from "../../../_components/ShellStates/PermissionDeniedState";
import {
  ContainerTasksViews,
  type ContainerTaskItem,
  type ContainerViewMode,
} from "../../../_components/Views/ContainerTasksViews";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useInvalidateHierarchy } from "@/hooks/useWorkspaceHierarchy";
import { createClient } from "@/lib/supabase/client";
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

type FolderTab = "overview" | ContainerViewMode;

export default function FolderViewPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const invalidateHierarchy = useInvalidateHierarchy();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const folderId = typeof params?.folderId === "string" ? params.folderId : "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);

  const [activeTab, setActiveTab] = useState<FolderTab>("list");
  const [subName, setSubName] = useState("");
  const [listName, setListName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const folderQuery = useQuery({
    queryKey: ["folderView", folderId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: folder, error: folderErr } = await supabase
        .from("folders")
        .select("*, spaces(id, name, workspace_id)")
        .eq("id", folderId)
        .is("deleted_at", null)
        .maybeSingle();
      if (folderErr) throw new Error(folderErr.message);
      if (!folder) return null;

      const spaceObj = Array.isArray(folder.spaces) ? folder.spaces[0] : folder.spaces;
      const spaceId = String(folder.space_id);
      const spaceName = spaceObj?.name ? String(spaceObj.name) : "Space";

      // Load all folders & lists in this space to compute ancestor trail and recursive descendants
      const [{ data: allFolders }, { data: allLists }] = await Promise.all([
        supabase
          .from("folders")
          .select("id, name, parent_folder_id, color, is_private, position")
          .eq("space_id", spaceId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position", { ascending: true }),
        supabase
          .from("lists")
          .select("id, name, folder_id, is_private, position")
          .eq("space_id", spaceId)
          .eq("is_personal", false)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position", { ascending: true }),
      ]);

      const folderRows = allFolders ?? [];
      const byId = new Map(folderRows.map((f) => [String(f.id), f]));

      // Ancestors for breadcrumb
      const ancestors: Array<{ id: string; name: string }> = [];
      let cursor = folder.parent_folder_id ? String(folder.parent_folder_id) : null;
      const seen = new Set<string>([folderId]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        const parent = byId.get(cursor);
        if (!parent) break;
        ancestors.unshift({ id: String(parent.id), name: String(parent.name) });
        cursor = parent.parent_folder_id ? String(parent.parent_folder_id) : null;
      }

      // Recursive descendant folder IDs (including self)
      const descendantFolderIds = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of folderRows) {
          const fid = String(f.id);
          const pid = f.parent_folder_id ? String(f.parent_folder_id) : null;
          if (pid && descendantFolderIds.has(pid) && !descendantFolderIds.has(fid)) {
            descendantFolderIds.add(fid);
            added = true;
          }
        }
      }

      const directSubfolders = folderRows
        .filter((f) => String(f.parent_folder_id ?? "") === folderId)
        .map((f) => ({
          id: String(f.id),
          name: String(f.name),
          color: COLOR_MAP[String(f.color ?? "indigo-500")] ?? "#6366f1",
          isPrivate: Boolean(f.is_private),
        }));

      const folderLists = (allLists ?? [])
        .filter((l) => l.folder_id && descendantFolderIds.has(String(l.folder_id)))
        .map((l) => ({
          id: String(l.id),
          name: String(l.name),
          folderId: String(l.folder_id),
          isPrivate: Boolean(l.is_private),
        }));

      const listIds = folderLists.map((l) => l.id);
      const listNameMap = new Map(folderLists.map((l) => [l.id, l.name]));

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
          supabase.from("task_lists").select("task_id, list_id").in("list_id", listIds),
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
        const extraIds = Array.from(linkedMap.keys()).filter((id) => !primaryIds.has(id));
        let extraRows: typeof primaryTasks = [];
        if (extraIds.length > 0) {
          const { data } = await supabase
            .from("tasks")
            .select("id, custom_id, list_id, task_name, status, priority, due_date, task_type")
            .in("id", extraIds)
            .is("deleted_at", null)
            .is("archived_at", null);
          extraRows = data ?? [];
        }

        tasks = [...(primaryTasks ?? []), ...(extraRows ?? [])].map((t) => {
          const id = String(t.id);
          const listId = String(t.list_id);
          const linked = linkedMap.get(id) ?? [listId];
          if (!linked.includes(listId)) linked.unshift(listId);
          return {
            id,
            customId: t.custom_id ? String(t.custom_id) : null,
            listId,
            listName: listNameMap.get(listId) ?? "List",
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
        folder: {
          id: String(folder.id),
          name: String(folder.name),
          spaceId,
          spaceName,
          color: COLOR_MAP[String(folder.color ?? "indigo-500")] ?? "#6366f1",
          isPrivate: Boolean(folder.is_private),
        },
        ancestors,
        subfolders: directSubfolders,
        lists: folderLists,
        tasks,
      };
    },
    enabled: Boolean(folderId),
  });

  const listNameById = useMemo(
    () => new Map((folderQuery.data?.lists ?? []).map((l) => [l.id, l.name])),
    [folderQuery.data?.lists]
  );

  if (folderQuery.isLoading) {
    return (
      <div className="flex flex-1 flex-col bg-cu-page p-6 space-y-4">
        <div className="h-8 w-56 animate-pulse rounded bg-cu-surface" />
        <div className="h-44 animate-pulse rounded-xl bg-cu-surface" />
      </div>
    );
  }

  if (!folderQuery.data) {
    return (
      <PermissionDeniedState
        title="Folder unavailable"
        description="This folder does not exist or you do not have permission to view it."
        backHref={workspaceId ? `/${workspaceId}/home` : "/"}
      />
    );
  }

  const { folder, ancestors, subfolders, lists, tasks } = folderQuery.data;

  const refreshFolder = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["folderView", folderId] }),
      invalidateHierarchy(workspaceId),
    ]);
  };

  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) return;
    setBusy(true);
    setError("");
    try {
      await createFolder({
        spaceId: folder.spaceId,
        parentFolderId: folder.id,
        name: subName.trim(),
      });
      setSubName("");
      await refreshFolder();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create subfolder.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listName.trim()) return;
    setBusy(true);
    setError("");
    try {
      const created = await createListInHierarchy({
        spaceId: folder.spaceId,
        folderId: folder.id,
        name: listName.trim(),
      });
      setListName("");
      await refreshFolder();
      router.push(`/${workspaceId}/l/${created.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create list.");
    } finally {
      setBusy(false);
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
            {
              label: folder.spaceName,
              href: `/${workspaceId}/o/${folder.spaceId}`,
            },
            ...ancestors.map((a) => ({
              label: a.name,
              href: `/${workspaceId}/f/${a.id}`,
            })),
            { label: folder.name },
          ]}
        />
        <span className="shrink-0 rounded-md bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
          Folder · {tasks.length} tasks
        </span>
      </WidgetHeader>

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
              ["overview", LayoutGrid, "Overview"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`folder-tab-${id}`}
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cu-border bg-cu-surface p-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white shadow-cu-1"
              style={{ backgroundColor: folder.color }}
            >
              <FolderIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-semibold text-cu-text">{folder.name}</h1>
                {folder.isPrivate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <Lock className="h-3 w-3" /> Private
                  </span>
                )}
              </div>
              <p className="text-xs text-cu-text-muted">
                {subfolders.length} subfolders · {lists.length} lists · {tasks.length} tasks
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleCreateSubfolder} className="flex items-center gap-1">
              <input
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="New subfolder..."
                className="h-7 w-32 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !subName.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover disabled:opacity-50"
              >
                <FolderPlus className="h-3.5 w-3.5 text-cu-accent" />
                <span>Subfolder</span>
              </button>
            </form>
            <form onSubmit={handleCreateList} className="flex items-center gap-1">
              <input
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="New list..."
                className="h-7 w-32 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !listName.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add List</span>
              </button>
            </form>
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        {activeTab === "overview" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-2.5">
              <h2 className="text-sm font-semibold text-cu-text">Subfolders ({subfolders.length})</h2>
              {subfolders.length === 0 ? (
                <p className="text-xs text-cu-text-muted">No subfolders yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {subfolders.map((sub) => (
                    <Link
                      key={sub.id}
                      href={`/${workspaceId}/f/${sub.id}`}
                      className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs font-medium text-cu-text hover:border-cu-accent/60 hover:bg-cu-hover"
                    >
                      <span className="flex items-center gap-2">
                        <FolderIcon className="h-3.5 w-3.5" style={{ color: sub.color }} />
                        <span>{sub.name}</span>
                      </span>
                      <span className="text-[11px] text-cu-text-muted">Open →</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-cu-border bg-cu-page p-4 space-y-2.5">
              <h2 className="text-sm font-semibold text-cu-text">Lists in Folder ({lists.length})</h2>
              {lists.length === 0 ? (
                <p className="text-xs text-cu-text-muted">No lists inside this folder yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {lists.map((list) => (
                    <Link
                      key={list.id}
                      href={`/${workspaceId}/l/${list.id}`}
                      className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs font-medium text-cu-text hover:border-cu-accent/60 hover:bg-cu-hover"
                    >
                      <span className="flex items-center gap-2">
                        <ListIcon className="h-3.5 w-3.5 text-cu-accent" />
                        <span>{list.name}</span>
                      </span>
                      <span className="text-[11px] text-cu-text-muted">
                        {tasks.filter((t) => t.listId === list.id).length} tasks
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <ContainerTasksViews
            tasks={tasks}
            view={activeTab}
            showSwitcher={false}
            defaultListId={lists[0]?.id}
            onTasksChanged={() => void refreshFolder()}
            listNameById={listNameById}
            emptyLabel="No tasks inside this folder yet. Create a list above to start adding tasks."
          />
        )}
      </div>
    </div>
  );
}
