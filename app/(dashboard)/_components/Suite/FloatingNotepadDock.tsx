"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckSquare, FileText, NotebookPen, Plus, Trash2, X } from "lucide-react";
import { createDoc } from "@/lib/supabase/docs";
import { createQuickTask } from "@/lib/supabase/suite";

type NoteEntry = {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
};

export function FloatingNotepadDock({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [activeId, setActiveId] = useState("");
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);
  const storageKey = workspaceId ? `cu_notepad_${workspaceId}` : "cu_notepad_default";

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as NoteEntry[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setNotes(parsed);
        setActiveId(parsed[0].id);
      } else {
        setNotes([]);
        setActiveId("");
      }
    } catch {
      setNotes([]);
    }
  }, [storageKey]);

  const persist = (next: NoteEntry[]) => {
    setNotes(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const addNote = () => {
    const entry: NoteEntry = {
      id: crypto.randomUUID(),
      title: `Note ${notes.length + 1}`,
      body: "",
      updatedAt: new Date().toISOString(),
    };
    const next = [entry, ...notes];
    persist(next);
    setActiveId(entry.id);
  };

  const active = notes.find((n) => n.id === activeId) ?? notes[0] ?? null;

  if (!workspaceId) return null;

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="notepad-dock-toggle"
        aria-label="Notepad"
        title="Notepad"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors ${
          open
            ? "bg-cu-accent text-white"
            : "text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text"
        }`}
      >
        <NotebookPen className="h-3.5 w-3.5" />
      </button>

      {open ? (
        <div
          data-testid="notepad-dock-panel"
          className="fixed bottom-3 right-3 z-50 flex w-80 max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-cu-border bg-cu-elevated shadow-cu-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-3 py-2">
            <span className="flex items-center gap-1.5 font-semibold text-cu-text">
              <NotebookPen className="h-3.5 w-3.5 text-cu-accent-text" />
              Notepad
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="New note"
                onClick={addNote}
                className="inline-flex h-6 items-center gap-0.5 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text hover:bg-cu-hover"
              >
                <Plus className="h-3 w-3" /> New
              </button>
              <button
                type="button"
                aria-label="Close notepad"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-cu-text-muted hover:text-cu-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {notice ? (
            <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <span>
                {notice.text}{" "}
                {notice.href ? (
                  <Link href={notice.href} className="font-semibold underline">
                    Open
                  </Link>
                ) : null}
              </span>
              <button type="button" onClick={() => setNotice(null)}>
                ×
              </button>
            </div>
          ) : null}

          {notes.length > 0 ? (
            <div className="flex gap-1 overflow-x-auto border-b border-cu-border bg-cu-surface/50 px-2 py-1.5">
              {notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setActiveId(n.id)}
                  className={`shrink-0 rounded px-2 py-0.5 text-[11px] ${
                    active?.id === n.id
                      ? "bg-cu-accent-soft font-semibold text-cu-accent-text"
                      : "text-cu-text-secondary hover:bg-cu-hover"
                  }`}
                >
                  {n.title || "Note"}
                </button>
              ))}
            </div>
          ) : null}

          {active ? (
            <div className="p-3 space-y-2">
              <input
                value={active.title}
                onChange={(e) =>
                  persist(
                    notes.map((n) =>
                      n.id === active.id
                        ? { ...n, title: e.target.value, updatedAt: new Date().toISOString() }
                        : n
                    )
                  )
                }
                aria-label="Note title"
                className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-xs font-semibold text-cu-text focus:border-cu-accent focus:outline-none"
              />
              <textarea
                value={active.body}
                onChange={(e) =>
                  persist(
                    notes.map((n) =>
                      n.id === active.id
                        ? { ...n, body: e.target.value, updatedAt: new Date().toISOString() }
                        : n
                    )
                  )
                }
                placeholder="Jot quick scratchpad notes…"
                className="h-36 w-full resize-none rounded border border-cu-border bg-cu-page p-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              />
              <div className="flex items-center justify-between gap-1 pt-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      void createQuickTask(workspaceId, active.title || "Note task", active.body).then((t) =>
                        setNotice({ text: "Converted to Task.", href: `/t/${t.id}` })
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                  >
                    <CheckSquare className="h-3 w-3 text-cu-accent-text" /> Task
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void createDoc(workspaceId, active.title || "Note Doc", "doc", { visibility: "private" }).then((d) =>
                        setNotice({ text: "Converted to Doc.", href: `/${workspaceId}/docs/${d.id}` })
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                  >
                    <FileText className="h-3 w-3 text-cu-accent-text" /> Doc
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Delete note"
                  onClick={() => {
                    const remaining = notes.filter((n) => n.id !== active.id);
                    persist(remaining);
                    setActiveId(remaining[0]?.id ?? "");
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border text-cu-text-muted hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-cu-text-muted space-y-2">
              <p>Quick personal scratchpad.</p>
              <button
                type="button"
                onClick={addNote}
                className="rounded-md bg-cu-accent px-3 py-1.5 font-semibold text-white"
              >
                Create first note
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
