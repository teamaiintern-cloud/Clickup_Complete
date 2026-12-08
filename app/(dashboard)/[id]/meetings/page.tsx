"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createMeeting, listMeetings } from "@/lib/supabase/suite";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function MeetingsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const meetings = useQuery({
    queryKey: ["meetings", workspaceId],
    queryFn: () => listMeetings(workspaceId),
    enabled: Boolean(workspaceId),
  });

  return (
    <HubFrame
      title="Meetings"
      subtitle="Each meeting keeps its own chat. SyncUp stays on this screen without a fake video stream."
      error={error || (meetings.error instanceof Error ? meetings.error.message : "")}
      actions={
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void createMeeting(workspaceId, title)
              .then(() => {
                setTitle("");
                return queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });
              })
              .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the meeting."));
          }}
        >
          <input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Meeting title" aria-label="Meeting title" />
          <PrimaryButton type="submit">New meeting</PrimaryButton>
        </form>
      }
    >
      {(meetings.data ?? []).length === 0 ? (
        <EmptyCreate title="No meetings" body="Create a meeting to get a chat channel and a SyncUp screen." label="Create meeting" onClick={() => void createMeeting(workspaceId, "Sync").then(() => queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] }))} />
      ) : (
        <ul className="space-y-2">
          {(meetings.data ?? []).map((meeting) => (
            <li key={meeting.id} className="flex h-12 items-center justify-between rounded-lg border border-cu-border bg-cu-surface px-3 text-sm">
              <div>
                <p className="font-medium text-cu-text">{meeting.title}</p>
                <p className="text-xs text-cu-text-muted">{meeting.startsAt || "Unscheduled"}</p>
              </div>
              <div className="flex gap-3 text-xs">
                {meeting.channelId ? <Link href={`/${workspaceId}/chat`} className="text-cu-accent-text">Chat</Link> : null}
                <Link href={`/${workspaceId}/syncup/${meeting.id}`} className="text-cu-accent-text">SyncUp</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </HubFrame>
  );
}
