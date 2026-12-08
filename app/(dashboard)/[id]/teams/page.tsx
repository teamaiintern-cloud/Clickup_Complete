"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, Plus, Trash2, Sparkles, ArrowUpRight, Clock, Flag } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { listActivity, listTimeEntries, listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  createTeamWithDetails,
  deleteTeam,
  listTeamsWithMembers,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

const TEAM_COLORS = ["#5F55EE", "#10B981", "#F59E0B", "#EC4899", "#0EA5E9", "#EF4444"];

export default function TeamsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(TEAM_COLORS[0]);
  const [error, setError] = useState("");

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
  const time = useQuery({
    queryKey: ["timeEntries", workspaceId],
    queryFn: () => listTimeEntries(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const activity = useQuery({
    queryKey: ["pulse", workspaceId],
    queryFn: () => listActivity(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const profileMap = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || "Member"])),
    [people.data]
  );

  const totalHours = useMemo(() => {
    const mins = (time.data ?? []).reduce((sum, entry) => {
      const end = entry.endedAt ? Date.parse(entry.endedAt) : Date.now();
      return sum + Math.max(0, Math.round((end - Date.parse(entry.startedAt)) / 60000));
    }, 0);
    return (mins / 60).toFixed(1);
  }, [time.data]);

  const highPriorityTasks = useMemo(
    () => (tasks.data ?? []).filter((t) => t.priority === "urgent" || t.priority === "high").slice(0, 8),
    [tasks.data]
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["teamsV2", workspaceId] });

  return (
    <HubFrame
      title="Teams Hub"
      subtitle="Organize workspace squads, review team capacity, priorities, and AI standups."
      error={error || (teams.error instanceof Error ? teams.error.message : "")}
      actions={
        <Link
          href={`/${workspaceId}/people`}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text hover:bg-cu-hover"
        >
          <Users className="h-3.5 w-3.5" />
          People & RBAC
        </Link>
      }
    >
      <form
        className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          void createTeamWithDetails(workspaceId, name, description, color)
            .then(() => {
              setName("");
              setDescription("");
              return refresh();
            })
            .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create team."));
        }}
      >
        <input
          className={`${fieldClass} min-w-[180px] flex-1`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New team name (e.g. Platform Engineering)"
          aria-label="Team name"
          required
        />
        <input
          className={`${fieldClass} min-w-[200px] flex-1`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Mission or scope (optional)"
          aria-label="Team description"
        />
        <div className="flex items-center gap-1">
          {TEAM_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Color ${swatch}`}
              onClick={() => setColor(swatch)}
              className={`h-5 w-5 rounded-full border-2 ${color === swatch ? "border-cu-text scale-110" : "border-transparent"}`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
        <PrimaryButton type="submit">
          <span className="inline-flex items-center gap-1">
            <Plus className="h-3.5 w-3.5" /> Create team
          </span>
        </PrimaryButton>
      </form>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">Teams</div>
          <div className="mt-1 text-2xl font-semibold text-cu-text">{(teams.data ?? []).length}</div>
        </div>
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">Workspace People</div>
          <div className="mt-1 text-2xl font-semibold text-cu-text">{(people.data ?? []).length}</div>
        </div>
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">Logged Capacity</div>
          <div className="mt-1 flex items-center gap-1.5 text-2xl font-semibold text-cu-text">
            <Clock className="h-4 w-4 text-cu-accent-text" />
            {totalHours}h
          </div>
        </div>
      </div>

      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">Workspace Teams</h2>
      {(teams.data ?? []).length === 0 ? (
        <div className="mb-6 rounded-xl border border-dashed border-cu-border bg-cu-surface p-6 text-center text-xs text-cu-text-muted">
          No teams yet. Create your first team above to manage members, priorities, and AI standups.
        </div>
      ) : (
        <div className="mb-6 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(teams.data ?? []).map((team) => (
            <div
              key={team.id}
              data-testid="team-card"
              className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-4 transition-colors hover:border-cu-accent"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: team.color }} />
                    <Link
                      href={`/${workspaceId}/teams/${team.id}`}
                      className="text-sm font-semibold text-cu-text hover:text-cu-accent-text"
                    >
                      {team.name}
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${team.name}`}
                    className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-red-500"
                    onClick={() => {
                      setError("");
                      void deleteTeam(team.id)
                        .then(refresh)
                        .catch((c) => setError(c instanceof Error ? c.message : "Could not delete team."));
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {team.description ? (
                  <p className="mt-1 text-xs text-cu-text-secondary line-clamp-2">{team.description}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-1">
                  {team.memberIds.length === 0 ? (
                    <span className="text-[11px] text-cu-text-muted">No members yet</span>
                  ) : (
                    team.memberIds.slice(0, 4).map((uid) => (
                      <span
                        key={uid}
                        className="rounded-full bg-cu-hover px-2 py-0.5 text-[11px] text-cu-text-secondary"
                      >
                        {profileMap.get(uid) ?? "Member"}
                      </span>
                    ))
                  )}
                  {team.memberIds.length > 4 ? (
                    <span className="rounded-full bg-cu-hover px-2 py-0.5 text-[11px] text-cu-text-muted">
                      +{team.memberIds.length - 4}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-cu-border pt-2.5 text-xs">
                <span className="inline-flex items-center gap-1 text-[11px] text-cu-text-muted">
                  <Sparkles className="h-3 w-3 text-cu-accent-text" />
                  {team.aiStandup ? "Standup ready" : "No standup yet"}
                </span>
                <Link
                  href={`/${workspaceId}/teams/${team.id}`}
                  className="inline-flex items-center gap-1 font-medium text-cu-accent-text hover:underline"
                >
                  Open Hub <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <Flag className="h-3.5 w-3.5 text-amber-500" />
            Team Priorities
          </h2>
          {highPriorityTasks.length === 0 ? (
            <p className="text-xs text-cu-text-muted">No high or urgent tasks right now.</p>
          ) : (
            <ul className="divide-y divide-cu-border text-xs">
              {highPriorityTasks.map((task) => (
                <li key={task.id} className="flex items-center justify-between py-2">
                  <span className="font-medium text-cu-text">{task.name}</span>
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium capitalize text-amber-600 dark:text-amber-400">
                    {task.priority} · {task.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            Recent Team Activity
          </h2>
          {(activity.data ?? []).length === 0 ? (
            <p className="text-xs text-cu-text-muted">No recent workspace activity.</p>
          ) : (
            <ul className="divide-y divide-cu-border text-xs">
              {(activity.data ?? []).slice(0, 8).map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2 text-cu-text-secondary">
                  <span>{item.action}</span>
                  <span className="text-[11px] text-cu-text-muted">
                    {new Date(item.createdAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </HubFrame>
  );
}
