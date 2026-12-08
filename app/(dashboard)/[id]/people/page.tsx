"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Shield,
  Download,
  Key,
  Webhook,
  Upload,
  Trash2,
  UserCheck,
  Search,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import {
  getMembershipsForWorkspace,
  inviteToWorkspace,
  listWorkspaceProfiles,
  updateMembership,
} from "@/lib/supabase/data";
import { Role } from "@/app/server-actions/types";
import {
  assignCustomRole,
  createCustomRole,
  createPersonalToken,
  createWebhook,
  flushWebhookDeliveries,
  getWorkspacePlan,
  listAudit,
  listPersonalTokens,
  listWebhookDeliveries,
  listWebhooks,
  listWorkspaceTasks,
  revokePersonalToken,
  setWorkspaceOwner,
  setWorkspacePlan,
} from "@/lib/supabase/suite";
import {
  deleteCustomRole,
  deleteGuestPermission,
  GuestPermissionRecord,
  listCustomRolesV2,
  listGuestPermissions,
  listWorkspaceSpaces,
  PERMISSION_KEYS,
  updateCustomRolePermissions,
  upsertGuestPermission,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function PeoplePage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(Role.member);
  const [customName, setCustomName] = useState("");
  const [plan, setPlan] = useState<"free" | "core" | "business" | "enterprise">("free");
  const [tokenLabel, setTokenLabel] = useState("Personal MCP Token");
  const [shownToken, setShownToken] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [auditFilter, setAuditFilter] = useState("");
  const [guestUserId, setGuestUserId] = useState("");
  const [guestEntityType, setGuestEntityType] = useState<GuestPermissionRecord["entityType"]>("space");
  const [guestEntityId, setGuestEntityId] = useState("");
  const [guestLevel, setGuestLevel] = useState<GuestPermissionRecord["permissionLevel"]>("view");
  const [error, setError] = useState("");

  const people = useQuery({
    queryKey: ["peopleProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["memberships", workspaceId],
    queryFn: () => getMembershipsForWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const roles = useQuery({
    queryKey: ["customRolesV2", workspaceId],
    queryFn: () => listCustomRolesV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const guestPerms = useQuery({
    queryKey: ["guestPermissions", workspaceId],
    queryFn: () => listGuestPermissions(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spaces = useQuery({
    queryKey: ["peopleSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const audit = useQuery({
    queryKey: ["audit", workspaceId],
    queryFn: () => listAudit(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const workspace = useQuery({
    queryKey: ["plan", workspaceId],
    queryFn: () => getWorkspacePlan(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: listPersonalTokens });
  const hooks = useQuery({
    queryKey: ["webhooks", workspaceId],
    queryFn: () => listWebhooks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const deliveries = useQuery({
    queryKey: ["deliveries", (hooks.data ?? []).map((hook) => hook.id).join(",")],
    queryFn: () => listWebhookDeliveries((hooks.data ?? []).map((hook) => hook.id)),
    enabled: Boolean(hooks.data),
  });

  const me = (members.data ?? []).find((member) => member.userId === userId);
  const myRole = String(me?.role ?? "MEMBER").toUpperCase();
  const isAdmin = myRole === "OWNER" || myRole === "ADMIN";
  const guest = me?.role === Role.guest;

  const names = useMemo(
    () => new Map((people.data ?? []).map((person) => [person.id, person.signUpFullName || person.signUpEmail || "Member"])),
    [people.data]
  );

  const filteredAudit = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    const list = audit.data ?? [];
    if (!q) return list;
    return list.filter(
      (row) => row.action.toLowerCase().includes(q) || row.detail.toLowerCase().includes(q)
    );
  }, [audit.data, auditFilter]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memberships", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["audit", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["plan", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["customRolesV2", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["guestPermissions", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["webhooks", workspaceId] }),
    ]);
  };

  const run = async (work: () => Promise<void>) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update people.");
    }
  };

  const downloadCsv = (filename: string, lines: string[]) => {
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportTasks = async () => {
    const all = await listWorkspaceTasks(workspaceId);
    const lines = [
      "name,status,priority,list,type",
      ...all.map((t) =>
        [t.name, t.status, t.priority, t.listName, t.taskType]
          .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
          .join(",")
      ),
    ];
    downloadCsv("tasks.csv", lines);
  };

  const exportAuditCsv = () => {
    const lines = [
      "action,detail,created_at",
      ...filteredAudit.map((row) =>
        [row.action, row.detail, row.createdAt]
          .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
          .join(",")
      ),
    ];
    downloadCsv("audit-log.csv", lines);
  };

  return (
    <HubFrame
      title="People, RBAC & Governance"
      subtitle="Invite members, configure granular Custom Role matrices, item-level Guest permissions, Audit Logs, API/MCP tokens, and Webhooks."
      error={error}
      actions={
        <div className="flex items-center gap-2">
          <Link
            href={`/${workspaceId}/import`}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
          >
            <Upload className="h-3.5 w-3.5" /> Import ClickUp
          </Link>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
            onClick={() => void exportTasks()}
          >
            <Download className="h-3.5 w-3.5" /> Export Tasks CSV
          </button>
        </div>
      }
    >
      {guest ? (
        <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
          Guest access is restricted to explicitly granted items.
        </p>
      ) : null}

      {/* Invite & Members */}
      <form
        className="mb-4 flex flex-wrap gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (guest) return;
          void run(async () => {
            await inviteToWorkspace({ email, role, workspaceId });
            setEmail("");
          });
        }}
      >
        <input
          className={`${fieldClass} min-w-[220px] flex-1`}
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Invite teammate by email"
          aria-label="Invite email"
          disabled={guest}
        />
        <select
          className={fieldClass}
          value={role}
          onChange={(event) => setRole(event.target.value as Role)}
          aria-label="Invite role"
          disabled={guest}
        >
          <option value={Role.admin}>Admin</option>
          <option value={Role.member}>Member</option>
          <option value={Role.guest}>Guest</option>
        </select>
        <PrimaryButton type="submit" disabled={guest}>
          Invite
        </PrimaryButton>
        <select
          className={fieldClass}
          value={workspace.data?.plan === "unlimited" ? "free" : (workspace.data?.plan ?? plan)}
          aria-label="Plan"
          disabled={!isAdmin}
          onChange={(event) => {
            const next = event.target.value as typeof plan;
            setPlan(next);
            void run(() => setWorkspacePlan(workspaceId, next));
          }}
        >
          <option value="free">Plan: Free</option>
          <option value="core">Plan: Core</option>
          <option value="business">Plan: Business</option>
          <option value="enterprise">Plan: Enterprise</option>
        </select>
      </form>

      <ul className="mb-6 divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
        {(members.data ?? []).map((member) => {
          const owner = member.userId === workspace.data?.createdBy;
          return (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <span className="font-medium text-cu-text">
                {names.get(member.userId) ?? member.userId}{" "}
                <span className="ml-1 rounded-full bg-cu-hover px-2 py-0.5 text-[10px] font-semibold uppercase text-cu-text-secondary">
                  {owner ? "Owner" : member.role}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <select
                  className={`${fieldClass} h-7`}
                  aria-label={`Role for ${member.userId}`}
                  disabled={!isAdmin}
                  defaultValue={owner ? "owner" : member.role}
                  onChange={(event) => {
                    const value = event.target.value;
                    void run(async () => {
                      if (value === "owner") {
                        await setWorkspaceOwner(workspaceId, member.userId);
                        await updateMembership(member.id, Role.admin);
                      } else {
                        await updateMembership(member.id, value as Role);
                      }
                    });
                  }}
                >
                  <option value="owner">Owner</option>
                  <option value={Role.admin}>Admin</option>
                  <option value={Role.member}>Member</option>
                  <option value={Role.guest}>Guest</option>
                </select>
                <select
                  className={`${fieldClass} h-7`}
                  aria-label={`Custom role for ${member.userId}`}
                  disabled={!isAdmin}
                  defaultValue=""
                  onChange={(event) => void run(() => assignCustomRole(member.id, event.target.value || null))}
                >
                  <option value="">No custom role</option>
                  {(roles.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </span>
            </li>
          );
        })}
      </ul>

      {/* Custom Roles Permission Matrix */}
      <section className="mb-6 rounded-xl border border-cu-border bg-cu-surface p-4" data-testid="custom-roles-matrix">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <Shield className="h-3.5 w-3.5 text-cu-accent-text" /> Custom Roles & Granular Permission Matrix
          </h2>
          {isAdmin ? (
            <div className="flex items-center gap-2">
              <input
                className={`${fieldClass} h-8`}
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder="New role (e.g. QA Lead)"
                aria-label="Custom role"
              />
              <PrimaryButton
                onClick={() =>
                  void run(async () => {
                    if (!customName.trim()) return;
                    await createCustomRole(workspaceId, customName.trim());
                    setCustomName("");
                  })
                }
              >
                Add custom role
              </PrimaryButton>
            </div>
          ) : null}
        </div>
        {(roles.data ?? []).length === 0 ? (
          <p className="text-xs text-cu-text-muted">No custom roles created yet. Create a role to configure granular permissions.</p>
        ) : (
          <div className="space-y-3">
            {(roles.data ?? []).map((cr) => (
              <div key={cr.id} className="rounded-lg border border-cu-border bg-cu-page p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-cu-text">{cr.name}</span>
                  {isAdmin ? (
                    <button
                      type="button"
                      className="rounded p-1 text-cu-text-muted hover:text-red-500"
                      aria-label={`Delete role ${cr.name}`}
                      onClick={() => void run(() => deleteCustomRole(cr.id))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
                <div className="grid gap-1.5 sm:grid-cols-3">
                  {PERMISSION_KEYS.map((perm) => {
                    const checked = Boolean(cr.permissions[perm.key]);
                    return (
                      <label key={perm.key} className="flex items-center gap-1.5 text-[11px] text-cu-text-secondary">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!isAdmin}
                          onChange={(e) => {
                            const nextPerms = { ...cr.permissions, [perm.key]: e.target.checked };
                            void run(() => updateCustomRolePermissions(cr.id, nextPerms));
                          }}
                        />
                        {perm.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Item-Level Guest Permissions */}
      <section className="mb-6 rounded-xl border border-cu-border bg-cu-surface p-4" data-testid="guest-permissions-panel">
        <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
          <UserCheck className="h-3.5 w-3.5 text-cu-accent-text" /> Item-Level Guest Permissions (View / Comment / Edit / Full)
        </h2>
        {isAdmin ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select
              className={fieldClass}
              value={guestUserId}
              onChange={(e) => setGuestUserId(e.target.value)}
              aria-label="Guest user"
            >
              <option value="">Select member/guest…</option>
              {(members.data ?? []).map((m) => (
                <option key={m.userId} value={m.userId}>
                  {names.get(m.userId) ?? m.userId} ({m.role})
                </option>
              ))}
            </select>
            <select
              className={fieldClass}
              value={guestEntityType}
              onChange={(e) => {
                setGuestEntityType(e.target.value as GuestPermissionRecord["entityType"]);
                setGuestEntityId("");
              }}
              aria-label="Entity type"
            >
              <option value="space">Space</option>
              <option value="task">Task</option>
            </select>
            <select
              className={fieldClass}
              value={guestEntityId}
              onChange={(e) => setGuestEntityId(e.target.value)}
              aria-label="Entity item"
            >
              <option value="">Select item…</option>
              {guestEntityType === "space"
                ? (spaces.data ?? []).map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))
                : (tasks.data ?? []).slice(0, 30).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
            </select>
            <select
              className={fieldClass}
              value={guestLevel}
              onChange={(e) => setGuestLevel(e.target.value as GuestPermissionRecord["permissionLevel"])}
              aria-label="Permission level"
            >
              <option value="view">View only</option>
              <option value="comment">Comment</option>
              <option value="edit">Edit</option>
              <option value="full">Full access</option>
            </select>
            <PrimaryButton
              disabled={!guestUserId || !guestEntityId}
              onClick={() =>
                void run(() =>
                  upsertGuestPermission({
                    workspaceId,
                    userId: guestUserId,
                    entityType: guestEntityType,
                    entityId: guestEntityId,
                    permissionLevel: guestLevel,
                  })
                )
              }
            >
              Grant Access
            </PrimaryButton>
          </div>
        ) : null}
        <ul className="divide-y divide-cu-border text-xs">
          {(guestPerms.data ?? []).map((gp) => (
            <li key={gp.id} className="flex items-center justify-between py-2">
              <span className="text-cu-text">
                <strong>{names.get(gp.userId) ?? gp.userId}</strong> · {gp.entityType} ({gp.entityId.slice(0, 8)}…) →{" "}
                <span className="rounded bg-cu-hover px-1.5 py-0.5 uppercase font-semibold">{gp.permissionLevel}</span>
              </span>
              {isAdmin ? (
                <button
                  type="button"
                  className="text-red-500 hover:underline"
                  onClick={() => void run(() => deleteGuestPermission(gp.id))}
                >
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
          {(guestPerms.data ?? []).length === 0 ? (
            <li className="py-2 text-cu-text-muted">No item-level guest grants configured.</li>
          ) : null}
        </ul>
      </section>

      {/* Admin-only Audit Log */}
      <section className="mb-6 rounded-xl border border-cu-border bg-cu-surface p-4" data-testid="audit-log-panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            Audit Log (Admin-only RLS enforced)
          </h2>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-cu-text-muted" />
              <input
                className={`${fieldClass} h-8 pl-7`}
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="Filter actions…"
                aria-label="Filter audit log"
              />
            </div>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text hover:bg-cu-hover"
              onClick={exportAuditCsv}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>
        {filteredAudit.length === 0 ? (
          <p className="text-xs text-cu-text-muted">
            {isAdmin ? "No audit events match your filter." : "Audit logs are restricted to workspace Admins."}
          </p>
        ) : (
          <ul className="max-h-60 divide-y divide-cu-border overflow-y-auto text-xs">
            {filteredAudit.slice(0, 40).map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-mono font-semibold text-cu-accent-text">{row.action}</span>{" "}
                  <span className="text-cu-text-secondary">{row.detail}</span>
                </span>
                <span className="shrink-0 text-[11px] text-cu-text-muted">
                  {new Date(row.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Personal API & Local MCP Tokens + Webhooks */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <Key className="h-3.5 w-3.5 text-cu-accent-text" /> Personal API & Local MCP Tokens
          </h2>
          <p className="mb-2 text-[11px] text-cu-text-muted">
            Use Bearer tokens with <code>GET /api/v1/tasks</code> or JSON-RPC 2.0 <code>POST /api/mcp</code>.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              className={`${fieldClass} flex-1`}
              value={tokenLabel}
              onChange={(event) => setTokenLabel(event.target.value)}
              aria-label="Token label"
              disabled={guest}
            />
            <PrimaryButton
              disabled={guest}
              onClick={() =>
                void createPersonalToken(workspaceId, tokenLabel)
                  .then((token) => {
                    setShownToken(token);
                    return queryClient.invalidateQueries({ queryKey: ["tokens"] });
                  })
                  .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create token."))
              }
            >
              Create token
            </PrimaryButton>
          </div>
          {shownToken ? (
            <p className="mt-2 break-all rounded-lg border border-cu-accent/30 bg-cu-page p-2 font-mono text-[11px] text-cu-text">
              Copy now (stored as SHA-256 hash only): {shownToken}
            </p>
          ) : null}
          <ul className="mt-3 divide-y divide-cu-border text-xs">
            {(tokens.data ?? []).map((token) => (
              <li key={token.id} className="flex items-center justify-between py-1.5">
                <span className="text-cu-text">
                  {token.label} {token.revoked ? <em className="text-cu-text-muted">(revoked)</em> : null}
                </span>
                {!token.revoked ? (
                  <button
                    type="button"
                    className="text-red-500 hover:underline"
                    onClick={() =>
                      void revokePersonalToken(token.id).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["tokens"] })
                      )
                    }
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <Webhook className="h-3.5 w-3.5 text-cu-accent-text" /> Webhooks (HTTPS + SSRF-Protected)
          </h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await createWebhook(workspaceId, webhookUrl, "task.created");
                setWebhookUrl("");
              });
            }}
          >
            <input
              className={`${fieldClass} min-w-[200px] flex-1`}
              value={webhookUrl}
              onChange={(event) => setWebhookUrl(event.target.value)}
              placeholder="https://hooks.example.com/clickup"
              aria-label="Webhook URL"
              disabled={!isAdmin}
            />
            <PrimaryButton type="submit" disabled={!isAdmin}>
              Save
            </PrimaryButton>
            <button
              type="button"
              disabled={!isAdmin}
              className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text hover:bg-cu-hover"
              onClick={() =>
                void flushWebhookDeliveries(workspaceId)
                  .then(() => queryClient.invalidateQueries({ queryKey: ["deliveries"] }))
                  .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not deliver."))
              }
            >
              Deliver
            </button>
          </form>
          <ul className="mt-3 divide-y divide-cu-border text-xs">
            {(hooks.data ?? []).map((hook) => (
              <li key={hook.id} className="py-1.5 text-cu-text-secondary">
                {hook.eventKind} · {hook.url}
              </li>
            ))}
            {(deliveries.data ?? []).slice(0, 6).map((row) => (
              <li key={row.id} className="py-1 text-[11px] text-cu-text-muted">
                [{row.status}] {row.detail}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </HubFrame>
  );
}
