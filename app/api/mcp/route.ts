import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const MCP_TOOLS = [
  {
    name: "list_tasks",
    description: "List tasks visible to the token owner in this ClickUp workspace.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", description: "Optional status filter (todo, in_progress, completed)" } },
    },
  },
  {
    name: "create_task",
    description: "Create a new task in the workspace.",
    inputSchema: {
      type: "object",
      required: ["task_name"],
      properties: {
        task_name: { type: "string" },
        details: { type: "string" },
        status: { type: "string" },
        priority: { type: "string" },
        list_id: { type: "string" },
      },
    },
  },
  {
    name: "update_task",
    description: "Update an existing task's name, status, priority, or details.",
    inputSchema: {
      type: "object",
      required: ["task_id"],
      properties: {
        task_id: { type: "string" },
        task_name: { type: "string" },
        status: { type: "string" },
        priority: { type: "string" },
        details: { type: "string" },
      },
    },
  },
  {
    name: "search_workspace",
    description: "Search tasks in the workspace by title keyword.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: { query: { type: "string" } },
    },
  },
  {
    name: "list_docs",
    description: "List Docs and Wikis visible in the workspace.",
    inputSchema: { type: "object", properties: {} },
  },
];

function extractBearer(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

export async function POST(request: Request) {
  const token = extractBearer(request);
  const rpc = (await request.json().catch(() => ({}))) as JsonRpcRequest;
  const id = rpc.id ?? null;

  if (token.length < 20) {
    return NextResponse.json(
      { jsonrpc: "2.0", id, error: { code: -32001, message: "Bearer personal API token is required." } },
      { status: 401 }
    );
  }

  if (rpc.method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "clickup-local-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (rpc.method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (rpc.method === "tools/call") {
    const toolName = String(rpc.params?.name ?? "").trim();
    const args =
      rpc.params?.arguments && typeof rpc.params.arguments === "object"
        ? (rpc.params.arguments as Record<string, unknown>)
        : {};

    if (!MCP_TOOLS.some((t) => t.name === toolName)) {
      return NextResponse.json(
        { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${toolName}` } },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("mcp_execute_tool", {
      p_token: token,
      p_tool: toolName,
      p_args: args,
    });

    if (error) {
      const isAuthErr = error.code === "28000" || /invalid|revoked/i.test(error.message ?? "");
      return NextResponse.json(
        { jsonrpc: "2.0", id, error: { code: isAuthErr ? -32001 : -32000, message: error.message } },
        { status: isAuthErr ? 401 : 400 }
      );
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        structuredContent: data,
      },
    });
  }

  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(rpc.method ?? "")}` } },
    { status: 400 }
  );
}
