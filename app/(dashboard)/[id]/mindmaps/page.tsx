"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createMindMap, listMindMaps } from "@/lib/supabase/suite";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function MindMapsPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"blank" | "task">("blank");
  const [isPrivate, setIsPrivate] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const maps = useQuery({ queryKey: ["mindmaps", workspaceId], queryFn: () => listMindMaps(workspaceId), enabled: Boolean(workspaceId) });
  const visible = (maps.data ?? []).filter((map) => map.title.toLowerCase().includes(search.trim().toLowerCase()));

  const create = async () => {
    setError("");
    try {
      const id = await createMindMap(workspaceId, title || "Mind map", mode, isPrivate);
      router.push(`/${workspaceId}/mindmaps/${id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the mind map.");
    }
  };

  return (
    <HubFrame
      title="Mind maps"
      subtitle="Blank mode and Task mode. Private maps stay hidden from other people."
      error={error || (maps.error instanceof Error ? maps.error.message : "")}
      actions={
        <>
          <input className={fieldClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" aria-label="Search mind maps" />
          <input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title" aria-label="Mind map title" />
          <select className={fieldClass} value={mode} onChange={(event) => setMode(event.target.value as "blank" | "task")} aria-label="Mode">
            <option value="blank">Blank</option>
            <option value="task">Task</option>
          </select>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} /> Private</label>
          <PrimaryButton onClick={() => void create()}>Create</PrimaryButton>
        </>
      }
    >
      {visible.length === 0 ? (
        <EmptyCreate title="No mind maps" body="Create a blank map or a task map." label="Create mind map" onClick={() => void create()} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((map) => (
            <Link key={map.id} href={`/${workspaceId}/mindmaps/${map.id}`} className="rounded-xl border border-cu-border bg-cu-surface p-4">
              <h2 className="text-sm font-semibold">{map.title}</h2>
              <p className="text-xs text-cu-text-muted">{map.mode} {map.isPrivate ? "· Private" : ""}</p>
            </Link>
          ))}
        </div>
      )}
      <button type="button" className="sr-only" onClick={() => void queryClient.invalidateQueries({ queryKey: ["mindmaps", workspaceId] })}>Refresh</button>
    </HubFrame>
  );
}
