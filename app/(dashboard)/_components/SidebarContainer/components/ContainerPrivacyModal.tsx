"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icons } from "@/icons/icons";
import type { User } from "@/app/server-actions/types";
import {
  ContainerKind,
  grantContainerAccess,
  listContainerAccess,
  revokeContainerAccess,
  updateFolder,
  updateListMetadata,
  updateSpacePrivacy,
} from "@/lib/supabase/hierarchy";
import { useInvalidateHierarchy } from "@/hooks/useWorkspaceHierarchy";

interface ContainerPrivacyModalProps {
  target: {
    kind: ContainerKind;
    id: string;
    name: string;
    isPrivate: boolean;
  } | null;
  workspaceId: string;
  members: User[];
  onClose: () => void;
}

export function ContainerPrivacyModal({
  target,
  workspaceId,
  members,
  onClose,
}: ContainerPrivacyModalProps) {
  const queryClient = useQueryClient();
  const invalidateHierarchy = useInvalidateHierarchy();
  const [isPrivate, setIsPrivate] = useState(Boolean(target?.isPrivate));
  const [selectedUserId, setSelectedUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const accessQuery = useQuery({
    queryKey: ["containerAccess", target?.kind, target?.id],
    queryFn: () => listContainerAccess(target!.kind, target!.id),
    enabled: Boolean(target?.id),
  });

  if (!target) return null;

  const memberName = (uid: string) => {
    const found = members.find((m) => m.id === uid);
    return found?.signUpFullName || found?.signUpEmail || uid.slice(0, 8);
  };

  const handleTogglePrivacy = async (next: boolean) => {
    setIsPrivate(next);
    setSaving(true);
    setError("");
    try {
      if (target.kind === "space") await updateSpacePrivacy(target.id, next);
      else if (target.kind === "folder") await updateFolder(target.id, { isPrivate: next });
      else await updateListMetadata(target.id, { isPrivate: next });
      await invalidateHierarchy(workspaceId);
      await queryClient.invalidateQueries({ queryKey: ["containerAccess", target.kind, target.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update privacy.");
    } finally {
      setSaving(false);
    }
  };

  const handleGrant = async () => {
    if (!selectedUserId) return;
    setError("");
    try {
      await grantContainerAccess(workspaceId, target.kind, target.id, selectedUserId);
      setSelectedUserId("");
      await queryClient.invalidateQueries({ queryKey: ["containerAccess", target.kind, target.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Only workspace admins can grant container access.");
    }
  };

  const handleRevoke = async (entryId: string) => {
    setError("");
    try {
      await revokeContainerAccess(entryId);
      await queryClient.invalidateQueries({ queryKey: ["containerAccess", target.kind, target.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member access.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-cu-border bg-cu-elevated p-5 text-cu-text shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold capitalize">
            {target.kind} Privacy · {target.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-cu-text-muted hover:bg-cu-hover"
          >
            <Icons.CloseIcon className="text-[15px]" />
          </button>
        </div>

        <label className="flex items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 py-2.5 text-xs cursor-pointer">
          <div>
            <p className="font-medium text-cu-text">Private {target.kind}</p>
            <p className="text-[11px] text-cu-text-muted">
              Only admins and explicitly granted members can see tasks inside.
            </p>
          </div>
          <input
            type="checkbox"
            data-testid="container-privacy-toggle"
            disabled={saving}
            checked={isPrivate}
            onChange={(e) => void handleTogglePrivacy(e.target.checked)}
            className="h-4 w-4 rounded border-cu-border accent-cu-accent"
          />
        </label>

        {isPrivate && (
          <div className="space-y-2 border-t border-cu-border pt-3 text-xs">
            <p className="font-medium text-cu-text-secondary">Granted Members</p>
            <div className="flex gap-1.5">
              <select
                aria-label="Member to grant access"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="h-8 flex-1 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                <option value="">Select member...</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.signUpFullName || m.signUpEmail}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="container-grant-btn"
                disabled={!selectedUserId}
                onClick={() => void handleGrant()}
                className="h-8 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                Grant
              </button>
            </div>

            <div className="max-h-36 space-y-1 overflow-y-auto custom-scrollbar">
              {(accessQuery.data ?? []).length === 0 ? (
                <p className="text-[11px] text-cu-text-muted">No extra member grants yet.</p>
              ) : (
                (accessQuery.data ?? []).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between rounded-md bg-cu-surface px-2.5 py-1.5"
                  >
                    <span className="truncate">{memberName(entry.userId)}</span>
                    <button
                      type="button"
                      data-testid={`container-revoke-${entry.userId}`}
                      onClick={() => void handleRevoke(entry.id)}
                      className="text-[11px] text-cu-text-muted hover:text-red-500"
                    >
                      Revoke
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-cu-border px-3 py-1.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
