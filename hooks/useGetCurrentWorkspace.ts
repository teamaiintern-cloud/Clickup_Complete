"use client";

import { useParams } from "next/navigation";
import { useUser } from "@/context/DataProvider/UserDataProvider";
import { useUsersGetUserById } from "./useUsersGetUserById";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function useGetCurrentWorkspace() {
  const params = useParams<{ id?: string }>();
  const { userId } = useUser();
  const { data: userData } = useUsersGetUserById(userId ?? "");

  const routeWorkspaceId =
    typeof params?.id === "string" && UUID_RE.test(params.id) ? params.id : undefined;

  const workspaceId = routeWorkspaceId ?? userData?.activeWorkspace;

  return { workspaceId };
}

export default useGetCurrentWorkspace;
