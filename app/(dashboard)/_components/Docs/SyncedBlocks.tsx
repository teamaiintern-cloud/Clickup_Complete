"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Plus } from "lucide-react";
import { attachSyncedBlock, createSyncedBlock, listPageSynced, listSyncedBlocks, updateSyncedBlock } from "@/lib/supabase/collabDocs";

export default function SyncedBlocks({
  pageId,
  workspaceId,
  canEdit,
}: {
  pageId: string;
  workspaceId: string;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const blocks = useQuery({
    queryKey: ["syncedBlocks", workspaceId],
    queryFn: () => listSyncedBlocks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const links = useQuery({
    queryKey: ["pageSynced", pageId],
    queryFn: () => listPageSynced(pageId),
    enabled: Boolean(pageId),
  });

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["syncedBlocks", workspaceId] }),
    queryClient.invalidateQueries({ queryKey: ["pageSynced", pageId] }),
  ]);

  const linked = new Set(links.data ?? []);
  const visible = (blocks.data ?? []).filter((block) => linked.has(block.id));
  const available = (blocks.data ?? []).filter((block) => !linked.has(block.id));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          data-testid="synced-create"
          disabled={!canEdit || !pageId}
          onClick={() => {
            void createSyncedBlock(workspaceId, pageId)
              .then(() => refresh())
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the synced block."));
          }}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5 text-cu-accent" />
          Add synced block
        </button>

        {available.map((block) => (
          <button
            key={block.id}
            type="button"
            data-testid="synced-attach"
            data-id={block.id}
            disabled={!canEdit}
            onClick={() => {
              void attachSyncedBlock(pageId, block.id)
                .then(() => refresh())
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not attach the synced block."));
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-cu-accent/50 bg-cu-accent-soft px-2.5 text-xs font-medium text-cu-accent-text hover:opacity-90 disabled:opacity-40"
          >
            <Link2 className="h-3 w-3" />
            Use {block.body.slice(0, 24) || "synced block"}
          </button>
        ))}
      </div>

      {visible.map((block) => (
        <div key={`${block.id}-${block.body}`} className="rounded-lg border-2 border-cu-accent/35 bg-cu-accent-soft/30 p-2.5">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-cu-accent-text">
            <Link2 className="h-3 w-3" />
            <span>Synced Block</span>
          </div>
          <textarea
            data-testid="synced-body"
            data-id={block.id}
            aria-label="Synced block"
            defaultValue={block.body}
            disabled={!canEdit}
            placeholder="Content here stays synced across every linked page..."
            onBlur={(event) => {
              void updateSyncedBlock(block.id, event.target.value)
                .then(() => refresh())
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not update the synced block."));
            }}
            className="h-16 w-full rounded-md border border-cu-border bg-cu-page p-2 text-sm text-cu-text focus:border-cu-accent focus:outline-none disabled:opacity-60"
          />
        </div>
      ))}

      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
    </div>
  );
}
