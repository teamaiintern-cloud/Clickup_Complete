export type ImportedTaskItem = {
  taskName: string;
  details: string;
  status: string;
  priority: string;
  dueDate: string | null;
  listName: string;
};

export type ClickUpImportPreview = {
  format: "csv" | "json";
  lists: string[];
  tasks: ImportedTaskItem[];
};

function normalizeStatus(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "todo";
  if (["complete", "completed", "done", "closed"].includes(s)) return "completed";
  if (["in progress", "in_progress", "doing", "active", "review"].includes(s)) return "in_progress";
  return "todo";
}

function normalizePriority(raw: string): string {
  const p = raw.trim().toLowerCase();
  if (["urgent", "1"].includes(p)) return "urgent";
  if (["high", "2"].includes(p)) return "high";
  if (["normal", "medium", "3"].includes(p)) return "normal";
  if (["low", "4"].includes(p)) return "low";
  return "";
}

function normalizeDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isNaN(num) && num > 1_000_000_000_000) {
    return new Date(num).toISOString();
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function parseClickUpExport(content: string): ClickUpImportPreview {
  const trimmed = content.trim();
  if (!trimmed) {
    return { format: "csv", lists: [], tasks: [] };
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    const rawTasks: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? (parsed as Array<Record<string, unknown>>)
      : Array.isArray((parsed as { tasks?: unknown }).tasks)
        ? ((parsed as { tasks: Array<Record<string, unknown>> }).tasks)
        : [];

    const tasks: ImportedTaskItem[] = rawTasks
      .map((item) => {
        const name = String(item.name ?? item.task_name ?? item["Task Name"] ?? "").trim();
        if (!name) return null;
        const statusObj = item.status as { status?: string } | string | undefined;
        const statusStr = typeof statusObj === "string" ? statusObj : String(statusObj?.status ?? "");
        const prioObj = item.priority as { priority?: string } | string | undefined;
        const prioStr = typeof prioObj === "string" ? prioObj : String(prioObj?.priority ?? "");
        const listObj = item.list as { name?: string } | string | undefined;
        const listName =
          (typeof listObj === "string" ? listObj : String(listObj?.name ?? item.list_name ?? "Imported List")).trim() ||
          "Imported List";
        return {
          taskName: name.slice(0, 500),
          details: String(item.description ?? item.details ?? item.text_content ?? "").slice(0, 5000),
          status: normalizeStatus(statusStr),
          priority: normalizePriority(prioStr),
          dueDate: normalizeDate(String(item.due_date ?? item.dueDate ?? "")),
          listName: listName.slice(0, 120),
        };
      })
      .filter((t): t is ImportedTaskItem => Boolean(t));

    return {
      format: "json",
      lists: Array.from(new Set(tasks.map((t) => t.listName))),
      tasks,
    };
  }

  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) return { format: "csv", lists: [], tasks: [] };
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const nameIdx = col("task name", "name", "title", "task");
  const descIdx = col("task content", "description", "details", "notes");
  const statusIdx = col("status");
  const priorityIdx = col("priority");
  const dueIdx = col("due date", "due_date", "due");
  const listIdx = col("list name", "list", "folder");

  if (nameIdx < 0) {
    throw new Error("CSV must include a 'Task Name' or 'Name' column.");
  }

  const tasks: ImportedTaskItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const taskName = (r[nameIdx] ?? "").trim();
    if (!taskName) continue;
    const listName = (listIdx >= 0 ? r[listIdx] : "")?.trim() || "Imported List";
    tasks.push({
      taskName: taskName.slice(0, 500),
      details: (descIdx >= 0 ? r[descIdx] ?? "" : "").trim().slice(0, 5000),
      status: normalizeStatus(statusIdx >= 0 ? r[statusIdx] ?? "" : ""),
      priority: normalizePriority(priorityIdx >= 0 ? r[priorityIdx] ?? "" : ""),
      dueDate: normalizeDate(dueIdx >= 0 ? r[dueIdx] ?? "" : ""),
      listName: listName.slice(0, 120),
    });
  }

  return {
    format: "csv",
    lists: Array.from(new Set(tasks.map((t) => t.listName))),
    tasks,
  };
}
