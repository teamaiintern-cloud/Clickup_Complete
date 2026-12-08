"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Grid, Minus, Plus, Table } from "lucide-react";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { createClient } from "@/lib/supabase/client";
import { createSheet, listSheetCells, listSheets, resizeSheet, saveSheetCell, SheetRecord } from "@/lib/supabase/collabDocs";

function colLabel(index: number): string {
  let label = "";
  let n = index;
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  let col = 0;
  for (let i = 0; i < m[1].length; i += 1) {
    col = col * 26 + (m[1].charCodeAt(i) - 64);
  }
  return { row: Number(m[2]) - 1, col: col - 1 };
}

function evaluateSheetFormula(
  raw: string,
  lookup: (r: number, c: number) => string,
  visited = new Set<string>()
): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("=")) return raw;
  const expr = trimmed.slice(1).trim();

  const resolveNumber = (r: number, c: number): number => {
    const key = `${r}:${c}`;
    if (visited.has(key)) return 0;
    const nextVisited = new Set(visited);
    nextVisited.add(key);
    const val = evaluateSheetFormula(lookup(r, c), lookup, nextVisited);
    const num = Number(val);
    return Number.isFinite(num) ? num : 0;
  };

  const rangeMatch = expr.match(/^(SUM|AVG|MIN|MAX|COUNT)\(\s*([A-Za-z]+\d+)\s*:\s*([A-Za-z]+\d+)\s*\)$/i);
  if (rangeMatch) {
    const fn = rangeMatch[1].toUpperCase();
    const start = parseCellRef(rangeMatch[2]);
    const end = parseCellRef(rangeMatch[3]);
    if (!start || !end) return "#REF!";
    const vals: number[] = [];
    const rMin = Math.min(start.row, end.row);
    const rMax = Math.max(start.row, end.row);
    const cMin = Math.min(start.col, end.col);
    const cMax = Math.max(start.col, end.col);
    for (let r = rMin; r <= rMax; r += 1) {
      for (let c = cMin; c <= cMax; c += 1) {
        const rawCell = lookup(r, c).trim();
        if (fn === "COUNT") {
          if (rawCell !== "") vals.push(1);
        } else {
          vals.push(resolveNumber(r, c));
        }
      }
    }
    if (vals.length === 0) return "0";
    if (fn === "SUM") return String(Number(vals.reduce((a, b) => a + b, 0).toFixed(4)));
    if (fn === "AVG") return String(Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4)));
    if (fn === "MIN") return String(Math.min(...vals));
    if (fn === "MAX") return String(Math.max(...vals));
    return String(vals.length);
  }

  // Simple safe arithmetic with cell refs (e.g. =A1+B1*2)
  const substituted = expr.replace(/\b([A-Za-z]+\d+)\b/g, (token) => {
    const parsed = parseCellRef(token);
    return parsed ? String(resolveNumber(parsed.row, parsed.col)) : "0";
  });
  if (!/^[\d\s+\-*/().]+$/.test(substituted)) return "#ERR";
  try {
    const result = Function(`"use strict"; return (${substituted});`)() as unknown;
    return typeof result === "number" && Number.isFinite(result) ? String(Number(result.toFixed(4))) : "#ERR";
  } catch {
    return "#ERR";
  }
}

export default function SheetsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [focusedCell, setFocusedCell] = useState<string | null>(null);
  const [error, setError] = useState("");

  const sheets = useQuery({
    queryKey: ["sheets", workspaceId],
    queryFn: () => listSheets(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const selected =
    (sheets.data ?? []).find((sheet) => sheet.id === selectedId) ??
    (selectedId ? null : sheets.data?.[0] ?? null);
  const cells = useQuery({
    queryKey: ["sheetCells", selected?.id],
    queryFn: () => listSheetCells(selected?.id || ""),
    enabled: Boolean(selected?.id),
  });

  // Live Realtime sheet_cells subscription
  useEffect(() => {
    if (!selected?.id) return;
    const supabase = createClient();
    const sheetId = selected.id;
    const channel = supabase
      .channel(`sheet-cells:${sheetId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sheet_cells", filter: `sheet_id=eq.${sheetId}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["sheetCells", sheetId] });
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selected?.id, queryClient]);

  const cellMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cells.data ?? []) {
      map.set(`${c.row}:${c.col}`, c.value);
    }
    return map;
  }, [cells.data]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sheets", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["sheetCells", selected?.id] }),
    ]);

  const rawAt = (row: number, col: number) => cellMap.get(`${row}:${col}`) ?? "";
  const displayAt = (row: number, col: number) => {
    const raw = rawAt(row, col);
    if (!raw.trim().startsWith("=")) return raw;
    return evaluateSheetFormula(raw, rawAt);
  };

  const resize = (sheet: SheetRecord, rowCount: number, colCount: number) => {
    void resizeSheet(sheet, rowCount, colCount)
      .then(() => refresh())
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not resize the sheet."));
  };

  const exportCsv = () => {
    if (!selected) return;
    const lines: string[] = [];
    for (let r = 0; r < selected.rowCount; r += 1) {
      const cols: string[] = [];
      for (let c = 0; c < selected.colCount; c += 1) {
        const val = displayAt(r, c).replace(/"/g, '""');
        cols.push(`"${val}"`);
      }
      lines.push(cols.join(","));
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selected.title || "sheet"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-cu-page">
      <WidgetHeader>
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "Sheets", icon: <Table className="h-3.5 w-3.5 text-emerald-500" /> },
          ]}
        />
      </WidgetHeader>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-cu-text">Sheets</h1>
            <p className="text-xs text-cu-text-muted">
              Realtime collaborative spreadsheets with formulas (=SUM, =AVG, =MIN, =MAX, =COUNT, =A1+B1) and CSV export.
            </p>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim() || !workspaceId) return;
              void createSheet(workspaceId, title.trim())
                .then((sheet) => {
                  setTitle("");
                  setSelectedId(sheet.id);
                  return refresh();
                })
                .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not create the sheet."));
            }}
          >
            <input
              data-testid="sheets-title"
              aria-label="Sheet title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="New sheet title..."
              className="h-8 w-44 sm:w-56 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
            <button
              type="submit"
              data-testid="sheets-create"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create</span>
            </button>
          </form>
        </div>

        {/* Sheet Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-cu-border pb-2">
          {(sheets.data ?? []).map((sheet) => (
            <button
              key={sheet.id}
              type="button"
              data-testid="sheets-item"
              onClick={() => setSelectedId(sheet.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                selected?.id === sheet.id
                  ? "bg-cu-accent text-white"
                  : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              <Grid className="h-3 w-3" />
              <span>{sheet.title}</span>
            </button>
          ))}
        </div>

        {selected ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                data-testid="sheet-add-row"
                onClick={() => resize(selected, selected.rowCount + 1, selected.colCount)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
              >
                <Plus className="h-3 w-3" /> Row
              </button>
              <button
                type="button"
                data-testid="sheet-remove-row"
                onClick={() => resize(selected, Math.max(1, selected.rowCount - 1), selected.colCount)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
              >
                <Minus className="h-3 w-3" /> Row
              </button>
              <button
                type="button"
                data-testid="sheet-add-col"
                onClick={() => resize(selected, selected.rowCount, selected.colCount + 1)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
              >
                <Plus className="h-3 w-3" /> Column
              </button>
              <button
                type="button"
                data-testid="sheet-remove-col"
                onClick={() => resize(selected, selected.rowCount, Math.max(1, selected.colCount - 1))}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
              >
                <Minus className="h-3 w-3" /> Column
              </button>
              <button
                type="button"
                data-testid="sheet-export-csv"
                onClick={exportCsv}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
              >
                <Download className="h-3 w-3" /> Export CSV
              </button>
              <span className="ml-auto text-[11px] text-cu-text-muted">
                {selected.rowCount} rows × {selected.colCount} columns
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-cu-border bg-cu-page shadow-sm">
              <table className="border-collapse text-xs">
                <thead>
                  <tr className="bg-cu-surface text-cu-text-muted">
                    <th className="w-10 border-b border-r border-cu-border px-2 py-1.5 text-center font-medium">#</th>
                    {Array.from({ length: selected.colCount }, (_, col) => (
                      <th key={col} className="min-w-[120px] border-b border-r border-cu-border px-2 py-1.5 text-center font-semibold">
                        {colLabel(col)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: selected.rowCount }, (_, row) => (
                    <tr key={row}>
                      <td className="border-b border-r border-cu-border bg-cu-surface px-2 py-1 text-center font-medium text-cu-text-muted">
                        {row + 1}
                      </td>
                      {Array.from({ length: selected.colCount }, (_, col) => {
                        const cellKey = `${row}:${col}`;
                        const isFocused = focusedCell === cellKey;
                        const raw = rawAt(row, col);
                        const shown = isFocused ? raw : displayAt(row, col);
                        return (
                          <td key={col} className="border-b border-r border-cu-border p-0">
                            <input
                              key={`${selected.id}-${row}-${col}-${isFocused ? "edit" : shown}`}
                              data-testid={`sheet-cell-${row}-${col}`}
                              aria-label={`Cell ${row + 1} ${col + 1}`}
                              defaultValue={shown}
                              onFocus={() => setFocusedCell(cellKey)}
                              onBlur={(event) => {
                                setFocusedCell(null);
                                const nextVal = event.target.value;
                                if (nextVal === raw) return;
                                void saveSheetCell(selected.id, row, col, nextVal)
                                  .then(() => queryClient.invalidateQueries({ queryKey: ["sheetCells", selected.id] }))
                                  .catch((caught) =>
                                    setError(caught instanceof Error ? caught.message : "Could not save the cell.")
                                  );
                              }}
                              className="h-8 w-full min-w-[120px] bg-transparent px-2 text-sm text-cu-text focus:bg-cu-accent-soft/20 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-cu-accent"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-8 text-center text-xs text-cu-text-muted">
            Create your first spreadsheet above to start editing cells.
          </div>
        )}

        {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
