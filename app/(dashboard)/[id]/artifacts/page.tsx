"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listArtifacts } from "@/lib/supabase/shell";
import { HubFrame } from "../../_components/Suite/HubFrame";

export default function ArtifactsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const artifacts = useQuery({ queryKey: ["artifacts", workspaceId], queryFn: () => listArtifacts(workspaceId), enabled: Boolean(workspaceId) });

  return (
    <HubFrame title="Artifacts" subtitle="Files and clips saved in this workspace." error={artifacts.error instanceof Error ? artifacts.error.message : ""} actions={<Link href={`/${workspaceId}/clips`} className="text-xs text-cu-accent-text">Record a clip</Link>}>
      <h2 className="text-xs font-semibold uppercase text-cu-text-muted">Files</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {(artifacts.data?.files ?? []).map((file) => <li key={file.id}><Link href={`/t/${file.taskId}`}>{file.name}</Link></li>)}
        {(artifacts.data?.files ?? []).length === 0 ? <li className="text-xs text-cu-text-muted">No files yet.</li> : null}
      </ul>
      <h2 className="mt-4 text-xs font-semibold uppercase text-cu-text-muted">Clips</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {(artifacts.data?.clips ?? []).map((clip) => <li key={clip.id}>{clip.taskId ? <Link href={`/t/${clip.taskId}`}>{clip.name}</Link> : clip.name}</li>)}
        {(artifacts.data?.clips ?? []).length === 0 ? <li className="text-xs text-cu-text-muted">No clips yet.</li> : null}
      </ul>
    </HubFrame>
  );
}
