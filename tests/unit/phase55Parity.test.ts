import {
  buildTemplateItems,
  buildConnectorSvgPath,
  resolveConnectorPoints,
  WHITEBOARD_TEMPLATES,
  SHAPE_CATALOG,
  type WhiteboardItem,
} from "@/lib/whiteboards/canvas";
import {
  EMPTY_FILTER_TREE,
  evaluateFilterTree,
  countActiveFilters,
  normalizeFilterTree,
  type DashboardFilterTree,
  type FilterableTask,
} from "@/lib/dashboards/filters";
import {
  DEFAULT_NAV,
  PINNABLE_RAIL_FEATURES,
  RAIL_SHORT_LABEL,
  normalizeNav,
  activeRailIdForPathname,
} from "@/lib/shell/nav";

function makeItem(partial: Partial<WhiteboardItem> & { id: string; kind: WhiteboardItem["kind"] }): WhiteboardItem {
  return {
    id: partial.id,
    whiteboardId: "wb-1",
    kind: partial.kind,
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    width: partial.width ?? 120,
    height: partial.height ?? 60,
    zIndex: partial.zIndex ?? 1,
    groupId: null,
    textContent: partial.textContent ?? "",
    color: partial.color ?? "#ede9fe",
    points: [],
    fromItemId: partial.fromItemId ?? null,
    toItemId: partial.toItemId ?? null,
    imagePath: null,
    imageUrl: null,
    frameOrder: 0,
    rotation: 0,
    locked: false,
  };
}

describe("Phase 5.5 Whiteboards Parity Helpers", () => {
  test("exports all 10 ClickUp shapes and 8 ClickUp templates", () => {
    expect(SHAPE_CATALOG.length).toBeGreaterThanOrEqual(10);
    expect(WHITEBOARD_TEMPLATES.length).toBe(8);
    const ids = WHITEBOARD_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "flowchart",
        "sprint_planning",
        "retrospective",
        "eisenhower",
        "impact_effort",
        "user_story_map",
        "org_chart",
        "mind_map",
      ])
    );
  });

  test("buildTemplateItems produces valid non-empty items for every template", () => {
    let seq = 0;
    for (const tpl of WHITEBOARD_TEMPLATES) {
      const items = buildTemplateItems(tpl.id, "wb-test", () => `id-${++seq}`);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.id).toBeTruthy();
        expect(typeof item.x).toBe("number");
        expect(typeof item.y).toBe("number");
      }
    }
  });

  test("smart connectors anchor cleanly to outer shape borders and support elbow/curved/straight paths", () => {
    const a = makeItem({ id: "a", kind: "rect", x: 100, y: 100, width: 120, height: 60, textContent: "Start" });
    const b = makeItem({ id: "b", kind: "diamond", x: 340, y: 100, width: 120, height: 60, textContent: "Decision" });
    const conn = makeItem({ id: "c", kind: "connector", fromItemId: "a", toItemId: "b", zIndex: 3 });

    const map = new Map<string, WhiteboardItem>([
      ["a", a],
      ["b", b],
    ]);
    const pts = resolveConnectorPoints(conn, map);
    expect(pts).not.toBeNull();
    if (!pts) return;

    // Horizontal connection exits right border of A (x=220) and enters left border of B (x=340)
    expect(pts.x1).toBe(220);
    expect(pts.y1).toBe(130);
    expect(pts.x2).toBe(340);
    expect(pts.y2).toBe(130);

    expect(buildConnectorSvgPath(pts, "straight")).toBe("M 220 130 L 340 130");
    expect(buildConnectorSvgPath(pts, "elbow")).toContain("L");
    expect(buildConnectorSvgPath(pts, "curved")).toContain("C");
  });
});

describe("Phase 5.5 Dashboards Mixed AND/OR Filter Engine", () => {
  const sampleTasks: FilterableTask[] = [
    {
      id: "1",
      name: "Ship Whiteboard Frames",
      status: "in_progress",
      priority: "urgent",
      assigneeIds: ["u1"],
      tags: ["frontend", "p0"],
      sprintPoints: 8,
      dueDate: "2026-12-01T00:00:00.000Z",
      listId: "l1",
      spaceName: "Engineering",
      timeTrackedMinutes: 60,
    },
    {
      id: "2",
      name: "Write SQL Docs",
      status: "todo",
      priority: "low",
      assigneeIds: ["u2"],
      tags: ["docs"],
      sprintPoints: 2,
      dueDate: "2027-01-10T00:00:00.000Z",
      listId: "l2",
      spaceName: "Engineering",
      timeTrackedMinutes: 0,
    },
    {
      id: "3",
      name: "Fix Billing Webhook",
      status: "completed",
      priority: "high",
      assigneeIds: [],
      tags: ["backend", "p0"],
      sprintPoints: 5,
      listId: "l1",
      spaceName: "Billing",
      timeTrackedMinutes: 120,
    },
  ];

  test("empty filter tree matches all tasks", () => {
    expect(countActiveFilters(EMPTY_FILTER_TREE)).toBe(0);
    expect(sampleTasks.filter((t) => evaluateFilterTree(EMPTY_FILTER_TREE, t))).toHaveLength(3);
  });

  test("evaluates nested AND/OR groups accurately", () => {
    const tree: DashboardFilterTree = {
      combinator: "OR",
      groups: [
        {
          id: "g1",
          combinator: "AND",
          rules: [
            { id: "r1", field: "priority", operator: "eq", value: "urgent" },
            { id: "r2", field: "tag", operator: "contains", value: "p0" },
          ],
        },
        {
          id: "g2",
          combinator: "AND",
          rules: [
            { id: "r3", field: "status", operator: "eq", value: "completed" },
            { id: "r4", field: "assignee", operator: "is_empty", value: "" },
          ],
        },
      ],
    };

    expect(countActiveFilters(tree)).toBe(4);
    const matched = sampleTasks.filter((t) => evaluateFilterTree(tree, t)).map((t) => t.id);
    expect(matched).toEqual(["1", "3"]);
  });

  test("normalizes malformed filter input safely", () => {
    const normalized = normalizeFilterTree({ combinator: "INVALID", groups: "bad" });
    expect(normalized).toEqual(EMPTY_FILTER_TREE);
  });
});

describe("Phase 5.5 Navigation, Pinning & Custom Emoji Sections", () => {
  test("every pinnable feature has a short non-wrapping rail label", () => {
    for (const id of PINNABLE_RAIL_FEATURES) {
      expect(RAIL_SHORT_LABEL[id]).toBeTruthy();
      expect(RAIL_SHORT_LABEL[id].length).toBeLessThanOrEqual(8);
    }
  });

  test("normalizeNav preserves pinnedRail and custom emoji sections", () => {
    const nav = normalizeNav({
      pinnedRail: ["home", "whiteboards", "dashboard"],
      sections: [
        { id: "sec_1", title: "Launch Ops", emoji: "🚀", items: ["inbox"] },
      ],
    });
    expect(nav.pinnedRail).toEqual(["home", "whiteboards", "dashboard"]);
    expect(nav.sections.some((s) => s.title === "Launch Ops" && s.emoji === "🚀")).toBe(true);
  });

  test("activeRailIdForPathname maps unpinned hub routes for temporary rail icon", () => {
    expect(activeRailIdForPathname("/ws-123/whiteboards/wb-1", "ws-123")).toBe("whiteboards");
    expect(activeRailIdForPathname("/ws-123/dashboards", "ws-123")).toBe("dashboard");
    expect(activeRailIdForPathname("/ws-123/goals", "ws-123")).toBe("goals");
    expect(activeRailIdForPathname("/ws-123/timesheets", "ws-123")).toBe("timesheets");
    expect(DEFAULT_NAV.pinnedRail).toContain("home");
  });
});
