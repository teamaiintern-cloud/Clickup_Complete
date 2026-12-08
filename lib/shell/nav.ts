export const PINNABLE_RAIL_FEATURES = [
  "home",
  "spaces",
  "inbox",
  "chat",
  "planner",
  "ai",
  "teams",
  "docs",
  "dashboard",
  "whiteboards",
  "forms",
  "clips",
  "goals",
  "timesheets",
  "pulse",
  "sprints",
  "automations",
  "templates",
  "import",
  "apps",
  "trash",
] as const;

export const RAIL_TOP_DEFAULT = [
  "home",
  "inbox",
  "chat",
  "planner",
  "ai",
  "teams",
  "dashboard",
  "more",
] as const;

export const RAIL_TOP = [...PINNABLE_RAIL_FEATURES, "more"] as const;
export const RAIL_BOTTOM = ["labs", "install", "invite", "upgrade"] as const;

export const HOME_LINKS = [
  "new",
  "inbox",
  "replies",
  "assigned",
  "posts",
  "skills",
  "artifacts",
  "meetings",
  "my-tasks",
  "all-tasks",
  "more",
] as const;

export const DEFAULT_SIDEBAR_SECTIONS = [
  "favorites",
  "ai_chats",
  "super_agents",
  "channels",
  "dms",
  "spaces",
] as const;

export type SidebarSectionKey = (typeof DEFAULT_SIDEBAR_SECTIONS)[number];
export type RailId = (typeof RAIL_TOP)[number] | (typeof RAIL_BOTTOM)[number];
export type HomeLinkId = (typeof HOME_LINKS)[number];

export type CustomSectionItem = {
  kind: "space" | "folder" | "list" | "task" | "channel" | "dm" | "doc" | "whiteboard" | "dashboard";
  id: string;
  label: string;
  href: string;
};

export type HomeSection = {
  id: string;
  title: string;
  emoji?: string;
  items: HomeLinkId[];
  pinnedItems?: CustomSectionItem[];
};

export type NavLayout = {
  railTop: RailId[];
  railBottom: RailId[];
  pinnedRail: RailId[];
  home: HomeLinkId[];
  hidden: string[];
  sections: HomeSection[];
  sidebarSectionOrder: string[];
};

export const DEFAULT_PINNED_RAIL: RailId[] = [
  "home",
  "inbox",
  "chat",
  "planner",
  "ai",
  "teams",
  "dashboard",
];

export const DEFAULT_NAV: NavLayout = {
  railTop: [...RAIL_TOP_DEFAULT],
  railBottom: [...RAIL_BOTTOM],
  pinnedRail: [...DEFAULT_PINNED_RAIL],
  home: ["new", "inbox", "replies", "assigned", "posts", "skills", "artifacts", "meetings", "my-tasks", "more"],
  hidden: [],
  sections: [
    {
      id: "home",
      title: "Home",
      items: ["new", "inbox", "replies", "assigned", "posts", "skills", "artifacts", "meetings", "my-tasks", "more"],
    },
  ],
  sidebarSectionOrder: [...DEFAULT_SIDEBAR_SECTIONS],
};

const RAIL_SET = new Set<string>([...RAIL_TOP, ...RAIL_BOTTOM]);
const HOME_SET = new Set<string>(HOME_LINKS);

function keepUnique<T extends string>(values: unknown, allowed: Set<string>, fallback: readonly T[]): T[] {
  const incoming = Array.isArray(values)
    ? values.filter((item): item is T => typeof item === "string" && allowed.has(item))
    : [];
  const seen = new Set<string>();
  const ordered: T[] = [];
  for (const item of [...incoming, ...fallback]) {
    if (seen.has(item)) continue;
    seen.add(item);
    ordered.push(item);
  }
  return ordered;
}

export function normalizeNav(raw: unknown): NavLayout {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const home = keepUnique(obj.home, HOME_SET, DEFAULT_NAV.home);
  const hidden = Array.isArray(obj.hidden)
    ? obj.hidden.filter(
        (item): item is string =>
          typeof item === "string" &&
          item !== "home" &&
          item !== "more" &&
          (RAIL_SET.has(item) || HOME_SET.has(item))
      )
    : [];

  // Build pinnedRail from either explicit pinnedRail OR legacy railTop - hidden
  let pinnedRail: RailId[];
  if (Array.isArray(obj.pinnedRail)) {
    const rawPinned = obj.pinnedRail.filter(
      (id): id is RailId => typeof id === "string" && RAIL_SET.has(id) && id !== "more"
    );
    const dedup = Array.from(new Set<RailId>(["home", ...rawPinned]));
    pinnedRail = dedup;
  } else {
    const legacyTop = keepUnique(obj.railTop, new Set<string>(RAIL_TOP), RAIL_TOP_DEFAULT);
    const hiddenSet = new Set(hidden);
    pinnedRail = Array.from(
      new Set<RailId>([
        "home",
        ...legacyTop.filter((id) => id !== "more" && !hiddenSet.has(id)),
      ])
    );
  }

  const sections: HomeSection[] = Array.isArray(obj.sections)
    ? obj.sections
        .map((section, index) => {
          const row = section && typeof section === "object" ? (section as Record<string, unknown>) : {};
          const title =
            typeof row.title === "string" && row.title.trim()
              ? row.title.trim().slice(0, 40)
              : `Section ${index + 1}`;
          const id = typeof row.id === "string" && row.id ? row.id : `section-${index}`;
          const emoji = typeof row.emoji === "string" ? row.emoji.slice(0, 8) : undefined;
          const pinnedItems = Array.isArray(row.pinnedItems)
            ? (row.pinnedItems as CustomSectionItem[]).filter(
                (p) => p && typeof p.id === "string" && typeof p.label === "string" && typeof p.href === "string"
              )
            : [];
          return {
            id,
            title,
            emoji,
            items: keepUnique(row.items, HOME_SET, []),
            pinnedItems,
          };
        })
        .filter((s) => s.title)
    : [];

  const rawOrder = Array.isArray(obj.sidebarSectionOrder)
    ? obj.sidebarSectionOrder.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
  const customSectionIds = sections.filter((s) => s.id !== "home").map((s) => s.id);
  const sidebarSectionOrder = Array.from(
    new Set([...rawOrder, ...DEFAULT_SIDEBAR_SECTIONS, ...customSectionIds])
  );

  return {
    railTop: [...pinnedRail, "more"],
    railBottom: keepUnique(obj.railBottom, new Set<string>(RAIL_BOTTOM), RAIL_BOTTOM),
    pinnedRail,
    home,
    hidden,
    sections: sections.length > 0 ? sections : [{ id: "home", title: "Home", items: home }],
    sidebarSectionOrder,
  };
}

export const RAIL_LABEL: Record<RailId, string> = {
  home: "Home",
  spaces: "Spaces",
  inbox: "Inbox",
  chat: "Chat",
  planner: "Planner",
  ai: "AI",
  teams: "Teams",
  docs: "Docs",
  dashboard: "Dashboards",
  whiteboards: "Whiteboards",
  forms: "Forms",
  clips: "Clips",
  goals: "Goals",
  timesheets: "Timesheets",
  pulse: "Pulse",
  sprints: "Sprints",
  automations: "Automations",
  templates: "Templates",
  import: "Import",
  apps: "App Center",
  trash: "Trash",
  more: "More",
  labs: "Labs",
  install: "Install",
  invite: "Invite",
  upgrade: "Upgrade",
};

export const RAIL_SHORT_LABEL: Record<RailId, string> = {
  home: "Home",
  spaces: "Spaces",
  inbox: "Inbox",
  chat: "Chat",
  planner: "Planner",
  ai: "AI",
  teams: "Teams",
  docs: "Docs",
  dashboard: "Dash",
  whiteboards: "Boards",
  forms: "Forms",
  clips: "Clips",
  goals: "Goals",
  timesheets: "Time",
  pulse: "Pulse",
  sprints: "Sprints",
  automations: "Auto",
  templates: "Tmpl",
  import: "Import",
  apps: "Apps",
  trash: "Trash",
  more: "More",
  labs: "Labs",
  install: "Apps",
  invite: "Invite",
  upgrade: "Upgrade",
};

export const HOME_LABEL: Record<HomeLinkId, string> = {
  new: "New",
  inbox: "Inbox",
  replies: "Replies",
  assigned: "Assigned Comments",
  posts: "Posts",
  skills: "Skills",
  artifacts: "Artifacts",
  meetings: "Meetings",
  "my-tasks": "My Tasks",
  "all-tasks": "All Tasks",
  more: "More",
};

export function railHref(id: RailId, workspaceId: string): string | null {
  if (!workspaceId) return null;
  const base = `/${workspaceId}`;
  switch (id) {
    case "home": return `${base}/home`;
    case "spaces": return `${base}/all-tasks`;
    case "inbox": return `${base}/inbox`;
    case "chat": return `${base}/chat`;
    case "planner": return `${base}/planner`;
    case "ai": return `${base}/ai`;
    case "teams": return `${base}/teams`;
    case "docs": return `${base}/docs`;
    case "dashboard": return `${base}/dashboards`;
    case "whiteboards": return `${base}/whiteboards`;
    case "forms": return `${base}/forms`;
    case "clips": return `${base}/clips`;
    case "goals": return `${base}/goals`;
    case "timesheets": return `${base}/timesheets`;
    case "pulse": return `${base}/pulse`;
    case "sprints": return `${base}/sprints`;
    case "automations": return `${base}/automations`;
    case "templates": return `${base}/templates`;
    case "import": return `${base}/import`;
    case "apps": return `${base}/apps`;
    case "trash": return `${base}/trash`;
    case "more": return `${base}/more`;
    case "labs": return `${base}/labs`;
    case "install": return `${base}/apps`;
    case "upgrade": return `${base}/upgrade`;
    default: return null;
  }
}

export function activeRailIdForPathname(pathname: string, workspaceId: string): RailId | null {
  if (!workspaceId) return null;
  const base = `/${workspaceId}`;
  const candidates: RailId[] = [
    "whiteboards",
    "dashboard",
    "docs",
    "forms",
    "clips",
    "goals",
    "timesheets",
    "pulse",
    "sprints",
    "automations",
    "templates",
    "import",
    "apps",
    "trash",
    "teams",
    "planner",
    "chat",
    "inbox",
    "ai",
    "spaces",
    "home",
  ];
  for (const id of candidates) {
    const href = railHref(id, workspaceId);
    if (href && (pathname === href || pathname.startsWith(`${href}/`))) {
      return id;
    }
  }
  if (pathname.startsWith(`${base}/o/`) || pathname.startsWith(`${base}/f/`) || pathname.startsWith(`${base}/l/`)) {
    return "spaces";
  }
  return null;
}

export function homeHref(id: HomeLinkId, workspaceId: string): string | null {
  if (!workspaceId) return null;
  const base = `/${workspaceId}`;
  if (id === "new") return null;
  if (id === "inbox") return `${base}/inbox`;
  if (id === "replies") return `${base}/replies`;
  if (id === "assigned") return `${base}/assigned`;
  if (id === "posts") return `${base}/posts`;
  if (id === "skills") return `${base}/skills`;
  if (id === "artifacts") return `${base}/artifacts`;
  if (id === "meetings") return `${base}/meetings`;
  if (id === "my-tasks") return `${base}/my-tasks`;
  if (id === "all-tasks") return `${base}/all-tasks`;
  if (id === "more") return `${base}/more`;
  return null;
}
