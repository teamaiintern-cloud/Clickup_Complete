"use client";

import { useEffect, useState } from "react";
import { HelpCircle } from "lucide-react";
import { CuDialog } from "@/components/ui/CuDialog";

const SHORTCUTS = [
  ["?", "Open keyboard shortcuts"],
  ["Ctrl / ⌘ + K", "Open Command Center"],
  ["Ctrl / ⌘ + \\", "Toggle sidebar"],
  ["c", "Quick create task"],
  ["/", "Search workspace"],
  ["g then h", "Go to Home"],
  ["g then i", "Go to Inbox"],
  ["g then d", "Go to Docs"],
  ["Esc", "Close active modal or popover"],
];

export function ShortcutsModal() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
        className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text transition-colors sm:flex"
        onClick={() => setOpen(true)}
      >
        <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
      </button>
      <CuDialog
        open={open}
        onOpenChange={setOpen}
        title="Keyboard shortcuts"
        description="Navigate ClickUp 4.0 without leaving the keyboard."
        contentClassName="max-w-sm"
      >
        <ul className="divide-y divide-cu-border-subtle px-4 py-2 text-[12px] text-cu-text-secondary">
          {SHORTCUTS.map(([key, label]) => (
            <li key={key} className="flex items-center justify-between gap-3 py-2">
              <span>{label}</span>
              <kbd className="shrink-0 rounded-[4px] border border-cu-border bg-cu-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-cu-text">
                {key}
              </kbd>
            </li>
          ))}
        </ul>
      </CuDialog>
    </>
  );
}
