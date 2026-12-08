"use client";

import { useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Tag as TagIcon,
} from "lucide-react";
import { useTaskById } from "@/hooks/useTaskById";
import { findTaskLocation } from "@/lib/supabase/data";
import {
  createCustomTaskType,
  listCustomTaskTypes,
  setTaskCustomType,
  updateTaskChrome,
  uploadTaskAttachment,
} from "@/lib/supabase/collaboration";
import { CuPopover } from "@/components/ui/CuPopover";
import AttachmentsSection from "./collaboration/AttachmentsSection";
import CustomFieldsSection from "./collaboration/CustomFieldsSection";
import DependenciesSection from "./collaboration/DependenciesSection";
import RelationshipTask from "./componentsMenuRight/RelationshipTask";
import { TaskCover, TaskLayoutSwitcher, TaskStatusSwitcher } from "./collaboration/TaskDetailChrome";
import ShareTaskIdButton from "./TaskTopMenu/ShareTaskIdButton";
import TaskName from "./MainContentTask/TaskName";
import Status from "./MainContentTask/Status";
import Assignees from "./MainContentTask/Assignees";
import Priority from "./MainContentTask/TaskPriority";
import Description from "./MainContentTask/Description";
import TaskLifecyclePanels from "./MainContentTask/TaskLifecyclePanels";

function CollapsibleSection({
  title,
  defaultOpen = true,
  testId,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  testId: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-5 rounded-xl border border-cu-border bg-cu-page overflow-hidden" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between bg-cu-surface/60 px-3.5 py-2 text-left text-xs font-semibold uppercase tracking-wide text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text transition-colors"
      >
        <span className="flex items-center gap-1.5">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {title}
        </span>
      </button>
      {open ? <div className="p-3.5">{children}</div> : null}
    </div>
  );
}

export default function MainContentTask() {
  const params = useParams();
  const taskId = String(params.taskId ?? "");
  const queryClient = useQueryClient();
  const { data: task, isFetched, isLoading } = useTaskById(taskId);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [typePopoverOpen, setTypePopoverOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeColor, setNewTypeColor] = useState("#EC4899");
  const [typeError, setTypeError] = useState("");
  const [creatingType, setCreatingType] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);

  const locationQuery = useQuery({
    queryKey: ["taskLocation", taskId],
    queryFn: () => findTaskLocation(taskId),
    enabled: Boolean(taskId),
  });
  const workspaceId = locationQuery.data?.workspaceId ?? "";

  const { data: taskTypes = [] } = useQuery({
    queryKey: ["customTaskTypes", workspaceId],
    queryFn: () => listCustomTaskTypes(workspaceId),
    enabled: Boolean(workspaceId),
  });

  if (!isLoading && isFetched && !task) {
    return (
      <div className="flex-1 min-w-0 p-6" role="alert" data-testid="task-access-denied">
        <h1 className="text-lg font-semibold text-cu-text">You do not have access to this task</h1>
        <p className="mt-2 text-sm text-cu-text-secondary">
          Private task links, custom fields, and files stay inside the workspace.
        </p>
      </div>
    );
  }

  const activeTaskType =
    taskTypes.find((t) => t.id === task?.taskTypeId) ??
    taskTypes.find((t) => t.slug === (task?.taskType || "task")) ??
    null;

  const handleSelectTaskType = async (type: { id: string; slug: string }) => {
    setTypeError("");
    try {
      await setTaskCustomType(taskId, type);
      setTypePopoverOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["task", taskId] }),
        queryClient.invalidateQueries({ queryKey: ["taskFields"] }),
      ]);
    } catch (caught) {
      setTypeError(caught instanceof Error ? caught.message : "Could not change task type.");
    }
  };

  const handleCreateTaskType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || !newTypeName.trim()) return;
    setCreatingType(true);
    setTypeError("");
    try {
      const created = await createCustomTaskType({
        workspaceId,
        name: newTypeName.trim(),
        color: newTypeColor,
      });
      await setTaskCustomType(taskId, { id: created.id, slug: created.slug });
      setNewTypeName("");
      setTypePopoverOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customTaskTypes", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["task", taskId] }),
        queryClient.invalidateQueries({ queryKey: ["taskFields"] }),
      ]);
    } catch (caught) {
      setTypeError(caught instanceof Error ? caught.message : "Could not create task type.");
    } finally {
      setCreatingType(false);
    }
  };

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file || !workspaceId || !taskId) return;
    setCoverBusy(true);
    try {
      const uploaded = await uploadTaskAttachment({ workspaceId, taskId, file });
      await updateTaskChrome(taskId, { coverStoragePath: uploaded.storagePath });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["taskChrome", taskId] }),
        queryClient.invalidateQueries({ queryKey: ["taskAttachments", taskId] }),
      ]);
    } finally {
      setCoverBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 min-w-0 overflow-y-auto pb-12 custom-scrollbar bg-cu-page text-cu-text">
      <div className="mx-auto mt-5 mb-12 w-11/12 max-w-[920px]">
        <TaskCover />

        {/* ClickUp 4.0 Task Header Action Strip */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Custom Task Type Picker + Custom ID */}
            <div className="inline-flex h-7 items-center overflow-hidden rounded-md border border-cu-border bg-cu-surface">
              <CuPopover
                open={typePopoverOpen}
                onOpenChange={setTypePopoverOpen}
                portal={false}
                contentClassName="w-64 p-2"
                trigger={
                  <button
                    type="button"
                    data-testid="task-type-picker"
                    className="inline-flex h-full items-center gap-1.5 px-2 text-xs font-medium text-cu-text hover:bg-cu-hover transition-colors"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: activeTaskType?.color || "#7B68EE" }}
                    />
                    <span data-testid="task-type-current">
                      {activeTaskType?.name || task?.taskType || "Task"}
                    </span>
                    <ChevronDown className="h-3 w-3 text-cu-text-muted" />
                  </button>
                }
              >
                <div className="space-y-2">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                    Task Type
                  </p>
                  <div className="max-h-48 space-y-0.5 overflow-y-auto">
                    {taskTypes.map((type) => {
                      const selected = activeTaskType?.id === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          data-testid={`task-type-option-${type.slug}`}
                          onClick={() => void handleSelectTaskType({ id: type.id, slug: type.slug })}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            selected
                              ? "bg-cu-accent-soft font-semibold text-cu-accent-text"
                              : "text-cu-text hover:bg-cu-hover"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: type.color }}
                            />
                            <span className="truncate">{type.name}</span>
                          </span>
                          <TagIcon className="h-3 w-3 shrink-0 text-cu-text-muted" />
                        </button>
                      );
                    })}
                  </div>
                  <form
                    onSubmit={handleCreateTaskType}
                    className="space-y-1.5 border-t border-cu-border pt-2"
                  >
                    <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                      New Custom Type (Admin)
                    </p>
                    <div className="flex items-center gap-1">
                      <input
                        data-testid="create-task-type-input"
                        value={newTypeName}
                        onChange={(e) => setNewTypeName(e.target.value)}
                        placeholder="e.g. Incident"
                        className="h-7 min-w-0 flex-1 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                      />
                      <input
                        type="color"
                        aria-label="Task type color"
                        value={newTypeColor}
                        onChange={(e) => setNewTypeColor(e.target.value)}
                        className="h-7 w-7 cursor-pointer rounded border border-cu-border bg-cu-page p-0.5"
                      />
                    </div>
                    <button
                      type="submit"
                      data-testid="create-task-type-submit"
                      disabled={creatingType || !newTypeName.trim() || !workspaceId}
                      className="inline-flex h-7 w-full items-center justify-center gap-1 rounded-md bg-cu-accent text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Create & Apply</span>
                    </button>
                    {typeError && (
                      <p className="text-[11px] text-red-500" role="alert">
                        {typeError}
                      </p>
                    )}
                  </form>
                </div>
              </CuPopover>
              <div className="h-full w-px bg-cu-border" />
              <ShareTaskIdButton />
            </div>

            {/* Cover Image upload trigger */}
            <button
              type="button"
              disabled={coverBusy}
              title="Add or change cover image"
              aria-label="Add cover image"
              onClick={() => coverInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text disabled:opacity-50"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{coverBusy ? "Uploading..." : "Cover"}</span>
            </button>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={(e) => void handleCoverUpload(e.target.files?.[0])}
            />

            <button
              type="button"
              onClick={() => {
                if (workspaceId) {
                  window.dispatchEvent(new CustomEvent("cu:open-search"));
                }
              }}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-accent/30 bg-cu-accent-soft px-2 text-xs font-semibold text-cu-accent-text hover:bg-cu-accent/20 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ask AI</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <TaskStatusSwitcher />
            <TaskLayoutSwitcher />
          </div>
        </div>

        <TaskName />

        {/* Key Metadata Grid */}
        <div className="mb-6 mt-3 grid grid-cols-1 gap-2 rounded-xl border border-cu-border bg-cu-surface/50 p-3 sm:grid-cols-2">
          <Status />
          <Assignees />
          <Priority />
        </div>

        {/* Collapsible ClickUp 4.0 Task View Sections */}
        <CollapsibleSection title="Description" testId="section-description">
          <Description />
        </CollapsibleSection>

        <CollapsibleSection title="Subtasks & Checklists" testId="section-subtasks">
          <TaskLifecyclePanels />
        </CollapsibleSection>

        <CollapsibleSection title="Custom Fields" testId="section-custom-fields">
          <CustomFieldsSection
            activeTaskTypeId={activeTaskType?.id ?? task?.taskTypeId ?? null}
            activeTaskTypeSlug={activeTaskType?.slug ?? task?.taskType ?? "task"}
          />
        </CollapsibleSection>

        <CollapsibleSection title="Relationships & Dependencies" testId="section-relationships">
          <div className="space-y-4">
            <RelationshipTask compact />
            <DependenciesSection />
          </div>
        </CollapsibleSection>

        <CollapsibleSection title="Attachments & Proofing" testId="section-attachments">
          <AttachmentsSection />
        </CollapsibleSection>
      </div>
    </div>
  );
}
