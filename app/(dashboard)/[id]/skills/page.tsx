"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createSkill, listSkills } from "@/lib/supabase/shell";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

export default function SkillsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const skills = useQuery({ queryKey: ["skills", workspaceId], queryFn: () => listSkills(workspaceId), enabled: Boolean(workspaceId) });

  return (
    <HubFrame title="Skills" subtitle="Saved prompts for this workspace." error={error || (skills.error instanceof Error ? skills.error.message : "")}>
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        void createSkill(workspaceId, title, prompt).then(() => {
          setTitle("");
          setPrompt("");
          return queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
        }).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the skill."));
      }}>
        <input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title" aria-label="Skill title" required />
        <input className={`${fieldClass} min-w-[220px] flex-1`} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Prompt" aria-label="Prompt" required />
        <PrimaryButton type="submit">Save skill</PrimaryButton>
      </form>
      {(skills.data ?? []).length === 0 ? <EmptyCreate title="No skills" body="Save a prompt you want to reuse." label="Refresh" onClick={() => void queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] })} /> : (
        <ul className="space-y-2">
          {(skills.data ?? []).map((skill) => (
            <li key={skill.id} className="rounded-lg border border-cu-border px-3 py-2 text-sm">
              <p className="font-medium">{skill.title}</p>
              <p className="text-xs text-cu-text-secondary">{skill.prompt}</p>
            </li>
          ))}
        </ul>
      )}
    </HubFrame>
  );
}
