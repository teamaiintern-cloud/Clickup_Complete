"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Save } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { patchSavedView, type SavedViewRecord } from "@/lib/supabase/views";

export default function EmbedView({
  selected,
  listId,
}: {
  selected?: SavedViewRecord;
  listId: string;
}) {
  const queryClient = useQueryClient();
  const initialUrl = String(selected?.config.embedUrl ?? "");
  const [urlDraft, setUrlDraft] = useState(initialUrl);
  const [saving, setSaving] = useState(false);

  const share = useQuery({
    queryKey: ["viewShare", selected?.id],
    queryFn: async () => {
      if (!selected) return null;
      const supabase = createClient();
      const { data } = await supabase
        .from("saved_views")
        .select("share_token, share_revoked")
        .eq("id", selected.id)
        .maybeSingle();
      return data;
    },
    enabled: Boolean(selected?.id),
  });

  const embedUrl = String(selected?.config.embedUrl ?? "");
  const safeEmbed = embedUrl.startsWith("https://") ? embedUrl : "";
  const token = share.data?.share_token && !share.data.share_revoked ? String(share.data.share_token) : "";

  const saveEmbedUrl = async () => {
    if (!selected) return;
    const trimmed = urlDraft.trim();
    if (trimmed && !trimmed.startsWith("https://")) return;
    setSaving(true);
    try {
      await patchSavedView(selected.id, { config: { ...selected.config, embedUrl: trimmed } });
      await queryClient.invalidateQueries({ queryKey: ["savedViews", listId] });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="embed-view" className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Globe className="h-4 w-4 text-cu-accent-text" />
        <input
          type="url"
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          placeholder="https://example.com/dashboard"
          aria-label="Embed HTTPS URL"
          className="h-8 min-w-[240px] flex-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text"
        />
        {selected ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveEmbedUrl()}
            className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Save URL
          </button>
        ) : null}
      </div>

      <p className="text-xs text-cu-text-muted">{safeEmbed || "Save an https embed URL on the view."}</p>

      {safeEmbed ? (
        <iframe
          title="Embedded page"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          src={safeEmbed}
          className="h-[440px] w-full rounded-lg border border-cu-border bg-cu-surface"
        />
      ) : null}

      {token ? (
        <iframe
          title="Shared view"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          src={`/share/${token}`}
          className="h-[360px] w-full rounded-lg border border-cu-border bg-cu-surface"
        />
      ) : null}
    </div>
  );
}
