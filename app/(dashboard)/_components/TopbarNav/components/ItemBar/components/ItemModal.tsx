"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ModalTabName, NewModalProps } from "../../type";
import { Icons } from "@/icons/icons";
import Task from "./components/Task/Task";
import ReminderForm from "./ReminderForm";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useInvalidateHierarchy, useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import { createDoc, DocRecord } from "@/lib/supabase/docs";
import { createListInHierarchy } from "@/lib/supabase/hierarchy";
import { createWhiteboard, type WhiteboardRecord } from "@/lib/supabase/whiteboards";
import { createChannel, createDashboard, createGoal } from "@/lib/supabase/suite";

export default function ItemModal({ onClose, defaultTab }: NewModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTabName>(defaultTab);
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  const tabs: Array<{ name: ModalTabName; implemented: boolean; hubPath?: string }> = [
    { name: "Task", implemented: true },
    { name: "Doc", implemented: true },
    { name: "List", implemented: true },
    { name: "Reminder", implemented: true },
    { name: "Chat", implemented: true },
    { name: "Whiteboard", implemented: true },
    { name: "Dashboard", implemented: true },
    { name: "Goal", implemented: true },
  ];

  const tabClasses = (tabName: ModalTabName) =>
    `flex items-center font-sans font-medium h-11 text-xs sm:text-sm whitespace-nowrap border-b-2 transition-colors ${
      activeTab === tabName
        ? "text-cu-text border-cu-accent cursor-default"
        : "text-cu-text-muted border-transparent hover:text-cu-text"
    }`;

  return (
    <div className="flex flex-col w-full">
      <div className="flex items-center justify-between gap-2 px-4 sm:px-6 border-b border-cu-border">
        <div className="flex items-center gap-4 sm:gap-5 overflow-x-auto">
          {tabs.map(({ name }) => (
            <button
              key={name}
              type="button"
              className={tabClasses(name)}
              onClick={() => setActiveTab(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Close modal"
          className="flex justify-center items-center p-1.5 rounded-lg text-cu-text-muted hover:bg-cu-hover hover:text-cu-text shrink-0"
          onClick={onClose}
        >
          <Icons.CloseIcon className="text-[16px]" />
        </button>
      </div>

      {activeTab === "Task" ? (
        <Task onCreated={onClose} />
      ) : activeTab === "Doc" ? (
        <QuickCreateDocForm
          workspaceId={workspaceId}
          onCreated={(docId) => {
            onClose();
            router.push(`/${workspaceId}/docs/${docId}`);
          }}
        />
      ) : activeTab === "List" ? (
        <QuickCreateListForm
          workspaceId={workspaceId}
          onCreated={(listId) => {
            onClose();
            router.push(`/${workspaceId}/l/${listId}`);
          }}
        />
      ) : activeTab === "Reminder" ? (
        <ReminderForm workspaceId={workspaceId} onCreated={onClose} />
      ) : activeTab === "Whiteboard" ? (
        <QuickCreateWhiteboardForm
          workspaceId={workspaceId}
          onCreated={(boardId) => {
            onClose();
            router.push(`/${workspaceId}/whiteboards/${boardId}`);
          }}
        />
      ) : activeTab === "Chat" ? (
        <QuickNamedForm
          label="Channel"
          placeholder="Channel name"
          onSubmit={async (title) => {
            const channel = await createChannel({ workspaceId, name: title || "Channel", kind: "public" });
            onClose();
            router.push(`/${workspaceId}/chat`);
            return channel.id;
          }}
        />
      ) : activeTab === "Dashboard" ? (
        <QuickNamedForm
          label="Dashboard"
          placeholder="Dashboard name"
          onSubmit={async (title) => {
            const id = await createDashboard(workspaceId, title || "Dashboard", false);
            onClose();
            router.push(`/${workspaceId}/dashboards/${id}`);
            return id;
          }}
        />
      ) : activeTab === "Goal" ? (
        <QuickNamedForm
          label="Goal"
          placeholder="Goal name"
          onSubmit={async (title) => {
            const id = await createGoal({
              workspaceId,
              folderId: null,
              ownerId: null,
              name: title || "Goal",
              deadline: null,
            });
            onClose();
            router.push(`/${workspaceId}/goals`);
            return id;
          }}
        />
      ) : null}
    </div>
  );
}

function QuickCreateDocForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (docId: string) => void;
}) {
  const { data: hierarchy } = useWorkspaceHierarchy(workspaceId);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<DocRecord["kind"]>("doc");
  const [visibility, setVisibility] = useState<DocRecord["visibility"]>("private");
  const [spaceId, setSpaceId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setSaving(true);
    setError("");
    try {
      const created = await createDoc(workspaceId, title.trim() || "Untitled", kind, {
        spaceId: spaceId || null,
        visibility,
      });
      onCreated(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create doc.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-5 space-y-4">
      <div className="space-y-1">
        <label htmlFor="quick-doc-title" className="block text-xs font-medium text-cu-text-secondary">
          Doc Title
        </label>
        <input
          id="quick-doc-title"
          data-testid="quick-doc-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Project brief, wiki, or meeting notes..."
          className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text focus:border-cu-accent focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="space-y-1">
          <label className="block font-medium text-cu-text-secondary">Type</label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as DocRecord["kind"])}
            className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
          >
            <option value="doc">Doc</option>
            <option value="wiki">Wiki</option>
            <option value="meeting_notes">Meeting notes</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block font-medium text-cu-text-secondary">Visibility</label>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as DocRecord["visibility"])}
            className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
          >
            <option value="private">Private</option>
            <option value="protected">Protected</option>
            <option value="public">Workspace Public</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block font-medium text-cu-text-secondary">Space (optional)</label>
          <select
            value={spaceId}
            onChange={(e) => setSpaceId(e.target.value)}
            className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
          >
            <option value="">Workspace-wide</option>
            {(hierarchy?.spaces ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}

      <div className="flex justify-end pt-2 border-t border-cu-border">
        <button
          type="submit"
          data-testid="quick-doc-submit"
          disabled={saving}
          className="h-8 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
        >
          {saving ? "Creating..." : "Create Doc"}
        </button>
      </div>
    </form>
  );
}

function QuickCreateListForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (listId: string) => void;
}) {
  const { data: hierarchy } = useWorkspaceHierarchy(workspaceId);
  const invalidateHierarchy = useInvalidateHierarchy();
  const spaces = hierarchy?.spaces ?? [];
  const folders = hierarchy?.folders ?? [];

  const [name, setName] = useState("");
  const [spaceId, setSpaceId] = useState("");
  const [folderId, setFolderId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const effectiveSpaceId = spaceId || spaces[0]?.id || "";
  const spaceFolders = folders.filter((f) => f.spaceId === effectiveSpaceId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("List name is required.");
      return;
    }
    if (!effectiveSpaceId) {
      setError("Create a Space first.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await createListInHierarchy({
        spaceId: effectiveSpaceId,
        folderId: folderId || null,
        name: name.trim(),
        isPrivate,
      });
      await invalidateHierarchy(workspaceId);
      onCreated(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create list.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-5 space-y-4">
      <div className="space-y-1">
        <label htmlFor="quick-list-name" className="block text-xs font-medium text-cu-text-secondary">
          List Name
        </label>
        <input
          id="quick-list-name"
          data-testid="quick-list-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Sprint backlog, Roadmap, Launch checklist..."
          className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text focus:border-cu-accent focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="space-y-1">
          <label className="block font-medium text-cu-text-secondary">Space</label>
          <select
            value={effectiveSpaceId}
            onChange={(e) => {
              setSpaceId(e.target.value);
              setFolderId("");
            }}
            className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
          >
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block font-medium text-cu-text-secondary">Folder (optional)</label>
          <select
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
          >
            <option value="">No folder (Space root)</option>
            {spaceFolders.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-cu-text-secondary cursor-pointer">
        <input
          type="checkbox"
          checked={isPrivate}
          onChange={(e) => setIsPrivate(e.target.checked)}
          className="rounded border-cu-border accent-cu-accent"
        />
        Make this list private
      </label>

      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}

      <div className="flex justify-end pt-2 border-t border-cu-border">
        <button
          type="submit"
          data-testid="quick-list-submit"
          disabled={saving}
          className="h-8 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
        >
          {saving ? "Creating..." : "Create List"}
        </button>
      </div>
    </form>
  );
}

function QuickCreateWhiteboardForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (boardId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState<WhiteboardRecord["visibility"]>("private");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const created = await createWhiteboard(workspaceId, title.trim() || "Untitled Whiteboard", {
        visibility,
      });
      onCreated(created.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create whiteboard.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-cu-text-secondary">Whiteboard title</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="System architecture, sprint retro..."
          className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text focus:border-cu-accent focus:outline-none"
        />
      </div>

      <div className="space-y-1 text-xs">
        <label className="block font-medium text-cu-text-secondary">Visibility</label>
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as WhiteboardRecord["visibility"])}
          className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-cu-text"
        >
          <option value="private">Private</option>
          <option value="protected">Protected</option>
          <option value="public">Workspace Public</option>
        </select>
      </div>

      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}

      <div className="flex justify-end pt-2 border-t border-cu-border">
        <button
          type="submit"
          disabled={saving}
          className="h-8 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
        >
          {saving ? "Creating..." : "Create Whiteboard"}
        </button>
      </div>
    </form>
  );
}

function QuickNamedForm({
  label,
  placeholder,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  onSubmit: (title: string) => Promise<string>;
}) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-3 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        void onSubmit(title)
          .catch((caught) => setError(caught instanceof Error ? caught.message : `Could not create the ${label.toLowerCase()}.`))
          .finally(() => setSaving(false));
      }}
    >
      <label className="block text-xs font-medium text-cu-text-secondary">
        {label}
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={placeholder}
          className="mt-1 h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text"
        />
      </label>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      <button type="submit" disabled={saving} className="h-8 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white">
        {saving ? "Creating..." : `Create ${label}`}
      </button>
    </form>
  );
}
