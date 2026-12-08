import {
  cascadeDependencyShifts,
  computeCriticalPathAndSlack,
  diffDayKeys,
  spanDurationDays,
  type GanttDependencyEdge,
  type GanttTaskSpan,
} from "@/lib/views/ganttMath";
import { jpegBytesToPdf } from "@/lib/pdf/visualPdf";

describe("Phase 3 Gantt Math (clean-room FS/SS/FF/SF & Critical Path)", () => {
  test("diffDayKeys and spanDurationDays compute inclusive day lengths", () => {
    expect(diffDayKeys("2026-05-01", "2026-05-05")).toBe(4);
    expect(spanDurationDays("2026-05-01", "2026-05-05")).toBe(5);
    expect(spanDurationDays("2026-05-05", "2026-05-05")).toBe(1);
  });

  test("cascadeDependencyShifts propagates FS, SS, FF, SF with lagDays across multi-hop chains", () => {
    const spans: GanttTaskSpan[] = [
      { id: "t1", startDay: "2026-06-01", dueDay: "2026-06-03" },
      { id: "t2", startDay: "2026-06-04", dueDay: "2026-06-06" }, // FS from t1 with lag 1 -> starts 2026-06-09 (ends 2026-06-11)
      { id: "t3", startDay: "2026-06-02", dueDay: "2026-06-05" }, // SS from t2 with lag 2 -> starts 2026-06-11 (ends 2026-06-14)
      { id: "t4", startDay: "2026-06-01", dueDay: "2026-06-03" }, // FF from t3 with lag 0 -> ends 2026-06-14 (starts 2026-06-12)
      { id: "t5", startDay: "2026-06-01", dueDay: "2026-06-04" }, // SF from t1 with lag 0 -> ends 2026-06-05 (starts 2026-06-02)
    ];
    const edges: GanttDependencyEdge[] = [
      { sourceId: "t1", targetId: "t2", dependencyType: "FS", lagDays: 1 },
      { sourceId: "t2", targetId: "t3", dependencyType: "SS", lagDays: 2 },
      { sourceId: "t3", targetId: "t4", dependencyType: "FF", lagDays: 0 },
      { sourceId: "t1", targetId: "t5", dependencyType: "SF", lagDays: 0 },
    ];

    const shifts = cascadeDependencyShifts(spans, edges, "t1", "2026-06-05", "2026-06-07");
    expect(shifts).toEqual([
      { id: "t2", startDay: "2026-06-09", dueDay: "2026-06-11" },
      { id: "t5", startDay: "2026-06-02", dueDay: "2026-06-05" },
      { id: "t3", startDay: "2026-06-11", dueDay: "2026-06-14" },
      { id: "t4", startDay: "2026-06-12", dueDay: "2026-06-14" },
    ]);
  });

  test("cascadeDependencyShifts terminates safely on cyclic dependency graphs", () => {
    const spans: GanttTaskSpan[] = [
      { id: "a", startDay: "2026-07-01", dueDay: "2026-07-02" },
      { id: "b", startDay: "2026-07-01", dueDay: "2026-07-02" },
    ];
    const edges: GanttDependencyEdge[] = [
      { sourceId: "a", targetId: "b", dependencyType: "FS", lagDays: 0 },
      { sourceId: "b", targetId: "a", dependencyType: "FS", lagDays: 0 },
    ];
    const shifts = cascadeDependencyShifts(spans, edges, "a", "2026-07-05", "2026-07-06");
    expect(shifts.length).toBeLessThanOrEqual(2);
    expect(shifts.find((s) => s.id === "b")?.startDay).toBe("2026-07-07");
  });

  test("computeCriticalPathAndSlack identifies longest duration chain and positive slack on parallel branches", () => {
    // Branch 1 (critical): A (4d) -> B (5d) -> D (2d) = 11 days
    // Branch 2 (slack):    A (4d) -> C (2d) -> D (2d) = 8 days -> C has 3 days slack
    const spans: GanttTaskSpan[] = [
      { id: "A", startDay: "2026-08-01", dueDay: "2026-08-04" },
      { id: "B", startDay: "2026-08-05", dueDay: "2026-08-09" },
      { id: "C", startDay: "2026-08-05", dueDay: "2026-08-06" },
      { id: "D", startDay: "2026-08-10", dueDay: "2026-08-11" },
    ];
    const edges: GanttDependencyEdge[] = [
      { sourceId: "A", targetId: "B", dependencyType: "FS", lagDays: 0 },
      { sourceId: "A", targetId: "C", dependencyType: "FS", lagDays: 0 },
      { sourceId: "B", targetId: "D", dependencyType: "FS", lagDays: 0 },
      { sourceId: "C", targetId: "D", dependencyType: "FS", lagDays: 0 },
    ];

    const result = computeCriticalPathAndSlack(spans, edges);
    expect(result.projectDurationDays).toBe(11);
    expect(result.criticalIds.has("A")).toBe(true);
    expect(result.criticalIds.has("B")).toBe(true);
    expect(result.criticalIds.has("D")).toBe(true);
    expect(result.criticalIds.has("C")).toBe(false);
    expect(result.slackByTaskId["C"]).toBe(3);
    expect(result.slackByTaskId["B"]).toBe(0);
  });
});

describe("Phase 3 Visual PDF Encoder (image XObject embedding)", () => {
  test("jpegBytesToPdf embeds real DCTDecode Image XObject and valid PDF 1.4 structure", () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdfBytes = jpegBytesToPdf(fakeJpeg, 1200, 800);
    const latin1 = Buffer.from(pdfBytes).toString("latin1");

    expect(latin1.startsWith("%PDF-1.4\n")).toBe(true);
    expect(latin1).toContain("/Type /XObject");
    expect(latin1).toContain("/Subtype /Image");
    expect(latin1).toContain("/Filter /DCTDecode");
    expect(latin1).toContain("/Width 1200");
    expect(latin1).toContain("/Height 800");
    expect(latin1).toContain("/Im0 Do");
    expect(latin1).toContain("xref");
    expect(latin1.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdfBytes.byteLength).toBeGreaterThan(fakeJpeg.byteLength + 200);
  });
});
