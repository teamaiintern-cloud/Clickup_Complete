"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { getWorkspacePlan, setWorkspacePlan } from "@/lib/supabase/suite";
import { HubFrame } from "../../_components/Suite/HubFrame";

const PLANS = ["free", "core", "business", "enterprise"] as const;

export default function UpgradePage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const [error, setError] = useState("");
  const plan = useQuery({ queryKey: ["plan", workspaceId], queryFn: () => getWorkspacePlan(workspaceId), enabled: Boolean(workspaceId) });
  const current = plan.data?.plan === "unlimited" ? "free" : plan.data?.plan ?? "free";

  return (
    <HubFrame title="Upgrade" subtitle="This only saves the plan. It does not charge a card." error={error || (plan.error instanceof Error ? plan.error.message : "")}>
      <div className="grid gap-3 sm:grid-cols-2">
        {PLANS.map((item) => (
          <button
            key={item}
            type="button"
            className={`rounded-xl border p-4 text-left ${current === item ? "border-black bg-black text-white" : "border-cu-border"}`}
            onClick={() => {
              void setWorkspacePlan(workspaceId, item)
                .then(() => plan.refetch())
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the plan."));
            }}
          >
            <p className="text-sm font-semibold capitalize">{item}</p>
            <p className="text-xs opacity-70">{current === item ? "Current plan" : "Save this plan"}</p>
          </button>
        ))}
      </div>
    </HubFrame>
  );
}
