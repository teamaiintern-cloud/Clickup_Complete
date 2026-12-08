"use client";

import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { APP_CATALOG, WORKS_WITH, type WorksWith } from "@/lib/apps/catalog";
import { addMcp, connectApp, disconnectApp, listConnections, listMcps } from "@/lib/supabase/shell";
import { HubFrame, fieldClass } from "../../_components/Suite/HubFrame";

export default function AppsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const category = searchParams.get("category") || "Featured";
  const [tab, setTab] = useState<"all" | "disconnected" | "connected">("all");
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<WorksWith | "">("");
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [error, setError] = useState("");
  const connections = useQuery({
    queryKey: ["connections", workspaceId],
    queryFn: () => listConnections(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const mcps = useQuery({
    queryKey: ["mcps", workspaceId],
    queryFn: () => listMcps(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const connected = useMemo(() => new Set((connections.data ?? []).map((row) => row.key)), [connections.data]);
  const rows = APP_CATALOG.filter((app) => {
    if (category !== "Custom MCP" && app.category !== category) return false;
    if (category === "Custom MCP") return false;
    if (search && !`${app.name} ${app.description}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (chip && !app.worksWith.includes(chip)) return false;
    const isConnected = connected.has(app.key);
    if (tab === "connected" && !isConnected) return false;
    if (tab === "disconnected" && isConnected) return false;
    return true;
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["connections", workspaceId] });

  return (
    <HubFrame title="App Center" subtitle="Add stores a connection for this workspace. It does not call an outside API." error={error || (connections.error instanceof Error ? connections.error.message : "")}>
      <div>
        <div>
          <div className="mb-3 flex flex-wrap gap-2">
            {(["all", "disconnected", "connected"] as const).map((item) => (
              <button key={item} type="button" onClick={() => setTab(item)} className={`h-8 rounded-full px-3 text-xs ${tab === item ? "bg-black text-white" : "border border-cu-border"}`}>
                {item === "all" ? "All Apps" : item === "disconnected" ? "Disconnected" : "Connected"}
              </button>
            ))}
            <input className={fieldClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search apps" aria-label="Search apps" />
          </div>
          <div className="mb-3 flex flex-wrap gap-1">
            <span className="text-xs text-cu-text-muted">Works with</span>
            {WORKS_WITH.map((item) => (
              <button key={item} type="button" onClick={() => setChip((current) => current === item ? "" : item)} className={`rounded-full px-2 py-0.5 text-[11px] ${chip === item ? "bg-black text-white" : "border border-cu-border"}`}>
                {item}
              </button>
            ))}
          </div>
          {category === "Custom MCP" ? (
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              void addMcp(workspaceId, mcpName, mcpUrl)
                .then(() => {
                  setMcpName("");
                  setMcpUrl("");
                  return queryClient.invalidateQueries({ queryKey: ["mcps", workspaceId] });
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the MCP server."));
            }}>
              <input className={fieldClass} value={mcpName} onChange={(event) => setMcpName(event.target.value)} placeholder="Name" aria-label="MCP name" required />
              <input className={`${fieldClass} ml-2`} value={mcpUrl} onChange={(event) => setMcpUrl(event.target.value)} placeholder="https://example.com/mcp" aria-label="MCP URL" required />
              <button type="submit" className="ml-2 h-8 rounded bg-black px-3 text-xs font-semibold text-white">Add</button>
              <ul className="mt-3 space-y-1 text-sm">
                {(mcps.data ?? []).map((mcp) => <li key={mcp.id}>{mcp.name} · {mcp.url}</li>)}
              </ul>
            </form>
          ) : (
            <ul className="divide-y divide-cu-border rounded-xl border border-cu-border">
              {rows.map((app) => {
                const isConnected = connected.has(app.key);
                return (
                  <li key={`${app.category}-${app.key}`} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div>
                      <p className="text-sm font-medium">{app.name}</p>
                      <p className="text-xs text-cu-text-muted">{app.description}</p>
                    </div>
                    {isConnected ? (
                      <button type="button" className="h-7 rounded border px-2 text-xs" onClick={() => void disconnectApp(workspaceId, app.key).then(refresh).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not disconnect."))}>Disconnect</button>
                    ) : (
                      <button type="button" className="h-7 rounded bg-black px-2 text-xs font-semibold text-white" onClick={() => void connectApp(workspaceId, app.key, app.name, app.category).then(refresh).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not add."))}>Add</button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </HubFrame>
  );
}
