"use client";

import { useState } from "react";
import { Bookmark, Filter, Plus, RotateCcw, Trash2, X } from "lucide-react";
import {
  DASHBOARD_FILTER_FIELDS,
  EMPTY_FILTER_TREE,
  type DashboardFilterField,
  type DashboardFilterGroup,
  type DashboardFilterOperator,
  type DashboardFilterTree,
} from "@/lib/dashboards/filters";
import type { DashboardFilterTemplate } from "@/lib/supabase/dashboardsV2";

export default function DashboardFilterBuilder({
  title = "Dashboard Filters",
  initialTree,
  people = [],
  savedTemplates = [],
  onApply,
  onSaveTemplate,
  onClose,
}: {
  title?: string;
  initialTree: DashboardFilterTree;
  people?: Array<{ id: string; name: string }>;
  savedTemplates?: DashboardFilterTemplate[];
  onApply: (next: DashboardFilterTree) => void;
  onSaveTemplate?: (name: string, tree: DashboardFilterTree) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<DashboardFilterTree>(() =>
    initialTree.groups.length > 0
      ? structuredClone(initialTree)
      : {
          combinator: "AND",
          groups: [
            {
              id: crypto.randomUUID(),
              combinator: "AND",
              rules: [{ id: crypto.randomUUID(), field: "status", operator: "eq", value: "todo" }],
            },
          ],
        }
  );
  const [templateName, setTemplateName] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  const addGroup = () => {
    setDraft((prev) => ({
      ...prev,
      groups: [
        ...prev.groups,
        {
          id: crypto.randomUUID(),
          combinator: "OR",
          rules: [{ id: crypto.randomUUID(), field: "priority", operator: "eq", value: "high" }],
        },
      ],
    }));
  };

  const addRule = (groupId: string) => {
    setDraft((prev) => ({
      ...prev,
      groups: prev.groups.map((g) =>
        g.id === groupId
          ? {
              ...g,
              rules: [...g.rules, { id: crypto.randomUUID(), field: "status", operator: "eq", value: "in_progress" }],
            }
          : g
      ),
    }));
  };

  const updateGroup = (groupId: string, updater: (g: DashboardFilterGroup) => DashboardFilterGroup) => {
    setDraft((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (g.id === groupId ? updater(g) : g)),
    }));
  };

  const removeGroup = (groupId: string) => {
    setDraft((prev) => ({ ...prev, groups: prev.groups.filter((g) => g.id !== groupId) }));
  };

  return (
    <div
      data-testid="dashboard-filter-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-elevated text-xs shadow-cu-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-4 py-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-cu-accent-text" />
            <h3 className="text-sm font-semibold text-cu-text">{title}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-cu-text-muted hover:text-cu-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 custom-scrollbar">
          {/* Saved Templates Bar */}
          {savedTemplates.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-2.5 py-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-cu-text-muted">
                <Bookmark className="h-3 w-3" /> Templates:
              </span>
              {savedTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setDraft(structuredClone(tpl.filters))}
                  className="rounded-full border border-cu-border bg-cu-page px-2.5 py-0.5 text-[11px] font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          ) : null}

          {/* Root Combinator */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-medium text-cu-text-secondary">Match filter groups using</span>
              <select
                data-testid="filter-root-combinator"
                value={draft.combinator}
                onChange={(e) => setDraft((prev) => ({ ...prev, combinator: e.target.value as "AND" | "OR" }))}
                className="h-7 rounded border border-cu-border bg-cu-page px-2 text-xs font-semibold text-cu-text"
              >
                <option value="AND">AND (All groups)</option>
                <option value="OR">OR (Any group)</option>
              </select>
            </div>
            <button
              type="button"
              data-testid="filter-add-group"
              onClick={addGroup}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-accent-text hover:bg-cu-hover"
            >
              <Plus className="h-3.5 w-3.5" /> Add Filter Group
            </button>
          </div>

          {/* Nested Filter Groups */}
          {draft.groups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-cu-border p-6 text-center text-cu-text-muted">
              No active filters. Add a filter group to narrow tasks across all cards.
            </p>
          ) : (
            draft.groups.map((group, gIdx) => (
              <div
                key={group.id}
                data-testid="filter-group"
                className="space-y-2 rounded-xl border border-cu-border bg-cu-surface p-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase text-cu-text-muted">
                      Group {gIdx + 1}
                    </span>
                    <select
                      data-testid={`filter-group-combinator-${gIdx}`}
                      value={group.combinator}
                      onChange={(e) =>
                        updateGroup(group.id, (g) => ({
                          ...g,
                          combinator: e.target.value as "AND" | "OR",
                        }))
                      }
                      className="h-6 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] font-semibold text-cu-text"
                    >
                      <option value="AND">AND</option>
                      <option value="OR">OR</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid={`filter-add-rule-${gIdx}`}
                      onClick={() => addRule(group.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-cu-accent-text hover:underline"
                    >
                      <Plus className="h-3 w-3" /> Add Criterion
                    </button>
                    <button
                      type="button"
                      onClick={() => removeGroup(group.id)}
                      className="rounded p-1 text-cu-text-muted hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {group.rules.map((rule, rIdx) => (
                  <div key={rule.id} className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Group ${gIdx + 1} field ${rIdx + 1}`}
                      value={rule.field}
                      onChange={(e) =>
                        updateGroup(group.id, (g) => ({
                          ...g,
                          rules: g.rules.map((r) =>
                            r.id === rule.id ? { ...r, field: e.target.value as DashboardFilterField } : r
                          ),
                        }))
                      }
                      className="h-8 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                    >
                      {DASHBOARD_FILTER_FIELDS.map((f) => (
                        <option key={f.field} value={f.field}>
                          {f.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Group ${gIdx + 1} operator ${rIdx + 1}`}
                      value={rule.operator}
                      onChange={(e) =>
                        updateGroup(group.id, (g) => ({
                          ...g,
                          rules: g.rules.map((r) =>
                            r.id === rule.id ? { ...r, operator: e.target.value as DashboardFilterOperator } : r
                          ),
                        }))
                      }
                      className="h-8 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                    >
                      <option value="eq">is</option>
                      <option value="neq">is not</option>
                      <option value="contains">contains</option>
                      <option value="is_set">is set</option>
                      <option value="is_empty">is empty</option>
                      <option value="gt">greater than</option>
                      <option value="lt">less than</option>
                    </select>

                    {rule.operator !== "is_set" && rule.operator !== "is_empty" ? (
                      rule.field === "status" ? (
                        <select
                          aria-label={`Group ${gIdx + 1} value ${rIdx + 1}`}
                          value={rule.value}
                          onChange={(e) =>
                            updateGroup(group.id, (g) => ({
                              ...g,
                              rules: g.rules.map((r) => (r.id === rule.id ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                          className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                        >
                          <option value="todo">To do</option>
                          <option value="in_progress">In progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      ) : rule.field === "priority" ? (
                        <select
                          aria-label={`Group ${gIdx + 1} value ${rIdx + 1}`}
                          value={rule.value}
                          onChange={(e) =>
                            updateGroup(group.id, (g) => ({
                              ...g,
                              rules: g.rules.map((r) => (r.id === rule.id ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                          className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                        >
                          <option value="urgent">Urgent</option>
                          <option value="high">High</option>
                          <option value="normal">Normal</option>
                          <option value="low">Low</option>
                          <option value="none">None</option>
                        </select>
                      ) : rule.field === "assignee" || rule.field === "created_by" ? (
                        <select
                          aria-label={`Group ${gIdx + 1} value ${rIdx + 1}`}
                          value={rule.value}
                          onChange={(e) =>
                            updateGroup(group.id, (g) => ({
                              ...g,
                              rules: g.rules.map((r) => (r.id === rule.id ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                          className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                        >
                          <option value="">Choose person…</option>
                          {people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          aria-label={`Group ${gIdx + 1} value ${rIdx + 1}`}
                          value={rule.value}
                          onChange={(e) =>
                            updateGroup(group.id, (g) => ({
                              ...g,
                              rules: g.rules.map((r) => (r.id === rule.id ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                          placeholder="Value…"
                          className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                        />
                      )
                    ) : null}

                    <button
                      type="button"
                      onClick={() =>
                        updateGroup(group.id, (g) => ({
                          ...g,
                          rules: g.rules.filter((r) => r.id !== rule.id),
                        }))
                      }
                      className="rounded p-1 text-cu-text-muted hover:text-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}

          {/* Save as Filter Template */}
          {onSaveTemplate ? (
            <div className="flex items-center gap-2 border-t border-cu-border pt-3">
              <input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Save current filter as template name…"
                className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text"
              />
              <button
                type="button"
                disabled={savingTpl || !templateName.trim()}
                onClick={() => {
                  setSavingTpl(true);
                  void onSaveTemplate(templateName.trim(), draft)
                    .then(() => setTemplateName(""))
                    .finally(() => setSavingTpl(false));
                }}
                className="h-8 rounded-md border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text hover:bg-cu-hover disabled:opacity-50"
              >
                Save Template
              </button>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-cu-border bg-cu-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDraft(structuredClone(initialTree))}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text-secondary hover:bg-cu-hover"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
            <button
              type="button"
              data-testid="filter-clear-all"
              onClick={() => {
                setDraft(EMPTY_FILTER_TREE);
                onApply(EMPTY_FILTER_TREE);
                onClose();
              }}
              className="h-8 rounded-md px-2.5 text-xs text-red-500 hover:bg-red-500/10"
            >
              Clear All
            </button>
          </div>
          <button
            type="button"
            data-testid="filter-apply-btn"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="h-8 rounded-md bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover"
          >
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  );
}
