"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icons } from "@/icons/icons";
import type { List, User } from "@/app/server-actions/types";
import {
  grantContainerAccess,
  listContainerAccess,
  revokeContainerAccess,
  updateListMetadata,
} from "@/lib/supabase/hierarchy";
import { useInvalidateHierarchy } from "@/hooks/useWorkspaceHierarchy";

interface ListMetadataModalProps {
  list: List | null;
  workspaceId: string;
  members: User[];
  onClose: () => void;
}

export function ListMetadataModal({
  list,
  workspaceId,
  members,
  onClose,
}: ListMetadataModalProps) {
  const [name, setName] = useState(list?.name ?? "");
  const [info, setInfo] = useState(list?.info ?? "");
  const [priority, setPriority] = useState(list?.priority ?? "");
  const [ownerId, setOwnerId] = useState(list?.ownerId ?? "");
  const [isPrivate, setIsPrivate] = useState(Boolean(list?.isPrivate));
  const [grantUserId, setGrantUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const invalidateHierarchy = useInvalidateHierarchy();

  const accessQuery = useQuery({
    queryKey: ["containerAccess", "list", list?.id],
    queryFn: () => listContainerAccess("list", list!.id),
    enabled: Boolean(list?.id && isPrivate),
  });

  if (!list) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("List name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await updateListMetadata(list.id, {
        name: name.trim(),
        info: info.trim(),
        priority,
        ownerId: ownerId || null,
        isPrivate,
      });
      await invalidateHierarchy(workspaceId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save list info.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-cu-border bg-cu-elevated p-5 text-cu-text shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">List Info & Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-cu-text-muted hover:bg-cu-hover"
          >
            <Icons.CloseIcon className="text-[15px]" />
          </button>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-cu-text-secondary">
            Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-cu-border bg-cu-page px-3 py-1.5 text-sm text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-cu-text-secondary">
              List Owner
            </label>
            <select
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="w-full rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.signUpFullName || m.signUpEmail}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-cu-text-secondary">
              List Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="w-full rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              <option value="">None</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-cu-text-secondary">
            List Info / Description
          </label>
          <textarea
            rows={3}
            value={info}
            onChange={(e) => setInfo(e.target.value)}
            placeholder="Describe goals, scope, or guidelines for this list..."
            className="w-full rounded-lg border border-cu-border bg-cu-page px-3 py-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none resize-none"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-cu-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
            className="rounded border-cu-border"
          />
          Private list
        </label>

        {isPrivate && (
          <div className="space-y-1.5 rounded-lg border border-cu-border bg-cu-surface p-2.5 text-xs">
            <span className="block font-medium text-cu-text-secondary">Member Access Grants</span>
            <div className="flex gap-1.5">
              <select
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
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
                disabled={!grantUserId}
                onClick={async () => {
                  try {
                    await grantContainerAccess(workspaceId, "list", list.id, grantUserId);
                    setGrantUserId("");
                    await queryClient.invalidateQueries({ queryKey: ["containerAccess", "list", list.id] });
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not grant access.");
                  }
                }}
                className="h-7 rounded bg-cu-accent px-2.5 font-semibold text-white disabled:opacity-50"
              >
                Grant
              </button>
            </div>
            {(accessQuery.data ?? []).map((entry) => {
              const member = members.find((m) => m.id === entry.userId);
              return (
                <div key={entry.id} className="flex items-center justify-between rounded bg-cu-page px-2 py-1">
                  <span className="truncate">{member?.signUpFullName || member?.signUpEmail || entry.userId.slice(0, 8)}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await revokeContainerAccess(entry.id);
                      await queryClient.invalidateQueries({ queryKey: ["containerAccess", "list", list.id] });
                    }}
                    className="text-cu-text-muted hover:text-red-500"
                  >
                    Revoke
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex justify-end gap-2 pt-2 border-t border-cu-border">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-cu-border px-3 py-1.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-cu-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Info"}
          </button>
        </div>
      </form>
    </div>
  );
}
