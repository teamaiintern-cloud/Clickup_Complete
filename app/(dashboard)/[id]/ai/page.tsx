"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  CheckCircle2,
  XCircle,
  RotateCcw,
  FileText,
  Wand2,
  Inbox,
  MessageSquare,
  Plus,
  Play,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  addAiMessage,
  createAiChat,
  createSkill,
  listAiChats,
  listAiMessages,
  listSkills,
} from "@/lib/supabase/shell";
import { listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  approveAiProposalRpc,
  createAiProposal,
  listAiProposals,
  rejectAiProposal,
  undoAiProposalRpc,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

type Citation = { type: "task" | "doc"; id: string; title: string; meta: string };

export default function AiHubPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"chat" | "inbox" | "writer" | "skills">("chat");
  const [provider, setProvider] = useState<"gemini" | "openai" | "anthropic">("gemini");
  const [selectedId, setSelectedId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);

  // AI Inbox proposal builder
  const [proposalTaskId, setProposalTaskId] = useState("");
  const [proposalAction, setProposalAction] = useState<"update_task_status" | "update_task_priority">("update_task_status");
  const [proposalTargetVal, setProposalTargetVal] = useState("completed");
  const [proposalMode, setProposalMode] = useState<"suggest" | "apply">("suggest");

  // AI Writer / Fields
  const [writerPrompt, setWriterPrompt] = useState("");
  const [writerTaskId, setWriterTaskId] = useState("");
  const [writerOutput, setWriterOutput] = useState("");

  // Skills
  const [skillTitle, setSkillTitle] = useState("");
  const [skillPrompt, setSkillPrompt] = useState("");

  const chats = useQuery({
    queryKey: ["aiChats", workspaceId],
    queryFn: () => listAiChats(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const activeId = selectedId || chats.data?.[0]?.id || "";
  const messages = useQuery({
    queryKey: ["aiMessages", activeId],
    queryFn: () => listAiMessages(activeId),
    enabled: Boolean(activeId),
  });
  const skills = useQuery({
    queryKey: ["skills", workspaceId],
    queryFn: () => listSkills(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const proposals = useQuery({
    queryKey: ["aiProposals", workspaceId],
    queryFn: () => listAiProposals(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const sendChatMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? prompt).trim();
    if (!clean) return;
    setError("");
    setBusy(true);
    try {
      const chatId = activeId || (await createAiChat(workspaceId, clean.slice(0, 60)));
      if (!activeId) setSelectedId(chatId);
      await addAiMessage(chatId, "user", clean);
      setPrompt("");
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: clean, provider, workspaceId, mode: "chat" }),
      });
      const payload = (await res.json()) as {
        reply?: string;
        error?: string;
        citations?: Citation[];
      };
      if (!res.ok) throw new Error(payload.error || "ClickUp Brain request failed.");
      if (Array.isArray(payload.citations)) setCitations(payload.citations);
      await addAiMessage(chatId, "assistant", payload.reply || "No reply.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["aiChats", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["aiMessages", chatId] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send message.");
    } finally {
      setBusy(false);
    }
  };

  const runWriterOrFields = async (mode: "writer" | "fields") => {
    setError("");
    setBusy(true);
    try {
      const targetTask = (tasks.data ?? []).find((t) => t.id === writerTaskId);
      const message =
        mode === "fields" && targetTask
          ? `Generate AI Fields (Executive Summary, Risk Level, Next Action) for task "${targetTask.name}" (status: ${targetTask.status}, priority: ${targetTask.priority || "none"}).`
          : writerPrompt.trim() || "Write a crisp sprint release note summarizing completed engineering work.";
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, provider, workspaceId, mode }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "AI generation failed.");
      setWriterOutput(data.reply || "");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate AI content.");
    } finally {
      setBusy(false);
    }
  };

  const generateProposal = async () => {
    const task = (tasks.data ?? []).find((t) => t.id === proposalTaskId) ?? (tasks.data ?? [])[0];
    if (!task) {
      setError("Create at least one task in this workspace before generating an AI proposal.");
      return;
    }
    setError("");
    try {
      const afterState =
        proposalAction === "update_task_status"
          ? { status: proposalTargetVal }
          : { priority: proposalTargetVal };
      const summary =
        proposalAction === "update_task_status"
          ? `Move "${task.name}" status from ${task.status} → ${proposalTargetVal}`
          : `Set "${task.name}" priority from ${task.priority || "none"} → ${proposalTargetVal}`;

      await createAiProposal({
        workspaceId,
        mode: proposalMode,
        actionType: proposalAction,
        targetId: task.id,
        summary,
        beforeState: { status: task.status, priority: task.priority, task_name: task.name },
        afterState,
        provider,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create AI proposal.");
    }
  };

  return (
    <HubFrame
      title="ClickUp Brain AI Hub"
      subtitle="Multi-LLM Q&A with workspace RAG citations, AI Inbox Suggest/Approve + Undo log, AI Writer, and Skills."
      error={error}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={fieldClass}
            value={provider}
            onChange={(e) => setProvider(e.target.value as typeof provider)}
            aria-label="LLM Provider"
          >
            <option value="gemini">Gemini 2.0 Flash (Default)</option>
            <option value="openai">OpenAI GPT-4o mini</option>
            <option value="anthropic">Anthropic Claude Haiku</option>
          </select>
          <div className="flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface p-0.5 text-xs">
            <button
              type="button"
              data-testid="ai-tab-chat"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${tab === "chat" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("chat")}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Brain Chat
            </button>
            <button
              type="button"
              data-testid="ai-tab-inbox"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${tab === "inbox" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("inbox")}
            >
              <Inbox className="h-3.5 w-3.5" /> AI Inbox ({(proposals.data ?? []).filter((p) => p.status === "pending").length})
            </button>
            <button
              type="button"
              data-testid="ai-tab-writer"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${tab === "writer" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("writer")}
            >
              <Wand2 className="h-3.5 w-3.5" /> Writer & Fields
            </button>
            <button
              type="button"
              data-testid="ai-tab-skills"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${tab === "skills" ? "bg-cu-accent text-white" : "text-cu-text-secondary hover:bg-cu-hover"}`}
              onClick={() => setTab("skills")}
            >
              <Sparkles className="h-3.5 w-3.5" /> Skills
            </button>
          </div>
        </div>
      }
    >
      {/* TAB 1: BRAIN CHAT + RAG CITATIONS */}
      {tab === "chat" ? (
        <div className="grid gap-4 lg:grid-cols-4">
          <aside className="rounded-xl border border-cu-border bg-cu-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase text-cu-text-muted">Threads</h2>
              <button
                type="button"
                className="text-xs font-medium text-cu-accent-text hover:underline"
                onClick={() =>
                  void createAiChat(workspaceId, "New Brain Chat").then((id) => {
                    setSelectedId(id);
                    return queryClient.invalidateQueries({ queryKey: ["aiChats", workspaceId] });
                  })
                }
              >
                + New
              </button>
            </div>
            <ul className="space-y-1 text-xs">
              {(chats.data ?? []).map((chat) => (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(chat.id)}
                    className={`w-full truncate rounded-md px-2 py-1.5 text-left ${
                      chat.id === activeId
                        ? "bg-cu-accent/15 font-semibold text-cu-accent-text"
                        : "text-cu-text-secondary hover:bg-cu-hover"
                    }`}
                  >
                    {chat.title}
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="flex flex-col rounded-xl border border-cu-border bg-cu-surface p-4 lg:col-span-3">
            <div className="min-h-[260px] flex-1 space-y-2.5 overflow-y-auto">
              {(messages.data ?? []).length === 0 ? (
                <div className="rounded-lg border border-dashed border-cu-border p-6 text-center text-xs text-cu-text-muted">
                  Ask ClickUp Brain anything about your tasks, sprints, or docs. Responses ground on your workspace with clickable citations.
                </div>
              ) : (
                (messages.data ?? []).map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                      msg.role === "assistant"
                        ? "border border-cu-border bg-cu-page text-cu-text"
                        : "ml-8 bg-cu-accent text-white"
                    }`}
                  >
                    <div className="mb-0.5 text-[10px] font-semibold uppercase opacity-75">
                      {msg.role === "assistant" ? "ClickUp Brain" : "You"}
                    </div>
                    <div className="whitespace-pre-wrap">{msg.body}</div>
                  </div>
                ))
              )}
            </div>

            {citations.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-cu-border pt-2.5 text-[11px]">
                <span className="font-semibold text-cu-text-muted">Citations:</span>
                {citations.map((c, idx) => (
                  <Link
                    key={`${c.type}-${c.id}`}
                    href={c.type === "task" ? `/t/${c.id}` : `/${workspaceId}/docs/${c.id}`}
                    className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-cu-text-secondary hover:border-cu-accent hover:text-cu-accent-text"
                  >
                    <FileText className="h-3 w-3" /> [{idx + 1}] {c.title}
                  </Link>
                ))}
              </div>
            ) : null}

            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void sendChatMessage();
              }}
            >
              <input
                className={`${fieldClass} flex-1`}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask ClickUp Brain about workspace tasks, blockers, or docs…"
                aria-label="Ask ClickUp Brain"
                disabled={busy}
              />
              <PrimaryButton type="submit" disabled={busy}>
                {busy ? "Thinking…" : "Ask Brain"}
              </PrimaryButton>
            </form>
          </section>
        </div>
      ) : null}

      {/* TAB 2: AI INBOX SUGGEST/APPROVE + UNDO AUDIT LOG */}
      {tab === "inbox" ? (
        <div className="space-y-4" data-testid="ai-inbox-panel">
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-cu-border bg-cu-surface p-4">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">Target Task</label>
              <select
                className={fieldClass}
                value={proposalTaskId}
                onChange={(e) => setProposalTaskId(e.target.value)}
                aria-label="Proposal target task"
              >
                <option value="">First workspace task</option>
                {(tasks.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">AI Action</label>
              <select
                className={fieldClass}
                value={proposalAction}
                onChange={(e) => {
                  const next = e.target.value as typeof proposalAction;
                  setProposalAction(next);
                  setProposalTargetVal(next === "update_task_status" ? "completed" : "urgent");
                }}
                aria-label="Proposal action"
              >
                <option value="update_task_status">Update Status</option>
                <option value="update_task_priority">Update Priority</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">New Value</label>
              <select
                className={fieldClass}
                value={proposalTargetVal}
                onChange={(e) => setProposalTargetVal(e.target.value)}
                aria-label="Proposal target value"
              >
                {proposalAction === "update_task_status" ? (
                  <>
                    <option value="todo">To do</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed</option>
                  </>
                ) : (
                  <>
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </>
                )}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">Mode</label>
              <select
                className={fieldClass}
                value={proposalMode}
                onChange={(e) => setProposalMode(e.target.value as "suggest" | "apply")}
                aria-label="Proposal mode"
              >
                <option value="suggest">Suggest (Require Approval)</option>
                <option value="apply">Apply Immediately (With Undo)</option>
              </select>
            </div>
            <PrimaryButton data-testid="create-ai-proposal-btn" onClick={() => void generateProposal()}>
              <span className="inline-flex items-center gap-1">
                <Plus className="h-3.5 w-3.5" /> Propose AI Action
              </span>
            </PrimaryButton>
          </div>

          <ul className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
            {(proposals.data ?? []).map((prop) => (
              <li
                key={prop.id}
                data-testid="ai-proposal-row"
                data-proposal-status={prop.status}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-cu-text">{prop.summary}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        prop.status === "approved"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : prop.status === "undone"
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : prop.status === "rejected"
                              ? "bg-red-500/15 text-red-500"
                              : "bg-cu-accent/15 text-cu-accent-text"
                      }`}
                    >
                      {prop.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-cu-text-muted">
                    <span>Before: {JSON.stringify(prop.beforeState)}</span>
                    <span>After: {JSON.stringify(prop.afterState)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {prop.status === "pending" || prop.status === "undone" ? (
                    <button
                      type="button"
                      data-testid="approve-ai-proposal-btn"
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                      onClick={() =>
                        void approveAiProposalRpc(prop.id)
                          .then(() =>
                            Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
                              queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
                            ])
                          )
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not approve proposal."))
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                  ) : null}
                  {prop.status === "pending" ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 px-2.5 py-1 text-xs text-red-500 hover:bg-red-500/10"
                      onClick={() =>
                        void rejectAiProposal(prop.id)
                          .then(() => queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }))
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not reject proposal."))
                      }
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  ) : null}
                  {prop.status === "approved" ? (
                    <button
                      type="button"
                      data-testid="undo-ai-proposal-btn"
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
                      onClick={() =>
                        void undoAiProposalRpc(prop.id)
                          .then(() =>
                            Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
                              queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
                            ])
                          )
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not undo proposal."))
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Undo
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
            {(proposals.data ?? []).length === 0 ? (
              <li className="p-6 text-center text-xs text-cu-text-muted">
                No AI action proposals yet. Propose an action above to review diffs, approve, and undo with full audit logging.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {/* TAB 3: AI WRITER & AI FIELDS */}
      {tab === "writer" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4">
            <h2 className="text-xs font-semibold uppercase text-cu-text-muted">AI Writer</h2>
            <textarea
              className="min-h-[110px] w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              value={writerPrompt}
              onChange={(e) => setWriterPrompt(e.target.value)}
              placeholder="Draft a product spec, release announcement, or customer email…"
            />
            <PrimaryButton disabled={busy} onClick={() => void runWriterOrFields("writer")}>
              {busy ? "Generating…" : "Generate Draft"}
            </PrimaryButton>

            <div className="border-t border-cu-border pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase text-cu-text-muted">AI Fields (Task Summary & Risk)</h3>
              <div className="flex gap-2">
                <select
                  className={`${fieldClass} flex-1`}
                  value={writerTaskId}
                  onChange={(e) => setWriterTaskId(e.target.value)}
                  aria-label="Task for AI Fields"
                >
                  <option value="">Choose a task…</option>
                  {(tasks.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <PrimaryButton disabled={busy || !writerTaskId} onClick={() => void runWriterOrFields("fields")}>
                  Compute Fields
                </PrimaryButton>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <h2 className="mb-2 text-xs font-semibold uppercase text-cu-text-muted">Generated Output</h2>
            <div className="min-h-[220px] whitespace-pre-wrap rounded-lg border border-cu-border bg-cu-page p-3 text-xs leading-relaxed text-cu-text">
              {writerOutput || "Run AI Writer or AI Fields on the left to see generated output here."}
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 4: RUNNABLE SKILLS */}
      {tab === "skills" ? (
        <div className="space-y-4">
          <form
            className="flex flex-wrap gap-2 rounded-xl border border-cu-border bg-cu-surface p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void createSkill(workspaceId, skillTitle, skillPrompt)
                .then(() => {
                  setSkillTitle("");
                  setSkillPrompt("");
                  return queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
                })
                .catch((c) => setError(c instanceof Error ? c.message : "Could not save skill."));
            }}
          >
            <input
              className={fieldClass}
              value={skillTitle}
              onChange={(e) => setSkillTitle(e.target.value)}
              placeholder="Skill title (e.g. Sprint Retro)"
              aria-label="Skill title"
              required
            />
            <input
              className={`${fieldClass} flex-1`}
              value={skillPrompt}
              onChange={(e) => setSkillPrompt(e.target.value)}
              placeholder="Reusable prompt instruction…"
              aria-label="Skill prompt"
              required
            />
            <PrimaryButton type="submit">Save skill</PrimaryButton>
          </form>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(skills.data ?? []).map((skill) => (
              <div key={skill.id} className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-4">
                <div>
                  <h3 className="text-sm font-semibold text-cu-text">{skill.title}</h3>
                  <p className="mt-1 text-xs text-cu-text-secondary">{skill.prompt}</p>
                </div>
                <button
                  type="button"
                  className="mt-3 inline-flex h-8 items-center justify-center gap-1 rounded-md bg-cu-accent text-xs font-medium text-white hover:opacity-90"
                  onClick={() => {
                    setTab("chat");
                    void sendChatMessage(skill.prompt);
                  }}
                >
                  <Play className="h-3.5 w-3.5" /> Run in Brain Chat
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </HubFrame>
  );
}
