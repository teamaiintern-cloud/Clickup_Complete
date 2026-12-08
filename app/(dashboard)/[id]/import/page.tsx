"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, CheckCircle2, FileSpreadsheet } from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listWorkspaceSpaces } from "@/lib/supabase/phase5";
import { parseClickUpExport } from "@/lib/phase5/clickupImport";
import { HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

const SAMPLE_CSV = `Task Name,Task Content,Status,Priority,List Name,Due Date
Design ClickUp 4.0 shell,Match sidebar & view bar spacing,in_progress,high,Product Roadmap,2026-12-20
Ship Timesheets RLS lock,Ensure approved weeks lock member edits,completed,urgent,Engineering,2026-12-18
Prepare Q1 OKR review,Collect metrics from dashboards,todo,normal,Operations,2026-12-28`;

export default function ClickUpImportPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [spaceId, setSpaceId] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ importedTasks: number; createdLists: number; format: string } | null>(null);

  const spaces = useQuery({
    queryKey: ["importSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const targetSpaceId = spaceId || spaces.data?.[0]?.id || "";

  const preview = useMemo(() => {
    if (!content.trim()) return null;
    try {
      return { ok: true as const, data: parseClickUpExport(content) };
    } catch (caught) {
      return { ok: false as const, error: caught instanceof Error ? caught.message : "Invalid format" };
    }
  }, [content]);

  const handleImport = async () => {
    if (!targetSpaceId) {
      setError("Choose a destination Space first.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/import/clickup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ spaceId: targetSpaceId, content }),
      });
      const data = (await res.json()) as {
        importedTasks?: number;
        createdLists?: number;
        format?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Import failed.");
      setResult({
        importedTasks: data.importedTasks ?? 0,
        createdLists: data.createdLists ?? 0,
        format: data.format ?? "csv",
      });
      await queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not import ClickUp export.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <HubFrame
      title="Import from ClickUp"
      subtitle="Upload or paste a ClickUp CSV or JSON export to recreate Lists, Tasks, Priorities, Statuses, and Due Dates."
      error={error}
      actions={
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-3 text-xs text-cu-text hover:bg-cu-hover"
          onClick={() => setContent(SAMPLE_CSV)}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" /> Load Sample CSV
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-cu-border bg-cu-surface p-4">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-cu-text-muted">Destination Space</label>
            <select
              className={fieldClass}
              value={targetSpaceId}
              onChange={(e) => setSpaceId(e.target.value)}
              aria-label="Destination Space"
            >
              <option value="">Select Space…</option>
              {(spaces.data ?? []).map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-cu-text-muted">Upload CSV / JSON file</label>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="text-xs text-cu-text"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => setContent(text));
              }}
            />
          </div>
          <div className="ml-auto">
            <PrimaryButton
              disabled={busy || !preview?.ok || (preview.data.tasks.length === 0)}
              onClick={() => void handleImport()}
            >
              <span className="inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" />
                {busy ? "Importing…" : `Import ${preview?.ok ? preview.data.tasks.length : 0} Tasks`}
              </span>
            </PrimaryButton>
          </div>
        </div>

        {result ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            Successfully imported <strong>{result.importedTasks}</strong> task(s) across{" "}
            <strong>{result.createdLists}</strong> list(s) ({result.format.toUpperCase()}).
          </div>
        ) : null}

        <textarea
          className="min-h-[160px] w-full rounded-xl border border-cu-border bg-cu-surface p-3 font-mono text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Paste ClickUp CSV or JSON export here…"
        />

        {preview && !preview.ok ? (
          <p className="text-xs text-red-500">Parse error: {preview.error}</p>
        ) : null}

        {preview?.ok && preview.data.tasks.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-cu-border bg-cu-surface">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-cu-border bg-cu-page text-[11px] uppercase text-cu-text-muted">
                <tr>
                  <th className="px-3 py-2">List</th>
                  <th className="px-3 py-2">Task Name</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">Due Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cu-border">
                {preview.data.tasks.slice(0, 25).map((t, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 text-cu-text-muted">{t.listName}</td>
                    <td className="px-3 py-2 font-medium text-cu-text">{t.taskName}</td>
                    <td className="px-3 py-2 capitalize text-cu-text-secondary">{t.status}</td>
                    <td className="px-3 py-2 capitalize text-cu-text-secondary">{t.priority || "—"}</td>
                    <td className="px-3 py-2 text-cu-text-muted">
                      {t.dueDate ? new Date(t.dueDate).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </HubFrame>
  );
}
