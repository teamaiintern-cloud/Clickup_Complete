import {
  alignItems,
  bringForward,
  buildTemplateItems,
  createHistory,
  orderedFrames,
  pushHistory,
  redoHistory,
  resolveConnectorPoints,
  sanitizeImageUrl,
  sanitizeWhiteboardText,
  sendBackward,
  toggleGroupItems,
  undoHistory,
  validateWhiteboardItemInput,
  whiteboardToPdf,
  type WhiteboardItem,
} from "@/lib/whiteboards/canvas";

describe("whiteboard canvas helpers", () => {
  const sampleItem = (overrides: Partial<WhiteboardItem>): WhiteboardItem => ({
    id: overrides.id ?? "item-1",
    whiteboardId: "wb-1",
    kind: overrides.kind ?? "sticky",
    x: overrides.x ?? 100,
    y: overrides.y ?? 100,
    width: overrides.width ?? 180,
    height: overrides.height ?? 120,
    zIndex: overrides.zIndex ?? 1,
    groupId: overrides.groupId ?? null,
    textContent: overrides.textContent ?? "Note",
    color: overrides.color ?? "#FEF08A",
    points: overrides.points ?? [],
    fromItemId: overrides.fromItemId ?? null,
    toItemId: overrides.toItemId ?? null,
    imagePath: null,
    imageUrl: null,
    frameOrder: overrides.frameOrder ?? 0,
  });

  test("rejects javascript: URLs and sanitizes blocked script/iframe markup", () => {
    expect(sanitizeImageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeImageUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeImageUrl("https://example.com/diagram.png")).toBe("https://example.com/diagram.png");

    const invalid = validateWhiteboardItemInput({
      textContent: "Hello",
      imageUrl: "javascript:alert(1)",
    });
    expect(invalid.ok).toBe(false);

    const scriptBad = validateWhiteboardItemInput({
      textContent: "<script>alert(1)</script>",
    });
    expect(scriptBad.ok).toBe(false);

    expect(sanitizeWhiteboardText('Hi <script>x()</script><img onload="bad()" />')).toBe("Hi <img />");
  });

  test("aligns, reorders z-index, and toggles grouping", () => {
    const a = sampleItem({ id: "a", x: 50, y: 40, width: 100, height: 80, zIndex: 1 });
    const b = sampleItem({ id: "b", x: 200, y: 120, width: 140, height: 80, zIndex: 2 });

    const leftAligned = alignItems([a, b], ["a", "b"], "left");
    expect(leftAligned.map((i) => i.x)).toEqual([50, 50]);

    const forwarded = bringForward([a, b], ["a"]);
    expect(forwarded[0].zIndex).toBeGreaterThan(forwarded[1].zIndex);

    const backwarded = sendBackward(forwarded, ["a"]);
    expect(backwarded[0].zIndex).toBeLessThan(backwarded[1].zIndex);

    const grouped = toggleGroupItems([a, b], ["a", "b"], "grp-1");
    expect(grouped.every((i) => i.groupId === "grp-1")).toBe(true);
    const ungrouped = toggleGroupItems(grouped, ["a", "b"], "grp-2");
    expect(ungrouped.every((i) => i.groupId === null)).toBe(true);
  });

  test("supports undo/redo, connector resolution, templates, presentation frame ordering, and PDF export", () => {
    const a = sampleItem({ id: "a", x: 100, y: 100, width: 100, height: 100 });
    const b = sampleItem({ id: "b", x: 300, y: 100, width: 100, height: 100 });
    const conn = sampleItem({ id: "c", kind: "connector", fromItemId: "a", toItemId: "b", width: 0, height: 0 });
    const pts = resolveConnectorPoints(conn, new Map([["a", a], ["b", b]]));
    expect(pts).toEqual({ x1: 200, y1: 150, x2: 300, y2: 150, mx: 250, my: 150 });

    let hist = createHistory([a, b]);
    hist = pushHistory(hist, [a]);
    expect(hist.present).toHaveLength(1);
    hist = undoHistory(hist);
    expect(hist.present).toHaveLength(2);
    hist = redoHistory(hist);
    expect(hist.present).toHaveLength(1);

    let seq = 0;
    const tplItems = buildTemplateItems("retrospective", "wb-9", () => `id-${++seq}`);
    expect(tplItems.length).toBe(6);
    const frames = orderedFrames(tplItems);
    expect(frames.map((f) => f.textContent)).toEqual(["Went Well", "To Improve", "Action Items"]);

    const pdf = whiteboardToPdf("Architecture Board", tplItems);
    const text = Buffer.from(pdf).toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Architecture Board");
    expect(text).toContain("Went Well");
  });
});
