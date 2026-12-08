"use client";

import { useState } from "react";
import { Icons } from "@/icons/icons";
import { useTheme } from "@/context/ThemeProvider/ThemeProvider";
import SearchResults from "./components/SearchResults/SearchResults";

interface SearchModalProps {
  onClose?: () => void;
}

export default function SearchModal({ onClose }: SearchModalProps) {
  const [query, setQuery] = useState("");
  const [filterKind, setFilterKind] = useState<"all" | "task" | "list" | "space" | "subtask" | "comment" | "doc" | "person">("all");
  const [assigneeId, setAssigneeId] = useState("");
  const { mode, setMode } = useTheme();
  const normalized = query.trim().toLowerCase();
  const commands = [
    { id: "new-task", label: "Create Task", keywords: "new create task", action: () => window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Task" })) },
    { id: "new-doc", label: "Create Doc", keywords: "new create doc document", action: () => window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Doc" })) },
    { id: "new-reminder", label: "Create Reminder", keywords: "new create reminder", action: () => window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Reminder" })) },
    { id: "theme", label: mode === "dark" ? "Switch to light theme" : "Switch to dark theme", keywords: "theme dark light appearance", action: () => setMode(mode === "dark" ? "light" : "dark") },
    { id: "workspace", label: "Switch workspace", keywords: "switch workspace", action: () => window.dispatchEvent(new Event("cu:workspace-switcher")) },
  ].filter((command) => !normalized || `${command.label} ${command.keywords}`.toLowerCase().includes(normalized));

  const runCommand = (action: () => void) => {
    onClose?.();
    action();
  };

  return (
    <div className="flex max-h-[calc(100vh-32px)] w-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-cu-border">
        <Icons.SearchIcon className="text-[16px] text-cu-text-muted shrink-0" />
        <input
          data-testid="command-center-input"
          type="text"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search tasks, lists, and spaces, Docs, people, or run a command..."
          className="flex-1 min-w-0 bg-transparent text-sm font-medium text-cu-text placeholder:text-cu-text-muted focus:outline-none"
        />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-md p-1 text-cu-text-muted hover:bg-cu-hover"
          >
            <Icons.CloseIcon className="text-[14px]" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 px-4 py-2 border-b border-cu-border bg-cu-surface overflow-x-auto">
        {(
          [
            { id: "all", label: "All" },
            { id: "task", label: "Tasks" },
            { id: "list", label: "Lists" },
            { id: "space", label: "Spaces" },
            { id: "subtask", label: "Subtasks" },
            { id: "comment", label: "Comments" },
            { id: "doc", label: "Docs" },
            { id: "person", label: "People" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterKind(tab.id)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors shrink-0 ${
              filterKind === tab.id
                ? "bg-cu-accent text-white"
                : "text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            {tab.label}
          </button>
        ))}
        <input data-testid="search-assignee" aria-label="Assignee filter" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} placeholder="Assignee id" className="h-7 w-28 rounded border border-cu-border bg-cu-page px-1 text-xs text-cu-text" />
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar max-h-[min(520px,calc(100vh-150px))] p-2">
        {commands.length > 0 ? (
          <div className="mb-2 border-b border-cu-border pb-2" aria-label="Quick actions">
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">Quick actions</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {commands.map((command) => (
                <button key={command.id} type="button" data-testid={`command-${command.id}`} onClick={() => runCommand(command.action)} className="rounded-lg px-3 py-2 text-left text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text">
                  {command.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <SearchResults
          query={query}
          filterKind={filterKind}
          assigneeId={assigneeId}
          onRecent={setQuery}
          onSelect={onClose}
        />
      </div>
    </div>
  );
}
