"use client";

import { useParams, useSearchParams } from "next/navigation";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { ChatApp } from "../../_components/Suite/ChatApp";

export default function ChatPage() {
  const params = useParams();
  const search = useSearchParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  return <ChatApp workspaceId={workspaceId} initialChannelId={search.get("channel") ?? ""} />;
}
