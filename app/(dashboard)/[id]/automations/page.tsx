"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Zap,
  Plus,
  Trash2,
  History,
  Sparkles,
  Send,
  Edit3,
  CheckCircle2,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  AutomationActionV2,
  AutomationConditionRule,
  AutomationV2,
  deleteAutomationV2,
  listAutomationRunsV2,
  listAutomationsV2,
  listAutomationTemplatesV2,
  saveAutomationV2,
  toggleAutomationV2,
} from "@/lib/supabase/phase5";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

const TRIGGER_LABELS: Record<AutomationV2["triggerKind"], string> = {
  task_created: "When a task is created",
  status_changed: "When task status changes",
  priority_changed: "When task priority changes",
  assignee_changed: "When assignee changes",
};

export default function AutomationsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"rules" | "templates" | "history">("rules");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Visual rule builder state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [triggerKind, setTriggerKind] = useState<AutomationV2["triggerKind"]>("status_changed");
  const [combinator, setCombinator] = useState<"AND" | "OR">("AND");
  const [rules, setRules] = useState<AutomationConditionRule[]>([
    { field: "status", operator: "eq", value: "in_progress" },
  ]);
  const [actions, setActions] = useState<AutomationActionV2[]>([
    { type: "comment", body: "Status changed — automation fired." },
  ]);

  const automations = useQuery({
    queryKey: ["automationsV2", workspaceId],
    queryFn: () => listAutomationsV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["autoPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const templates = useQuery({
    queryKey: ["automationTemplatesV2"],
    queryFn: () => listAutomationTemplatesV2(),
  });

  const autoIds = useMemo(() => (automations.data ?? []).map((a) => a.id), [automations.data]);
  const runs = useQuery({
    queryKey: ["automationRunsV2", autoIds.join(",")],
    queryFn: () => listAutomationRunsV2(autoIds),
    enabled: autoIds.length > 0,
  });

  const autoNameMap = useMemo(
    () => new Map((automations.data ?? []).map((a) => [a.id, a.name])),
    [automations.data]
  );

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["automationsV2", workspaceId] });
    await queryClient.invalidateQueries({ queryKey: ["automationRunsV2"] });
  };

  const resetBuilder = () => {
    setEditingId(undefined);
    setName("");
    setTriggerKind("status_changed");
    setCombinator("AND");
    setRules([{ field: "status", operator: "eq", value: "in_progress" }]);
    setActions([{ type: "comment", body: "Status changed — automation fired." }]);
  };

  const loadForEdit = (auto: AutomationV2) => {
    setEditingId(auto.id);
    setName(auto.name);
    setTriggerKind(auto.triggerKind);
    setCombinator(auto.conditions.combinator);
    setRules(
      auto.conditions.rules.length > 0
        ? auto.conditions.rules
        : [{ field: "status", operator: "eq", value: "in_progress" }]
    );
    setActions(auto.actions.length > 0 ? auto.actions : [{ type: "comment", body: "Automated update" }]);
    setTab("rules");
  };

  const dispatchWebhooks = async () => {
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/webhooks/dispatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId }),
      });
      const data = (await res.json()) as { dispatched?: number; blocked?: number; failed?: number; error?: string };
      if (!res.ok) throw new Error(data.error || "Webhook dispatch failed.");
      setNotice(
        `Webhook runner: ${data.dispatched ?? 0} delivered, ${data.blocked ?? 0} SSRF-blocked, ${data.failed ?? 0} failed.`
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not run webhook dispatcher.");
    }
  };

  return (
    <HubFrame
      title="Automations"
      subtitle="Visual When + If (AND/OR) -> Then multi-action workflow builder, template gallery, and run history."
      error={error}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface p-0.5 text-xs">
            <button
              type="button"
              data-testid="auto-tab-rules"
              className={`rounded px-2.5 py-1 font-medium ${tab === "rules" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("rules")}
            >
              Rules ({(automations.data ?? []).length})
            </button>
            <button
              type="button"
              data-testid="auto-tab-templates"
              className={`rounded px-2.5 py-1 font-medium ${tab === "templates" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("templates")}
            >
              Templates ({(templates.data ?? []).length})
            </button>
            <button
              type="button"
              data-testid="auto-tab-history"
              className={`rounded px-2.5 py-1 font-medium ${tab === "history" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("history")}
            >
              Run History ({(runs.data ?? []).length})
            </button>
          </div>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
            onClick={() => void dispatchWebhooks()}
          >
            <Send className="h-3.5 w-3.5" /> Dispatch Webhooks
          </button>
        </div>
      }
    >
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          {notice}
        </div>
      ) : null}

      {tab === "rules" ? (
        <>
          {/* Visual Rule Builder */}
          <form
            data-testid="automation-builder"
            className="mb-5 space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              void saveAutomationV2({
                id: editingId,
                workspaceId,
                name: name.trim() || "New Automation",
                triggerKind,
                conditions: {
                  combinator,
                  rules: rules.filter((r) => r.value.trim() !== ""),
                },
                actions,
              })
                .then(() => {
                  resetBuilder();
                  return refresh();
                })
                .catch((c) => setError(c instanceof Error ? c.message : "Could not save automation."));
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-cu-accent-text">
                <Zap className="h-4 w-4" />
                {editingId ? "Edit Automation Rule" : "Build New Automation"}
              </div>
              {editingId ? (
                <button type="button" className="text-xs text-cu-text-muted hover:underline" onClick={resetBuilder}>
                  Cancel edit
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                className={`${fieldClass} min-w-[220px] flex-1`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Automation name (e.g. Escalate In Progress tasks)"
                aria-label="Automation name"
                required
              />
              <select
                className={fieldClass}
                value={triggerKind}
                onChange={(e) => setTriggerKind(e.target.value as AutomationV2["triggerKind"])}
                aria-label="Trigger"
              >
                {Object.entries(TRIGGER_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            {/* IF Conditions (AND/OR) */}
            <div className="rounded-lg border border-cu-border bg-cu-page p-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-cu-text">
                  <span>IF Conditions match</span>
                  <select
                    className={`${fieldClass} h-7`}
                    value={combinator}
                    onChange={(e) => setCombinator(e.target.value as "AND" | "OR")}
                    aria-label="Condition combinator"
                  >
                    <option value="AND">ALL (AND)</option>
                    <option value="OR">ANY (OR)</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-cu-accent-text hover:underline"
                  onClick={() => setRules((prev) => [...prev, { field: "priority", operator: "eq", value: "high" }])}
                >
                  <Plus className="h-3 w-3" /> Add condition
                </button>
              </div>
              <div className="space-y-2">
                {rules.map((rule, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <select
                      className={`${fieldClass} h-8`}
                      value={rule.field}
                      aria-label={`Condition field ${idx + 1}`}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, field: e.target.value as AutomationConditionRule["field"] } : r))
                        )
                      }
                    >
                      <option value="status">Status</option>
                      <option value="priority">Priority</option>
                      <option value="task_name">Task name</option>
                    </select>
                    <select
                      className={`${fieldClass} h-8`}
                      value={rule.operator}
                      aria-label={`Condition operator ${idx + 1}`}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, operator: e.target.value as AutomationConditionRule["operator"] } : r
                          )
                        )
                      }
                    >
                      <option value="eq">is</option>
                      <option value="neq">is not</option>
                      <option value="contains">contains</option>
                    </select>
                    <input
                      className={`${fieldClass} h-8 flex-1`}
                      value={rule.value}
                      aria-label={`Condition value ${idx + 1}`}
                      placeholder="todo, in_progress, completed, urgent…"
                      onChange={(e) =>
                        setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                      }
                    />
                    {rules.length > 1 ? (
                      <button
                        type="button"
                        className="rounded p-1 text-cu-text-muted hover:text-red-500"
                        onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* THEN Multi-Action Chain */}
            <div className="rounded-lg border border-cu-border bg-cu-page p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-cu-text">THEN Execute Actions (in order)</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-cu-accent-text hover:underline"
                  onClick={() => setActions((prev) => [...prev, { type: "set_priority", priority: "high" }])}
                >
                  <Plus className="h-3 w-3" /> Add action
                </button>
              </div>
              <div className="space-y-2">
                {actions.map((act, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <select
                      className={`${fieldClass} h-8`}
                      value={act.type}
                      aria-label={`Action type ${idx + 1}`}
                      onChange={(e) => {
                        const nextType = e.target.value as AutomationActionV2["type"];
                        const defaults: Record<AutomationActionV2["type"], AutomationActionV2> = {
                          comment: { type: "comment", body: "Automation triggered." },
                          set_priority: { type: "set_priority", priority: "urgent" },
                          set_status: { type: "set_status", status: "in_progress" },
                          add_tag: { type: "add_tag", tag: "automated" },
                          assign: { type: "assign", user_id: people.data?.[0]?.id ?? "" },
                          inbox: { type: "inbox", user_id: people.data?.[0]?.id ?? "", title: "Automation alert" },
                        };
                        setActions((prev) => prev.map((a, i) => (i === idx ? defaults[nextType] : a)));
                      }}
                    >
                      <option value="comment">Post comment</option>
                      <option value="set_priority">Change priority</option>
                      <option value="set_status">Change status</option>
                      <option value="add_tag">Add tag</option>
                      <option value="assign">Assign member</option>
                      <option value="inbox">Send Inbox notification</option>
                    </select>

                    {act.type === "comment" ? (
                      <input
                        className={`${fieldClass} h-8 flex-1`}
                        value={act.body}
                        placeholder="Comment text"
                        onChange={(e) =>
                          setActions((prev) => prev.map((a, i) => (i === idx ? { type: "comment", body: e.target.value } : a)))
                        }
                      />
                    ) : act.type === "set_priority" ? (
                      <select
                        className={`${fieldClass} h-8`}
                        value={act.priority}
                        aria-label="Action priority"
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((a, i) => (i === idx ? { type: "set_priority", priority: e.target.value } : a))
                          )
                        }
                      >
                        <option value="urgent">Urgent</option>
                        <option value="high">High</option>
                        <option value="normal">Normal</option>
                        <option value="low">Low</option>
                      </select>
                    ) : act.type === "set_status" ? (
                      <select
                        className={`${fieldClass} h-8`}
                        value={act.status}
                        aria-label="Action status"
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((a, i) => (i === idx ? { type: "set_status", status: e.target.value } : a))
                          )
                        }
                      >
                        <option value="todo">To do</option>
                        <option value="in_progress">In progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    ) : act.type === "add_tag" ? (
                      <input
                        className={`${fieldClass} h-8 flex-1`}
                        value={act.tag}
                        placeholder="Tag name"
                        onChange={(e) =>
                          setActions((prev) => prev.map((a, i) => (i === idx ? { type: "add_tag", tag: e.target.value } : a)))
                        }
                      />
                    ) : (
                      <select
                        className={`${fieldClass} h-8 flex-1`}
                        value={act.user_id}
                        aria-label="Action target member"
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((a, i) =>
                              i === idx
                                ? act.type === "assign"
                                  ? { type: "assign", user_id: e.target.value }
                                  : { type: "inbox", user_id: e.target.value, title: act.title }
                                : a
                            )
                          )
                        }
                      >
                        <option value="">Select member…</option>
                        {(people.data ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.signUpFullName || p.signUpEmail}
                          </option>
                        ))}
                      </select>
                    )}

                    {actions.length > 1 ? (
                      <button
                        type="button"
                        className="rounded p-1 text-cu-text-muted hover:text-red-500"
                        onClick={() => setActions((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <PrimaryButton type="submit">
                {editingId ? "Update automation" : "Save automation"}
              </PrimaryButton>
            </div>
          </form>

          {/* Existing Automations List */}
          {(automations.data ?? []).length === 0 ? (
            <EmptyCreate
              title="No automations yet"
              body="Build a rule above or install one from the Templates tab."
              label="Browse templates"
              onClick={() => setTab("templates")}
            />
          ) : (
            <ul className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
              {(automations.data ?? []).map((rule) => (
                <li
                  key={rule.id}
                  data-testid="automation-row"
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-cu-text">{rule.name}</span>
                      <span className="rounded-full bg-cu-hover px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                        {TRIGGER_LABELS[rule.triggerKind]}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-cu-text-muted">
                      IF ({rule.conditions.combinator}):{" "}
                      {rule.conditions.rules.length === 0
                        ? "Always"
                        : rule.conditions.rules.map((c) => `${c.field} ${c.operator} "${c.value}"`).join(` ${rule.conditions.combinator} `)}
                      {" → "}
                      THEN: {rule.actions.map((a) => a.type).join(", ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                        rule.enabled
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "bg-cu-hover text-cu-text-muted"
                      }`}
                      onClick={() =>
                        void toggleAutomationV2(rule.id, !rule.enabled)
                          .then(refresh)
                          .catch((c: unknown) => setError(c instanceof Error ? c.message : "Could not toggle rule."))
                      }
                    >
                      {rule.enabled ? "Active" : "Paused"}
                    </button>
                    <button
                      type="button"
                      aria-label="Edit rule"
                      className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                      onClick={() => loadForEdit(rule)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete rule"
                      className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                      onClick={() =>
                        void deleteAutomationV2(rule.id)
                          .then(refresh)
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not delete rule."))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {tab === "templates" ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(templates.data ?? []).map((tpl) => (
            <div key={tpl.id} className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-cu-accent/15 px-2 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                    {tpl.category}
                  </span>
                  <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" />
                </div>
                <h3 className="mt-2 text-sm font-semibold text-cu-text">{tpl.name}</h3>
                <p className="mt-1 text-xs text-cu-text-secondary">{tpl.description}</p>
              </div>
              <button
                type="button"
                className="mt-4 h-8 w-full rounded-md bg-cu-accent text-xs font-medium text-white hover:opacity-90"
                onClick={() => {
                  setError("");
                  void saveAutomationV2({
                    workspaceId,
                    name: tpl.name,
                    triggerKind: tpl.triggerKind,
                    conditions: tpl.conditions,
                    actions: tpl.actions,
                  })
                    .then(() => {
                      setNotice(`Installed automation "${tpl.name}".`);
                      setTab("rules");
                      return refresh();
                    })
                    .catch((c) => setError(c instanceof Error ? c.message : "Could not install template."));
                }}
              >
                Use Template
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="rounded-xl border border-cu-border bg-cu-surface p-4" data-testid="automation-run-history">
          <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <History className="h-3.5 w-3.5" /> Recent Automation Executions
          </h2>
          {(runs.data ?? []).length === 0 ? (
            <p className="text-xs text-cu-text-muted">
              No automation runs recorded yet. Update a task matching an active rule to see executions here.
            </p>
          ) : (
            <ul className="divide-y divide-cu-border text-xs">
              {(runs.data ?? []).map((run) => (
                <li key={run.id} data-testid="automation-run-row" className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="font-semibold text-cu-text">
                      {autoNameMap.get(run.automationId) ?? "Automation"}
                    </span>
                    <span className="text-cu-text-secondary">{run.detail}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
                    {run.actionsExecuted.length > 0 ? (
                      <span className="rounded bg-cu-hover px-1.5 py-0.5">{run.actionsExecuted.join(", ")}</span>
                    ) : null}
                    <span>{new Date(run.createdAt).toLocaleString()}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </HubFrame>
  );
}
