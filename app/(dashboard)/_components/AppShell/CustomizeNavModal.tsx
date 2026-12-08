"use client";

import { useEffect, useState } from "react";
import {
  Check,
  GripVertical,
  Home,
  LayoutGrid,
  Palette,
  Plus,
  Sliders,
  Trash2,
} from "lucide-react";
import { CuButton } from "@/components/ui/CuButton";
import { CuDialog } from "@/components/ui/CuDialog";
import {
  DEFAULT_NAV,
  DEFAULT_SIDEBAR_SECTIONS,
  HOME_LABEL,
  PINNABLE_RAIL_FEATURES,
  RAIL_LABEL,
  type HomeLinkId,
  type NavLayout,
  type RailId,
} from "@/lib/shell/nav";
import {
  ACCENT_OPTIONS,
  useTheme,
  type AccentName,
  type ThemeMode,
} from "@/context/ThemeProvider/ThemeProvider";

export type CustomizeTab = "navigation" | "home" | "sections" | "themes";

const SECTION_LABELS: Record<string, string> = {
  favorites: "Favorites",
  ai_chats: "AI Chats",
  super_agents: "Super Agents",
  channels: "Channels",
  dms: "Direct Messages",
  spaces: "Spaces",
};

const EMOJI_CHOICES = ["📌", "🚀", "⭐", "🔥", "🎯", "💡", "📁", "⚡"];

function moveString(list: string[], from: string, to: string): string[] {
  const next = [...list];
  const a = next.indexOf(from);
  const b = next.indexOf(to);
  if (a < 0 || b < 0 || a === b) return list;
  const [moved] = next.splice(a, 1);
  next.splice(b, 0, moved);
  return next;
}

export default function CustomizeNavModal({
  open,
  initialTab = "navigation",
  layout,
  onClose,
  onSave,
}: {
  open: boolean;
  initialTab?: CustomizeTab;
  layout: NavLayout;
  onClose: () => void;
  onSave: (next: NavLayout) => Promise<void>;
}) {
  const [tab, setTab] = useState<CustomizeTab>(initialTab);
  const [draft, setDraft] = useState<NavLayout>(layout);
  const [newSectionName, setNewSectionName] = useState("");
  const [newSectionEmoji, setNewSectionEmoji] = useState("📌");
  const [dragId, setDragId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { mode, accent, highContrast, setMode, setAccent, setHighContrast } = useTheme();

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setDraft(layout);
      setError("");
    }
  }, [open, initialTab, layout]);

  if (!open) return null;

  const pinnedSet = new Set(draft.pinnedRail);
  const hiddenSet = new Set(draft.hidden);

  const toggleRailPin = (id: RailId) => {
    if (id === "home" || id === "more") return;
    setDraft((prev) => {
      const exists = prev.pinnedRail.includes(id);
      const nextPinned: RailId[] = exists
        ? prev.pinnedRail.filter((x) => x !== id)
        : [...prev.pinnedRail, id];
      return {
        ...prev,
        pinnedRail: nextPinned,
        railTop: [...nextPinned, "more"],
        hidden: exists
          ? Array.from(new Set([...prev.hidden, id]))
          : prev.hidden.filter((x) => x !== id),
      };
    });
  };

  const toggleHomeLink = (id: HomeLinkId) => {
    if (id === "inbox" || id === "replies") return;
    setDraft((prev) => ({
      ...prev,
      hidden: prev.hidden.includes(id)
        ? prev.hidden.filter((x) => x !== id)
        : [...prev.hidden, id],
    }));
  };

  const addCustomSection = () => {
    const title = newSectionName.trim();
    if (!title) return;
    const id = `custom-${Date.now()}`;
    setDraft((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        { id, title: title.slice(0, 40), emoji: newSectionEmoji, items: [], pinnedItems: [] },
      ],
      sidebarSectionOrder: [...prev.sidebarSectionOrder, id],
    }));
    setNewSectionName("");
  };

  const deleteCustomSection = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.id !== id),
      sidebarSectionOrder: prev.sidebarSectionOrder.filter((s) => s !== id),
    }));
  };

  const customSectionMap = new Map(draft.sections.filter((s) => s.id !== "home").map((s) => [s.id, s]));
  const orderedAllSections = Array.from(
    new Set([...draft.sidebarSectionOrder, ...DEFAULT_SIDEBAR_SECTIONS, ...Array.from(customSectionMap.keys())])
  );

  const navOrderList: RailId[] = [
    ...draft.pinnedRail,
    ...PINNABLE_RAIL_FEATURES.filter((id) => !pinnedSet.has(id)),
  ];

  return (
    <CuDialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      title="Customize ClickUp"
      description="Configure Global Navigation, Home Sidebar pages, custom Sections, and Themes."
      contentClassName="max-w-xl"
    >
      <div data-testid="customize-modal" className="flex flex-col">
        {/* 4 Tabs Header */}
        <div className="flex items-center gap-1 border-b border-cu-border bg-cu-surface px-4 py-2 text-xs">
          {(
            [
              ["navigation", "Navigation", Sliders],
              ["home", "Home", Home],
              ["sections", "Sections", LayoutGrid],
              ["themes", "Themes", Palette],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              data-testid={`customize-tab-${id}`}
              onClick={() => setTab(id)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors ${
                tab === id
                  ? "bg-cu-accent text-white"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="max-h-[55vh] overflow-y-auto p-4 custom-scrollbar">
          {tab === "navigation" ? (
            <div className="space-y-1.5">
              <p className="mb-2 text-xs text-cu-text-muted">
                Check items to pin on the Global Navigation Rail. Drag to reorder. <strong>Home</strong> and <strong>More</strong> stay anchored.
              </p>
              {navOrderList.map((id) => {
                const locked = id === "home";
                const checked = locked || pinnedSet.has(id);
                return (
                  <div
                    key={id}
                    draggable={!locked}
                    onDragStart={() => setDragId(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!dragId || locked || dragId === "home") return;
                      if (pinnedSet.has(dragId as RailId) && pinnedSet.has(id)) {
                        const reordered = moveString(draft.pinnedRail, dragId, id) as RailId[];
                        setDraft((prev) => ({
                          ...prev,
                          pinnedRail: ["home", ...reordered.filter((x) => x !== "home")],
                          railTop: ["home", ...reordered.filter((x) => x !== "home"), "more"],
                        }));
                      }
                      setDragId(null);
                    }}
                    className="flex h-9 items-center justify-between rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text"
                  >
                    <div className="flex items-center gap-2">
                      <GripVertical className={`h-3.5 w-3.5 text-cu-text-muted ${locked ? "opacity-30" : "cursor-grab"}`} />
                      <span className="font-medium">{RAIL_LABEL[id]}</span>
                      {locked ? (
                        <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[10px] text-cu-text-muted">Pinned</span>
                      ) : null}
                    </div>
                    <input
                      type="checkbox"
                      data-testid={`customize-nav-check-${id}`}
                      checked={checked}
                      disabled={locked}
                      onChange={() => toggleRailPin(id)}
                      className="accent-cu-accent"
                    />
                  </div>
                );
              })}
            </div>
          ) : null}

          {tab === "home" ? (
            <div className="space-y-1.5">
              <p className="mb-2 text-xs text-cu-text-muted">
                Choose which pages appear in your Home Sidebar. <strong>Inbox</strong> and <strong>Replies</strong> always remain visible.
              </p>
              {(
                [
                  "inbox",
                  "replies",
                  "my-tasks",
                  "assigned",
                  "posts",
                  "all-tasks",
                  "meetings",
                  "skills",
                  "artifacts",
                ] as HomeLinkId[]
              ).map((id) => {
                const locked = id === "inbox" || id === "replies";
                const checked = locked || !hiddenSet.has(id);
                return (
                  <label
                    key={id}
                    className="flex h-9 cursor-pointer items-center justify-between rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text hover:bg-cu-hover/60"
                  >
                    <span className="font-medium">
                      {HOME_LABEL[id]}
                      {locked ? (
                        <span className="ml-2 rounded bg-cu-hover px-1.5 py-0.5 text-[10px] text-cu-text-muted">Required</span>
                      ) : null}
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={locked}
                      onChange={() => toggleHomeLink(id)}
                      className="accent-cu-accent"
                    />
                  </label>
                );
              })}
            </div>
          ) : null}

          {tab === "sections" ? (
            <div className="space-y-3">
              <p className="text-xs text-cu-text-muted">
                Drag to reorder Home Sidebar sections or create custom emoji sections.
              </p>

              {/* Create Custom Section */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-2.5">
                <select
                  aria-label="Section emoji"
                  value={newSectionEmoji}
                  onChange={(e) => setNewSectionEmoji(e.target.value)}
                  className="h-8 rounded-md border border-cu-border bg-cu-page px-1.5 text-sm"
                >
                  {EMOJI_CHOICES.map((em) => (
                    <option key={em} value={em}>{em}</option>
                  ))}
                </select>
                <input
                  data-testid="custom-section-name-input"
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomSection();
                    }
                  }}
                  placeholder="New custom section name…"
                  className="h-8 flex-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                />
                <CuButton
                  variant="primary"
                  size="sm"
                  data-testid="custom-section-add-btn"
                  onClick={addCustomSection}
                >
                  <Plus className="h-3.5 w-3.5" /> Create section
                </CuButton>
              </div>

              <div className="space-y-1.5">
                {orderedAllSections.map((secId) => {
                  const custom = customSectionMap.get(secId);
                  const label = custom ? `${custom.emoji ?? "📌"} ${custom.title}` : SECTION_LABELS[secId] ?? secId;
                  return (
                    <div
                      key={secId}
                      data-testid={`customize-section-${secId}`}
                      draggable
                      onDragStart={() => setDragId(secId)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (!dragId || dragId === secId) return;
                        setDraft((prev) => ({
                          ...prev,
                          sidebarSectionOrder: moveString(orderedAllSections, dragId, secId),
                        }));
                        setDragId(null);
                      }}
                      className="flex h-9 cursor-grab items-center justify-between rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text hover:bg-cu-hover"
                    >
                      <div className="flex items-center gap-2">
                        <GripVertical className="h-3.5 w-3.5 text-cu-text-muted" />
                        {custom ? (
                          <input
                            value={custom.title}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                sections: prev.sections.map((s) =>
                                  s.id === secId ? { ...s, title: e.target.value } : s
                                ),
                              }))
                            }
                            className="h-6 rounded border border-transparent bg-transparent px-1 text-xs font-medium text-cu-text focus:border-cu-accent focus:bg-cu-surface focus:outline-none"
                          />
                        ) : (
                          <span className="font-medium">{label}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {custom ? (
                          <button
                            type="button"
                            onClick={() => deleteCustomSection(secId)}
                            className="rounded p-1 text-cu-text-muted hover:text-red-500"
                            aria-label="Delete custom section"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <span className="text-[10px] text-cu-text-muted">Default</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {tab === "themes" ? (
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-semibold text-cu-text">Appearance</p>
                <div className="grid grid-cols-3 gap-2">
                  {(["light", "dark", "system"] as ThemeMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`theme-mode-${m}`}
                      onClick={() => setMode(m)}
                      className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium capitalize transition-colors ${
                        mode === m
                          ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                          : "border-cu-border bg-cu-page text-cu-text hover:bg-cu-hover"
                      }`}
                    >
                      {mode === m ? <Check className="h-3.5 w-3.5" /> : null}
                      {m}
                    </button>
                  ))}
                </div>
                <label className="mt-2.5 flex cursor-pointer items-center justify-between rounded-lg border border-cu-border bg-cu-page px-3 py-2 text-xs text-cu-text">
                  <span>High Contrast mode</span>
                  <input
                    type="checkbox"
                    checked={highContrast}
                    onChange={(e) => setHighContrast(e.target.checked)}
                    className="accent-cu-accent"
                  />
                </label>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-cu-text">ClickUp 4.0 Theme Colors (10)</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`theme-accent-${opt.id}`}
                      onClick={() => setAccent(opt.id as AccentName)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all ${
                        accent === opt.id
                          ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                          : "border-cu-border bg-cu-page text-cu-text hover:bg-cu-hover"
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-cu-border bg-cu-surface px-4 py-2.5">
          <CuButton
            variant="secondary"
            size="sm"
            onClick={() => setDraft(DEFAULT_NAV)}
          >
            Reset defaults
          </CuButton>
          <div className="flex items-center gap-2">
            <CuButton variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </CuButton>
            <CuButton
              variant="primary"
              size="sm"
              data-testid="customize-save-btn"
              disabled={saving}
              onClick={() => {
                setSaving(true);
                setError("");
                void onSave({
                  ...draft,
                  pinnedRail: Array.from(new Set<RailId>(["home", ...draft.pinnedRail.filter((x) => x !== "more")])),
                  railTop: [...Array.from(new Set<RailId>(["home", ...draft.pinnedRail.filter((x) => x !== "more")])), "more"],
                  hidden: draft.hidden.filter((x) => x !== "home" && x !== "more" && x !== "inbox" && x !== "replies"),
                })
                  .then(() => onClose())
                  .catch((c) => setError(c instanceof Error ? c.message : "Could not save customization."))
                  .finally(() => setSaving(false));
              }}
            >
              {saving ? "Saving…" : "Save changes"}
            </CuButton>
          </div>
        </div>
      </div>
    </CuDialog>
  );
}
