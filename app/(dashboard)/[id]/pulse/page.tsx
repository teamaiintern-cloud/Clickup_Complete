"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { listActivity } from "@/lib/supabase/suite";
import { HubFrame } from "../../_components/Suite/HubFrame";

export default function PulsePage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const [online, setOnline] = useState<string[]>([]);
  const activity = useQuery({
    queryKey: ["pulse", workspaceId],
    queryFn: () => listActivity(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["pulsePeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    if (!workspaceId || !userId) return;
    const supabase = createClient();
    const channel = supabase.channel(`presence:${workspaceId}`, { config: { presence: { key: userId } } });
    channel.on("presence", { event: "sync" }, () => setOnline(Object.keys(channel.presenceState())));
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") await channel.track({ userId });
    });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, workspaceId]);

  const names = new Map((people.data ?? []).map((person) => [person.id, person.signUpFullName || person.signUpEmail || "Member"]));

  return (
    <HubFrame title="Pulse" subtitle="Activity from the workspace and people who are online right now." error={activity.error instanceof Error ? activity.error.message : ""}>
      <section className="mb-4">
        <h2 className="text-xs font-semibold uppercase text-cu-text-muted">Online</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {online.length === 0 ? <p className="text-xs text-cu-text-muted">Nobody else is connected yet.</p> : null}
          {online.map((id) => (
            <span key={id} className="rounded-full bg-cu-accent-soft px-2 py-1 text-xs text-cu-accent-text">{names.get(id) ?? "Member"}</span>
          ))}
        </div>
      </section>
      <ul className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
        {(activity.data ?? []).length === 0 ? <li className="p-4 text-sm text-cu-text-muted">No activity yet.</li> : null}
        {(activity.data ?? []).map((item) => (
          <li key={item.id} className="flex h-10 items-center justify-between px-3 text-xs">
            <span>{names.get(item.actorId) ?? "Someone"} {item.action}</span>
            <Link href={`/t/${item.taskId}`} className="text-cu-accent-text">Open task</Link>
          </li>
        ))}
      </ul>
    </HubFrame>
  );
}
