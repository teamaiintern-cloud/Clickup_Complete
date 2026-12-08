"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Sparkles, UserPlus, UserMinus, Save, Trash2 } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { listTimeEntries, listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  addTeamMember,
  deleteTeam,
  listTeamsWithMembers,
  removeTeamMember,
  updateTeam,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "../../../_components/Suite/HubFrame";

export default function TeamDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const teamId = typeof params?.teamId === "string" ? params.teamId : "";
  const queryClient = useQueryClient();

  const [error, setError] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [standupBusy, setStandupBusy] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editing, setEditing] = useState(false);

  const teams = useQuery({
    queryKey: ["teamsV2", workspaceId],
    queryFn: () => listTeamsWithMembers(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["peopleProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const timeEntries = useQuery({
    queryKey: ["timeEntries", workspaceId],
    queryFn: () => listTimeEntries(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const team = useMemo(() => (teams.data ?? []).find((t) => t.id === teamId) ?? null, [teams.data, teamId]);
  const memberSet = useMemo(() => new Set(team?.memberIds ?? []), [team]);
  const teamPeople = useMemo(
    () => (people.data ?? []).filter((p) => memberSet.has(p.id)),
    [people.data, memberSet]
  );
  const availablePeople = useMemo(
    () => (people.data ?? []).filter((p) => !memberSet.has(p.id)),
    [people.data, memberSet]
  );

  const capacityByMember = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of timeEntries.data ?? []) {
      if (!memberSet.has(entry.userId)) continue;
      const end = entry.endedAt ? Date.parse(entry.endedAt) : Date.now();
      const mins = Math.max(0, Math.round((end - Date.parse(entry.startedAt)) / 60000));
      map.set(entry.userId, (map.get(entry.userId) ?? 0) + mins);
    }
    return map;
  }, [timeEntries.data, memberSet]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["teamsV2", workspaceId] });

  const generateStandup = async () => {
    if (!team) return;
    setStandupBusy(true);
    setError("");
    try {
      const openTasks = (tasks.data ?? []).filter((t) => t.status !== "completed").slice(0, 10);
      const completedTasks = (tasks.data ?? []).filter((t) => t.status === "completed").slice(0, 6);
      const prompt = [
        `Generate a concise daily team standup for "${team.name}" (${teamPeople.length} members).`,
        `Open priorities: ${openTasks.map((t) => `${t.name} [${t.status}]`).join(", ") || "none"}.`,
        `Recently completed: ${completedTasks.map((t) => t.name).join(", ") || "none"}.`,
        "Format into 3 short bullets: Completed, In Progress, Blockers.",
      ].join("\n");

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: prompt, workspaceId }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      const summary =
        data.reply && data.reply !== "sample, no API key"
          ? data.reply
          : [
              `Daily Standup — ${team.name}`,
              `• Completed: ${completedTasks.length} recent task(s)${completedTasks[0] ? ` (incl. "${completedTasks[0].name}")` : ""}.`,
              `• In Progress: ${openTasks.length} active task(s) across ${teamPeople.length} team member(s).`,
              `• Blockers: Monitor ${openTasks.filter((t) => t.priority === "urgent").length} urgent task(s).`,
            ].join("\n");

      await updateTeam(team.id, { aiStandup: summary, aiStandupAt: new Date().toISOString() });
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate AI standup.");
    } finally {
      setStandupBusy(false);
    }
  };

  if (!teams.isLoading && !team) {
    return (
      <HubFrame title="Team not found" subtitle="This team may have been deleted.">
        <Link href={`/${workspaceId}/teams`} className="text-xs font-medium text-cu-accent-text hover:underline">
          ← Back to Teams Hub
        </Link>
      </HubFrame>
    );
  }

  return (
    <HubFrame
      title={team?.name || "Team Hub"}
      subtitle={team?.description || "Manage members, track team capacity, and run AI standups."}
      error={error}
      actions={
        <div className="flex items-center gap-2">
          <Link
            href={`/${workspaceId}/teams`}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Teams
          </Link>
          {team ? (
            <>
              <button
                type="button"
                className="h-8 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
                onClick={() => {
                  setEditName(team.name);
                  setEditDesc(team.description);
                  setEditing((prev) => !prev);
                }}
              >
                {editing ? "Cancel" : "Edit Team"}
              </button>
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-red-500/30 px-2.5 text-xs text-red-500 hover:bg-red-500/10"
                onClick={() => {
                  void deleteTeam(team.id)
                    .then(() => router.push(`/${workspaceId}/teams`))
                    .catch((c) => setError(c instanceof Error ? c.message : "Could not delete team."));
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </>
          ) : null}
        </div>
      }
    >
      {editing && team ? (
        <form
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void updateTeam(team.id, { name: editName, description: editDesc })
              .then(() => {
                setEditing(false);
                return refresh();
              })
              .catch((c) => setError(c instanceof Error ? c.message : "Could not save team."));
          }}
        >
          <input className={fieldClass} value={editName} onChange={(e) => setEditName(e.target.value)} required />
          <input
            className={`${fieldClass} flex-1`}
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            placeholder="Team description"
          />
          <PrimaryButton type="submit">
            <span className="inline-flex items-center gap-1">
              <Save className="h-3.5 w-3.5" /> Save
            </span>
          </PrimaryButton>
        </form>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            Members & Weekly Capacity ({teamPeople.length})
          </h2>
          <div className="mb-3 flex gap-2">
            <select
              className={`${fieldClass} flex-1`}
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              aria-label="Add member to team"
            >
              <option value="">Select member to add…</option>
              {availablePeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.signUpFullName || p.signUpEmail}
                </option>
              ))}
            </select>
            <PrimaryButton
              disabled={!selectedUserId || !team}
              onClick={() => {
                if (!team || !selectedUserId) return;
                void addTeamMember(team.id, selectedUserId)
                  .then(() => {
                    setSelectedUserId("");
                    return refresh();
                  })
                  .catch((c) => setError(c instanceof Error ? c.message : "Could not add member."));
              }}
            >
              <span className="inline-flex items-center gap-1">
                <UserPlus className="h-3.5 w-3.5" /> Add
              </span>
            </PrimaryButton>
          </div>
          <ul className="divide-y divide-cu-border text-xs">
            {teamPeople.map((person) => {
              const mins = capacityByMember.get(person.id) ?? 0;
              const pct = Math.min(100, Math.round((mins / 2400) * 100));
              return (
                <li key={person.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-cu-text truncate">
                      {person.signUpFullName || person.signUpEmail}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-cu-hover">
                        <div className="h-1.5 rounded-full bg-cu-accent" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[11px] text-cu-text-muted">{(mins / 60).toFixed(1)}h / 40h</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                    aria-label={`Remove ${person.signUpFullName || person.signUpEmail}`}
                    onClick={() => {
                      if (!team) return;
                      void removeTeamMember(team.id, person.id)
                        .then(refresh)
                        .catch((c) => setError(c instanceof Error ? c.message : "Could not remove member."));
                    }}
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
            {teamPeople.length === 0 ? (
              <li className="py-4 text-center text-cu-text-muted">No members assigned yet.</li>
            ) : null}
          </ul>
        </section>

        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
              <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" />
              AI Team Standup
            </h2>
            <PrimaryButton disabled={standupBusy || !team} onClick={() => void generateStandup()}>
              {standupBusy ? "Generating..." : "Generate Standup"}
            </PrimaryButton>
          </div>
          {team?.aiStandup ? (
            <div className="whitespace-pre-wrap rounded-lg border border-cu-border bg-cu-page p-3 text-xs leading-relaxed text-cu-text">
              {team.aiStandup}
              {team.aiStandupAt ? (
                <div className="mt-2 text-[11px] text-cu-text-muted">
                  Updated {new Date(team.aiStandupAt).toLocaleString()}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-cu-border p-4 text-xs text-cu-text-muted">
              Generate an instant ClickUp Brain standup summarizing completed items, active priorities, and blockers for this team.
            </p>
          )}
        </section>
      </div>
    </HubFrame>
  );
}
