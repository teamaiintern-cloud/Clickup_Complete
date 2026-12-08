"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Placeholder from "@tiptap/extension-placeholder";
import { useQuery } from "@tanstack/react-query";
import {
  Bold,
  CheckSquare,
  Code,
  Heading1,
  Heading2,
  Italic,
  LayoutGrid,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
  Table2,
  Plus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import { StatusPill } from "@/components/ui/StatusPill";

export function EmbeddedListBlock({
  workspaceId,
  listId,
  mode,
  onChangeMode,
  onRemove,
  canEdit,
}: {
  workspaceId: string;
  listId: string;
  mode: "list" | "board";
  onChangeMode: (next: "list" | "board") => void;
  onRemove?: () => void;
  canEdit: boolean;
}) {
  const tasksQuery = useQuery({
    queryKey: ["docEmbedListTasks", listId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, status, priority, due_date")
        .eq("list_id", listId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("position", { ascending: true })
        .limit(30);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(listId),
  });

  const rows = tasksQuery.data ?? [];
  const statuses = ["todo", "in_progress", "completed"];

  return (
    <div
      data-testid="doc-embedded-view"
      className="rounded-xl border border-cu-border bg-cu-surface/60 p-3 text-xs space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LayoutGrid className="h-3.5 w-3.5 text-cu-accent-text" />
          <span className="font-semibold text-cu-text">Embedded ClickUp View</span>
          <Link
            href={`/${workspaceId}/l/${listId}`}
            className="text-[11px] text-cu-accent-text hover:underline"
          >
            Open list
          </Link>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeMode("list")}
            className={`h-6 rounded px-2 text-[11px] font-medium ${
              mode === "list"
                ? "bg-cu-accent text-white"
                : "border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            List
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("board")}
            className={`h-6 rounded px-2 text-[11px] font-medium ${
              mode === "board"
                ? "bg-cu-accent text-white"
                : "border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            Board
          </button>
          {canEdit && onRemove ? (
            <button
              type="button"
              onClick={onRemove}
              className="ml-1 h-6 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-muted hover:text-red-500"
            >
              Remove
            </button>
          ) : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="py-3 text-center text-cu-text-muted">No tasks in this list yet.</p>
      ) : mode === "list" ? (
        <ul className="divide-y divide-cu-border rounded-lg border border-cu-border bg-cu-page">
          {rows.map((t) => (
            <li key={String(t.id)} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
              <Link
                href={`/t/${String(t.id)}`}
                className="truncate font-medium text-cu-text hover:text-cu-accent-text hover:underline"
              >
                {String(t.task_name)}
              </Link>
              <div className="flex shrink-0 items-center gap-2">
                <StatusPill status={String(t.status)} />
                {t.due_date ? (
                  <span className="text-[10px] text-cu-text-muted">
                    {String(t.due_date).slice(0, 10)}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid gap-2 md:grid-cols-3">
          {statuses.map((st) => {
            const col = rows.filter((t) => String(t.status).toLowerCase().replace(/\s+/g, "_") === st);
            return (
              <div key={st} className="rounded-lg border border-cu-border bg-cu-page p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <StatusPill status={st} />
                  <span className="text-[10px] text-cu-text-muted">{col.length}</span>
                </div>
                {col.map((t) => (
                  <Link
                    key={String(t.id)}
                    href={`/t/${String(t.id)}`}
                    className="block rounded border border-cu-border bg-cu-surface px-2 py-1.5 font-medium text-cu-text hover:border-cu-accent"
                  >
                    {String(t.task_name)}
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function TiptapDocEditor({
  initialHtml,
  canEdit,
  workspaceId,
  onHtmlChange,
  onCreateTaskFromSelection,
  onEmbedList,
}: {
  initialHtml: string;
  canEdit: boolean;
  workspaceId: string;
  onHtmlChange: (html: string, plainText: string) => void;
  onCreateTaskFromSelection: (quote: string) => void;
  onEmbedList?: (listId: string) => void;
}) {
  const [selectedQuote, setSelectedQuote] = useState("");
  const [embedPickerOpen, setEmbedPickerOpen] = useState(false);
  const hierarchy = useWorkspaceHierarchy(workspaceId);
  const lists = (hierarchy.data?.lists ?? []).filter((l) => !l.archivedAt);

  const editor = useEditor({
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: "Write rich WYSIWYG content, format inline with toolbar, or select text to create a task…",
      }),
    ],
    content: initialHtml || "",
    onUpdate: ({ editor: ed }) => {
      onHtmlChange(ed.getHTML(), ed.getText());
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const { from, to } = ed.state.selection;
      if (to > from) {
        const text = ed.state.doc.textBetween(from, to, " ").trim();
        setSelectedQuote(text);
      } else {
        setSelectedQuote("");
      }
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(canEdit);
  }, [editor, canEdit]);

  if (!editor) {
    return (
      <div className="min-h-[140px] rounded-xl border border-cu-border bg-cu-surface/40 p-3 text-xs text-cu-text-muted">
        Initializing rich editor…
      </div>
    );
  }

  return (
    <div data-testid="tiptap-editor" className="rounded-xl border border-cu-border bg-cu-page overflow-hidden">
      {/* Inline WYSIWYG Formatting Bar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-cu-border bg-cu-surface px-2 py-1.5 text-xs">
        <button
          type="button"
          disabled={!canEdit}
          title="Bold"
          aria-label="Bold"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("bold") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Italic"
          aria-label="Italic"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("italic") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Strikethrough"
          aria-label="Strikethrough"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("strike") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Inline code"
          aria-label="Inline code"
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("code") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Code className="h-3.5 w-3.5" />
        </button>
        <div className="mx-1 h-4 w-px bg-cu-border" />
        <button
          type="button"
          disabled={!canEdit}
          title="Heading 1"
          aria-label="WYSIWYG Heading 1"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("heading", { level: 1 }) ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Heading1 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Heading 2"
          aria-label="WYSIWYG Heading 2"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("heading", { level: 2 }) ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Bullet list"
          aria-label="WYSIWYG Bullet list"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("bulletList") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Ordered list"
          aria-label="WYSIWYG Ordered list"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("orderedList") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Checklist"
          aria-label="WYSIWYG Checklist"
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("taskList") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <CheckSquare className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Callout / Quote"
          aria-label="WYSIWYG Callout"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={`flex h-7 w-7 items-center justify-center rounded ${
            editor.isActive("blockquote") ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-secondary hover:bg-cu-hover"
          }`}
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canEdit}
          title="Insert 3x3 Table"
          aria-label="WYSIWYG Table"
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          className="flex h-7 w-7 items-center justify-center rounded text-cu-text-secondary hover:bg-cu-hover"
        >
          <Table2 className="h-3.5 w-3.5" />
        </button>

        {onEmbedList && canEdit ? (
          <div className="relative ml-1">
            <button
              type="button"
              data-testid="doc-embed-list-btn"
              onClick={() => setEmbedPickerOpen((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
            >
              <Plus className="h-3 w-3" />
              Embed View
            </button>
            {embedPickerOpen && (
              <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-lg border border-cu-border bg-cu-elevated p-1.5 shadow-cu-3">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase text-cu-text-muted">
                  Embed ClickUp List
                </p>
                {lists.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-cu-text-muted">No lists available</p>
                ) : (
                  lists.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        onEmbedList(l.id);
                        setEmbedPickerOpen(false);
                      }}
                      className="flex w-full items-center rounded px-2 py-1 text-left text-xs text-cu-text hover:bg-cu-hover"
                    >
                      {l.name}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        ) : null}

        {selectedQuote && canEdit ? (
          <button
            type="button"
            data-testid="tiptap-selection-task"
            onClick={() => onCreateTaskFromSelection(selectedQuote)}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded bg-cu-accent px-2 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
          >
            <CheckSquare className="h-3 w-3" />
            Task from selection
          </button>
        ) : null}
      </div>

      {/* Editor Surface */}
      <EditorContent
        editor={editor}
        className="prose prose-sm dark:prose-invert max-w-none p-3.5 text-sm text-cu-text focus:outline-none [&_.ProseMirror]:min-h-[120px] [&_.ProseMirror]:outline-none [&_.ProseMirror_table]:w-full [&_.ProseMirror_table]:border-collapse [&_.ProseMirror_td]:border [&_.ProseMirror_td]:border-cu-border [&_.ProseMirror_td]:p-1.5 [&_.ProseMirror_th]:border [&_.ProseMirror_th]:border-cu-border [&_.ProseMirror_th]:bg-cu-surface [&_.ProseMirror_th]:p-1.5 [&_.ProseMirror_blockquote]:border-l-4 [&_.ProseMirror_blockquote]:border-cu-accent [&_.ProseMirror_blockquote]:bg-cu-accent-soft/40 [&_.ProseMirror_blockquote]:px-3 [&_.ProseMirror_blockquote]:py-1.5 [&_.ProseMirror_ul[data-type='taskList']]:list-none [&_.ProseMirror_ul[data-type='taskList']]:pl-0"
      />
    </div>
  );
}
