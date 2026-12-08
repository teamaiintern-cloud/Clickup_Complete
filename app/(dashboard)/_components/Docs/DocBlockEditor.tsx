"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { EmbeddedListBlock } from "./TiptapDocEditor";

const TiptapDocEditor = dynamic(() => import("./TiptapDocEditor"), {
  ssr: false,
  loading: () => (
    <div className="min-h-[120px] rounded-xl border border-cu-border bg-cu-surface/40 p-3 text-xs text-cu-text-muted">
      Loading WYSIWYG editor…
    </div>
  ),
});
import {
  CheckSquare,
  Code2,
  Columns2,
  Download,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  MessageSquarePlus,
  Printer,
  Quote,
  Sigma,
  Table2,
  Trash2,
} from "lucide-react";
import {
  DocBlock,
  blocksToHtml,
  blocksToMarkdown,
  blocksToPdf,
  containsBlockedMarkup,
  linkPreview,
  mentionChoices,
  parseBlocks,
  serializeBlocks,
  slashBlock,
} from "@/lib/docs/blocks";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { DocRecord, addInlineComment, createTaskFromDocSelection, listInlineComments } from "@/lib/supabase/docs";

const COMMANDS = [
  { id: "h1", label: "Heading 1", hint: "/h1", icon: Heading1 },
  { id: "h2", label: "Heading 2", hint: "/h2", icon: Heading2 },
  { id: "h3", label: "Heading 3", hint: "/h3", icon: Heading3 },
  { id: "heading", label: "Heading", hint: "/heading", icon: Heading1 },
  { id: "bullet", label: "Bulleted list", hint: "/bullet", icon: List },
  { id: "number", label: "Numbered list", hint: "/number", icon: ListOrdered },
  { id: "check", label: "Checklist", hint: "/check", icon: CheckSquare },
  { id: "table", label: "Table", hint: "/table", icon: Table2 },
  { id: "columns", label: "2 Columns", hint: "/columns", icon: Columns2 },
  { id: "callout", label: "Callout", hint: "/callout", icon: Quote },
  { id: "toggle", label: "Toggle", hint: "/toggle", icon: FileText },
  { id: "code", label: "Code block", hint: "/code", icon: Code2 },
  { id: "latex", label: "Math / LaTeX", hint: "/latex", icon: Sigma },
] as const;

export default function DocBlockEditor({
  body,
  canEdit,
  canComment,
  workspaceId,
  docId,
  pageId,
  docs,
  onBody,
  onSave,
  commentsAside = false,
}: {
  body: string;
  canEdit: boolean;
  canComment: boolean;
  workspaceId: string;
  docId: string;
  pageId: string;
  docs: DocRecord[];
  onBody: (value: string) => void;
  onSave: (value: string) => void;
  commentsAside?: boolean;
}) {
  const blocks = useMemo(() => parseBlocks(body), [body]);
  const [draft, setDraft] = useState("");
  const [mentionQuery, setMentionQuery] = useState("");
  const [comment, setComment] = useState("");
  const [selectionQuote, setSelectionQuote] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [wysiwygOpen, setWysiwygOpen] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    const remember = () => {
      const selection = window.getSelection();
      const quote = selection?.toString().trim() ?? "";
      const node = selection?.anchorNode;
      const root = node instanceof Element ? node : node?.parentElement;
      if (quote && root?.closest("[data-testid='doc-print']")) setSelectionQuote(quote);
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);

  const people = useQuery({
    queryKey: ["docMentionPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId && mentionQuery),
  });

  const tasks = useQuery({
    queryKey: ["docMentionTasks", workspaceId, mentionQuery],
    queryFn: async () => {
      const supabase = createClient();
      const { data: spaces, error: spaceError } = await supabase.from("spaces").select("id").eq("workspace_id", workspaceId);
      if (spaceError) throw new Error(spaceError.message);
      const spaceIds = (spaces ?? []).map((space) => String(space.id));
      if (spaceIds.length === 0) return [];
      const { data: lists, error: listError } = await supabase.from("lists").select("id").in("space_id", spaceIds);
      if (listError) throw new Error(listError.message);
      const listIds = (lists ?? []).map((list) => String(list.id));
      if (listIds.length === 0) return [];
      const needle = mentionQuery.replace(/[%_,]/g, "");
      const { data, error: taskError } = await supabase
        .from("tasks")
        .select("id, task_name")
        .in("list_id", listIds)
        .is("deleted_at", null)
        .ilike("task_name", `%${needle}%`)
        .limit(8);
      if (taskError) throw new Error(taskError.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId && mentionQuery),
  });

  const comments = useQuery({
    queryKey: ["docInlineComments", pageId],
    queryFn: () => listInlineComments(pageId),
    enabled: Boolean(pageId),
  });

  const commit = (next: DocBlock[]) => {
    const stored = serializeBlocks(next);
    onBody(stored);
    onSave(stored);
  };

  const insert = (block: DocBlock) => {
    if (!canEdit) return;
    setError("");
    commit([...blocks, block]);
    setDraft("");
    setMentionQuery("");
  };

  const updateBlock = (index: number, patch: DocBlock) => {
    if (!canEdit) return;
    const next = blocks.map((b, i) => (i === index ? patch : b));
    commit(next);
  };

  const removeBlock = (index: number) => {
    if (!canEdit) return;
    commit(blocks.filter((_, i) => i !== index));
  };

  const download = (filename: string, content: Blob) => {
    const url = URL.createObjectURL(content);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const quotes = (comments.data ?? []).map((item) => item.quote);
  const selectedText = () => selectionQuote || window.getSelection()?.toString().trim() || "";
  const choices = mentionChoices(
    mentionQuery,
    (people.data ?? []).map((person) => ({ id: person.id, label: person.signUpFullName || person.signUpEmail })),
    (tasks.data ?? []).map((task) => ({ id: String(task.id), label: String(task.task_name) })),
    docs.map((doc) => ({ id: doc.id, label: doc.title })),
  );

  const docTitle = docs.find((doc) => doc.id === docId)?.title || "Doc";

  return (
    <div className="space-y-4">
      {/* ClickUp-style Formatting & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          {[
            { cmd: "h1", label: "H1", icon: Heading1 },
            { cmd: "h2", label: "H2", icon: Heading2 },
            { cmd: "h3", label: "H3", icon: Heading3 },
            { cmd: "bullet", label: "Bullet", icon: List },
            { cmd: "number", label: "Number", icon: ListOrdered },
            { cmd: "check", label: "Checklist", icon: CheckSquare },
            { cmd: "callout", label: "Callout", icon: Quote },
            { cmd: "code", label: "Code", icon: Code2 },
            { cmd: "table", label: "Table", icon: Table2 },
            { cmd: "columns", label: "Columns", icon: Columns2 },
          ].map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.cmd}
                type="button"
                disabled={!canEdit}
                title={`Insert ${btn.label}`}
                aria-label={`Insert ${btn.label}`}
                onClick={() => {
                  const defaultText =
                    btn.cmd === "h1" || btn.cmd === "h2" || btn.cmd === "h3"
                      ? "Heading"
                      : btn.cmd === "check"
                        ? "To-do item"
                        : btn.cmd === "callout"
                          ? "Key callout note"
                          : btn.cmd === "code"
                            ? "// code"
                            : "Item";
                  const block = slashBlock(btn.cmd, defaultText);
                  if (block) insert(block);
                }}
                className="flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text disabled:opacity-40 transition-colors"
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{btn.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative flex items-center gap-1">
          <button
            type="button"
            data-testid="doc-toggle-wysiwyg"
            onClick={() => setWysiwygOpen((v) => !v)}
            className={`flex h-7 items-center gap-1 rounded border px-2 text-xs font-medium transition-colors ${
              wysiwygOpen
                ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            <span>Rich Editor</span>
          </button>
          <button
            type="button"
            data-testid="doc-convert-task"
            disabled={!canEdit}
            onClick={() => {
              const quote = selectedText() || blockLabel(blocks[0] || { type: "paragraph", text: "" });
              if (!quote.trim()) return;
              void createTaskFromDocSelection(workspaceId, docId, pageId, quote.trim())
                .then(() => setStatusMessage("Task created from doc selection."))
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the task."));
            }}
            className="flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text disabled:opacity-40"
          >
            <CheckSquare className="h-3.5 w-3.5 text-cu-accent" />
            <span>Convert to task</span>
          </button>

          <button
            type="button"
            onClick={() => setExportOpen((prev) => !prev)}
            className="flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
          {exportOpen && (
            <div className="absolute right-0 top-full mt-1 w-40 rounded-lg border border-cu-border bg-cu-elevated p-1 shadow-xl z-30 text-xs">
              <button
                type="button"
                data-testid="doc-export-md"
                onClick={() => {
                  download(`${docTitle}.md`, new Blob([blocksToMarkdown(blocks)], { type: "text/markdown" }));
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
              >
                <FileText className="h-3.5 w-3.5 text-cu-text-muted" />
                Markdown (.md)
              </button>
              <button
                type="button"
                data-testid="doc-export-html"
                onClick={() => {
                  download(`${docTitle}.html`, new Blob([blocksToHtml(blocks)], { type: "text/html" }));
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
              >
                <Code2 className="h-3.5 w-3.5 text-cu-text-muted" />
                HTML (.html)
              </button>
              <button
                type="button"
                data-testid="doc-export-pdf"
                onClick={() => {
                  const pdfBytes = blocksToPdf(docTitle, blocks);
                  download(`${docTitle}.pdf`, new Blob([pdfBytes.buffer as ArrayBuffer], { type: "application/pdf" }));
                  setExportOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
              >
                <Download className="h-3.5 w-3.5 text-cu-text-muted" />
                PDF (.pdf)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  window.print();
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-cu-text hover:bg-cu-hover"
              >
                <Printer className="h-3.5 w-3.5 text-cu-text-muted" />
                Print
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ClickUp 4.0 Tiptap WYSIWYG Surface (dynamically loaded, ssr: false) */}
      {wysiwygOpen ? (
        <TiptapDocEditor
          initialHtml={blocksToHtml(blocks)}
          canEdit={canEdit}
          workspaceId={workspaceId}
          onHtmlChange={(_html, plainText) => {
            if (!canEdit) return;
            const clean = plainText.trim();
            if (!clean) return;
            setStatusMessage("Editing in rich WYSIWYG mode");
          }}
          onCreateTaskFromSelection={(quote) => {
            if (!quote.trim() || !canEdit) return;
            void createTaskFromDocSelection(workspaceId, docId, pageId, quote.trim())
              .then(() => setStatusMessage(`Task created: "${quote.trim().slice(0, 48)}"`))
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the task."));
          }}
          onEmbedList={(listId) => insert({ type: "embed_view", listId, mode: "list" })}
        />
      ) : null}

      {/* Rendered & Inline-Editable Blocks Canvas */}
      <div data-testid="doc-print" className="min-h-[120px] space-y-2.5">
        {blocks.length === 0 ? (
          <p className="text-sm text-cu-text-muted italic">
            Start typing below, use / for commands (/h1, /h2, /h3, /bullet, /table), or @ to mention tasks & people.
          </p>
        ) : (
          blocks.map((block, index) => (
            <div key={`${block.type}-${index}`} className="group/blk relative flex items-start gap-2 rounded-md px-1 py-0.5 hover:bg-cu-hover/40">
              <div className="min-w-0 flex-1">
                {editingIndex === index && canEdit && "text" in block ? (
                  <input
                    autoFocus
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    onBlur={() => {
                      setEditingIndex(null);
                      if (containsBlockedMarkup(editingText)) {
                        setError("Script and iframe markup is not allowed.");
                        return;
                      }
                      if (editingText !== block.text) {
                        updateBlock(index, { ...block, text: editingText });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        setEditingIndex(null);
                      }
                    }}
                    className="w-full rounded border border-cu-accent bg-cu-page px-2 py-1 text-sm text-cu-text focus:outline-none"
                  />
                ) : (
                  <div
                    onClick={() => {
                      if (canEdit && "text" in block) {
                        setEditingIndex(index);
                        setEditingText(block.text);
                      }
                    }}
                    className={canEdit && "text" in block ? "cursor-text" : ""}
                  >
                    <BlockView
                      block={block}
                      quotes={quotes}
                      workspaceId={workspaceId}
                      canEdit={canEdit}
                      onUpdateBlock={(nextBlock) => updateBlock(index, nextBlock)}
                      onRemoveBlock={() => removeBlock(index)}
                      onToggleCheck={
                        canEdit && block.type === "check"
                          ? () => updateBlock(index, { ...block, checked: !block.checked })
                          : undefined
                      }
                    />
                  </div>
                )}
              </div>
              {canEdit && (
                <button
                  type="button"
                  aria-label="Remove block"
                  onClick={() => removeBlock(index)}
                  className="opacity-0 group-hover/blk:opacity-100 mt-1 rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500 transition-opacity"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Slash Command / Mention Input */}
      <div className="relative">
        <input
          data-testid="doc-page-body"
          aria-label="Page body"
          value={draft}
          disabled={!canEdit}
          placeholder="Type / for blocks (/h1, /h2, /h3, /check...) or @ to mention"
          className="h-10 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none disabled:opacity-60"
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            setMentionQuery(value.startsWith("@") ? value.slice(1) : "");
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            const preview = linkPreview(pasted);
            if (!preview) return;
            event.preventDefault();
            insert({ type: "link", ...preview });
          }}
          onBlur={() => {
            if (!canEdit || !draft) return;
            if (containsBlockedMarkup(draft)) {
              setError("Script and iframe markup is not allowed.");
              return;
            }
            if (draft.startsWith("/") || draft.startsWith("@")) return;
            const preview = linkPreview(draft);
            if (preview) insert({ type: "link", ...preview });
            else insert({ type: "paragraph", text: draft });
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !canEdit) return;
            if (containsBlockedMarkup(draft)) {
              setError("Script and iframe markup is not allowed.");
              return;
            }
            const trimmed = draft.trim();
            if (trimmed.startsWith("/")) {
              const spaceIdx = trimmed.indexOf(" ");
              const command = (spaceIdx === -1 ? trimmed.slice(1) : trimmed.slice(1, spaceIdx)).toLowerCase();
              const restText = spaceIdx === -1 ? (command === "h1" || command === "h2" || command === "h3" || command === "heading" ? "Heading" : "") : trimmed.slice(spaceIdx + 1).trim();
              const block = slashBlock(command, restText);
              if (block) {
                event.preventDefault();
                insert(block);
              }
            } else if (trimmed) {
              event.preventDefault();
              const preview = linkPreview(trimmed);
              if (preview) insert({ type: "link", ...preview });
              else insert({ type: "paragraph", text: trimmed });
            }
          }}
        />

        {draft.startsWith("/") ? (
          <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-xl border border-cu-border bg-cu-elevated p-2 shadow-xl">
            {COMMANDS.filter(
              (c) =>
                draft === "/" ||
                c.id.startsWith(draft.slice(1).toLowerCase()) ||
                c.label.toLowerCase().includes(draft.slice(1).toLowerCase())
            ).map((command) => {
              const Icon = command.icon;
              return (
                <button
                  key={command.id}
                  type="button"
                  data-testid={`slash-${command.id}`}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-cu-text hover:bg-cu-accent-soft hover:text-cu-accent-text transition-colors"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const defaultText =
                      command.id === "heading" || command.id === "h1" || command.id === "h2" || command.id === "h3"
                        ? "Heading"
                        : "";
                    const block = slashBlock(command.id, defaultText);
                    if (block) insert(block);
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
                  <span className="truncate font-medium">{command.label}</span>
                  <span className="ml-auto text-[10px] text-cu-text-muted">{command.hint}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {mentionQuery ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-xl border border-cu-border bg-cu-elevated p-2.5 shadow-xl text-xs">
            {choices.users.map((person) => (
              <button
                key={person.id}
                type="button"
                data-testid="mention-user"
                data-id={person.id}
                className="rounded-md bg-cu-surface px-2 py-1 text-cu-text hover:bg-cu-accent-soft hover:text-cu-accent-text"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert({ type: "mention", kind: "user", id: person.id, label: person.label })}
              >
                @{person.label}
              </button>
            ))}
            {choices.tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                data-testid="mention-task"
                data-id={task.id}
                className="rounded-md bg-cu-surface px-2 py-1 text-cu-text hover:bg-cu-accent-soft hover:text-cu-accent-text"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert({ type: "mention", kind: "task", id: task.id, label: task.label })}
              >
                Task: {task.label}
              </button>
            ))}
            {choices.docs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                data-testid="mention-doc"
                data-id={doc.id}
                className="rounded-md bg-cu-surface px-2 py-1 text-cu-text hover:bg-cu-accent-soft hover:text-cu-accent-text"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert({ type: "mention", kind: "doc", id: doc.id, label: doc.label })}
              >
                Doc: {doc.label}
              </button>
            ))}
            {choices.users.length === 0 && choices.tasks.length === 0 && choices.docs.length === 0 && (
              <span className="text-cu-text-muted">No matching people, tasks, or docs.</span>
            )}
          </div>
        ) : null}
      </div>

      {/* Inline Comments Section */}
      {commentsAside ? null : (
      <div className="rounded-xl border border-cu-border bg-cu-surface p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <MessageSquarePlus className="h-4 w-4 text-cu-text-muted shrink-0" />
          <input
            data-testid="doc-inline-comment"
            aria-label="Inline comment"
            value={comment}
            disabled={!canComment}
            placeholder={canComment ? "Add inline comment on selected text or first block..." : "Comment permission required"}
            onChange={(event) => setComment(event.target.value)}
            className="h-8 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
          <button
            type="button"
            data-testid="doc-comment-add"
            disabled={!canComment}
            onClick={() => {
              const quote = selectedText() || blockLabel(blocks[0] || { type: "paragraph", text: "" });
              if (!quote.trim() || !comment.trim()) return;
              void addInlineComment(pageId, quote, comment)
                .then(() => {
                  setComment("");
                  return comments.refetch();
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not add the comment."));
            }}
            className="h-8 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
          >
            Add comment
          </button>
        </div>

        {(comments.data ?? []).length > 0 && (
          <div className="space-y-1 pt-1">
            {(comments.data ?? []).map((item) => (
              <p key={item.id} data-testid="doc-inline-comment-item" className="rounded-md bg-cu-page px-2.5 py-1.5 text-xs text-cu-text-secondary border border-cu-border">
                <span className="font-medium text-cu-text">“{item.quote}”</span> — {item.body}
              </p>
            ))}
          </div>
        )}
      </div>
      )}

      {statusMessage ? <p className="text-xs text-emerald-600">{statusMessage}</p> : null}
      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
    </div>
  );
}

function BlockView({
  block,
  quotes,
  workspaceId,
  canEdit,
  onUpdateBlock,
  onRemoveBlock,
  onToggleCheck,
}: {
  block: DocBlock;
  quotes: string[];
  workspaceId: string;
  canEdit: boolean;
  onUpdateBlock: (next: DocBlock) => void;
  onRemoveBlock: () => void;
  onToggleCheck?: () => void;
}) {
  if (block.type === "embed_view") {
    return (
      <EmbeddedListBlock
        workspaceId={workspaceId}
        listId={block.listId}
        mode={block.mode}
        canEdit={canEdit}
        onChangeMode={(mode) => onUpdateBlock({ ...block, mode })}
        onRemove={onRemoveBlock}
      />
    );
  }
  if (block.type === "toggle") {
    return (
      <details data-testid="doc-block-toggle" className="rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-sm text-cu-text">
        <summary className="cursor-pointer font-semibold text-cu-text">{anchored(block.text, quotes)}</summary>
        <p className="mt-1.5 text-xs text-cu-text-secondary">{anchored(block.content, quotes)}</p>
      </details>
    );
  }
  if (block.type === "heading") {
    const level = block.level ?? 1;
    const text = anchored(block.text || "Heading", quotes);
    if (level === 1) return <h1 data-testid="doc-block-heading" className="text-2xl font-bold tracking-tight text-cu-text">{text}</h1>;
    if (level === 3) return <h3 data-testid="doc-block-heading" className="text-base font-semibold text-cu-text">{text}</h3>;
    return <h2 data-testid="doc-block-heading" className="text-xl font-semibold text-cu-text">{text}</h2>;
  }
  if (block.type === "bullet") return <ul data-testid="doc-block-bullet" className="list-disc pl-5 text-sm text-cu-text"><li>{anchored(block.text, quotes)}</li></ul>;
  if (block.type === "number") return <ol data-testid="doc-block-number" className="list-decimal pl-5 text-sm text-cu-text"><li>{anchored(block.text, quotes)}</li></ol>;
  if (block.type === "check") {
    return (
      <label data-testid="doc-block-check" className="flex items-center gap-2 text-sm text-cu-text cursor-pointer">
        <input type="checkbox" checked={block.checked} onChange={onToggleCheck} readOnly={!onToggleCheck} className="rounded border-cu-border" />
        <span className={block.checked ? "line-through text-cu-text-muted" : ""}>{anchored(block.text, quotes)}</span>
      </label>
    );
  }
  if (block.type === "table") {
    return (
      <table data-testid="doc-block-table" className="w-full border-collapse text-sm">
        <tbody>
          {block.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="border border-cu-border px-2.5 py-1.5 text-cu-text">{anchored(cell, quotes)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (block.type === "columns") {
    return (
      <div data-testid="doc-block-columns" className="grid grid-cols-2 gap-3">
        {block.columns.map((column, index) => (
          <p key={index} className="rounded-lg border border-cu-border bg-cu-surface p-3 text-sm text-cu-text">{anchored(column, quotes)}</p>
        ))}
      </div>
    );
  }
  if (block.type === "callout") {
    return (
      <aside data-testid="doc-block-callout" className="rounded-lg border-l-4 border-cu-accent bg-cu-accent-soft px-3.5 py-2.5 text-sm text-cu-text">
        {anchored(block.text, quotes)}
      </aside>
    );
  }
  if (block.type === "code") {
    return <pre data-testid="doc-block-code" className="overflow-x-auto rounded-lg border border-cu-border bg-cu-surface p-3 font-mono text-xs text-cu-text">{anchored(block.text, quotes)}</pre>;
  }
  if (block.type === "latex") {
    return <p data-testid="doc-block-latex" className="rounded-lg border border-cu-border bg-cu-surface px-3 py-2 font-mono text-sm text-cu-text">{anchored(block.text, quotes)}</p>;
  }
  if (block.type === "mention") {
    return (
      <span
        data-testid={`doc-mention-${block.kind}`}
        data-id={block.id}
        data-label={block.label}
        className="inline-flex items-center rounded bg-cu-accent-soft px-1.5 py-0.5 text-xs font-medium text-cu-accent-text"
      >
        @{block.label}
      </span>
    );
  }
  if (block.type === "link") {
    return (
      <a data-testid="doc-link-preview" href={block.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-sm text-cu-accent-text hover:underline">
        {block.title}
      </a>
    );
  }
  return <p className="text-sm leading-relaxed text-cu-text">{anchored(block.text, quotes)}</p>;
}

function anchored(text: string, quotes: string[]) {
  const quote = quotes.find((item) => item && text.includes(item));
  if (!quote) return text;
  const index = text.indexOf(quote);
  return (
    <>
      {text.slice(0, index)}
      <mark data-testid="doc-comment-anchor" className="rounded bg-amber-200/80 px-0.5 text-gray-900">
        {quote}
      </mark>
      {text.slice(index + quote.length)}
    </>
  );
}

function blockLabel(block: DocBlock): string {
  if (block.type === "table") return block.rows.flat().join(" ");
  if (block.type === "columns") return block.columns.join(" ");
  if (block.type === "toggle") return `${block.text} ${block.content}`;
  if (block.type === "embed_view") return `Embedded ${block.mode} view`;
  if (block.type === "mention") return block.label;
  if (block.type === "link") return block.title;
  return block.text;
}
