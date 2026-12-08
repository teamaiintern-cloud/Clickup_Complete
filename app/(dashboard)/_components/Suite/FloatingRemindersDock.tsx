"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, Clock, Plus, Trash2, X } from "lucide-react";
import {
  createReminder,
  deleteReminder,
  listReminders,
  updateReminder,
} from "@/lib/supabase/productivity";

export function FloatingRemindersDock({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  const reminders = useQuery({
    queryKey: ["reminders", workspaceId],
    queryFn: () => listReminders(workspaceId),
    enabled: Boolean(workspaceId && open),
  });

  const activeReminders = (reminders.data ?? []).filter((r) => !r.completedAt);

  if (!workspaceId) return null;

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="reminders-dock-toggle"
        aria-label="Reminders"
        title="Reminders"
        onClick={() => setOpen((v) => !v)}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors ${
          open
            ? "bg-cu-accent text-white"
            : "text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text"
        }`}
      >
        <Bell className="h-3.5 w-3.5" />
      </button>

      {open ? (
        <div
          data-testid="reminders-dock-panel"
          className="fixed bottom-3 right-3 z-50 flex w-80 max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-cu-border bg-cu-elevated shadow-cu-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-3 py-2">
            <span className="flex items-center gap-1.5 font-semibold text-cu-text">
              <Bell className="h-3.5 w-3.5 text-cu-accent-text" />
              Reminders ({activeReminders.length})
            </span>
            <button
              type="button"
              aria-label="Close reminders"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-cu-text-muted hover:text-cu-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <form
            className="flex gap-1.5 border-b border-cu-border p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return;
              setError("");
              void createReminder({
                workspaceId,
                title: title.trim(),
                remindAt: new Date(Date.now() + 3600 * 1000).toISOString(),
              })
                .then(() => {
                  setTitle("");
                  return queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] });
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not add reminder."));
            }}
          >
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Quick reminder (+1h)…"
              aria-label="Quick reminder"
              className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-7 items-center gap-0.5 rounded bg-cu-accent px-2 font-semibold text-white"
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          </form>

          {error ? <p className="px-3 pt-2 text-[11px] text-red-600">{error}</p> : null}

          <ul className="max-h-64 divide-y divide-cu-border overflow-y-auto p-2 custom-scrollbar">
            {activeReminders.length === 0 ? (
              <li className="py-6 text-center text-cu-text-muted">No active reminders.</li>
            ) : (
              activeReminders.map((rem) => (
                <li key={rem.id} className="flex items-center justify-between gap-2 py-2 px-1">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-cu-text">{rem.title}</p>
                    <p className="text-[10px] text-cu-text-muted">
                      {new Date(rem.remindAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title="Snooze 1 day"
                      onClick={() =>
                        void updateReminder(rem.id, {
                          snoozedUntil: new Date(Date.now() + 86400 * 1000).toISOString(),
                        }).then(() => queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }))
                      }
                      className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                    >
                      <Clock className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Complete"
                      onClick={() =>
                        void updateReminder(rem.id, { completedAt: new Date().toISOString() }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                      className="rounded p-1 text-emerald-600 hover:bg-cu-hover"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() =>
                        void deleteReminder(rem.id, rem.attachmentPath).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                      className="rounded p-1 text-cu-text-muted hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
