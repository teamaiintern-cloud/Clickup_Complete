"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { updateListMetadata } from "@/lib/supabase/hierarchy";

export function ListDescription({ listId }: { listId: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const info = useQuery({
    queryKey: ["listInfo", listId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: readError } = await supabase.from("lists").select("info").eq("id", listId).maybeSingle();
      if (readError) throw new Error(readError.message);
      return String(data?.info ?? "");
    },
    enabled: Boolean(listId),
  });

  useEffect(() => {
    if (info.data !== undefined) setDraft(info.data);
  }, [info.data]);

  if (!listId) return null;

  return (
    <form
      className="border-b border-cu-border bg-cu-surface px-4 py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void updateListMetadata(listId, { info: draft })
          .then(() => queryClient.invalidateQueries({ queryKey: ["listInfo", listId] }))
          .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the description."));
      }}
    >
      <label className="block text-[11px] font-medium text-cu-text-muted" htmlFor="list-description">
        List description
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="list-description"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
          placeholder="What this list is for"
        />
        <button type="submit" className="h-8 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white">
          Save description
        </button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </form>
  );
}
