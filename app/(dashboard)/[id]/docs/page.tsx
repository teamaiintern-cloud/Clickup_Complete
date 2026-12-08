"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  BookOpen,
  CalendarDays,
  ChevronDown,
  FileText,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Plus,
  Search,
  Sparkles,
  StickyNote,
  Tag,
} from "lucide-react";
import WidgetHeader from "../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../_components/ShellStates/ShellBreadcrumbs";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import { docMatchesSearch } from "@/lib/docs/access";
import {
  DocRecord,
  createDoc,
  createDocFromTemplate,
  listDocText,
  listDocs,
  loadNotepad,
  saveNotepad,
  signedDocCover,
} from "@/lib/supabase/docs";

type FilterId = "all" | "mine" | "private" | "shared" | "wiki" | "meeting";

function formatRelativeTime(iso: string): string {
  if (!iso) return "Just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function DocsPage() {
  const params = useParams();
  const router = useRouter();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { userId } = useCurrentAuthUser();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<FilterId>("all");
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [title, setTitle] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [notepadOpen, setNotepadOpen] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [note, setNote] = useState("");
  const noteDirty = useRef(false);

  // Redirect legacy ?doc=<id> links to /docs/[docId]
  useEffect(() => {
    if (typeof window === "undefined" || !workspaceId) return;
    const docParam = new URLSearchParams(window.location.search).get("doc");
    if (docParam) {
      router.replace(`/${workspaceId}/docs/${docParam}`);
    }
  }, [workspaceId, router]);

  const docs = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const people = useQuery({
    queryKey: ["docsHubPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const noteQuery = useQuery({
    queryKey: ["notepad", workspaceId, userId],
    queryFn: () => loadNotepad(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });

  useEffect(() => {
    if (noteQuery.data !== undefined && !noteDirty.current) setNote(noteQuery.data);
  }, [noteQuery.data]);

  const textQuery = useQuery({
    queryKey: ["docText", workspaceId, search],
    queryFn: () => listDocText(workspaceId),
    enabled: Boolean(workspaceId && search.trim()),
  });

  const refreshDocs = () => queryClient.invalidateQueries({ queryKey: ["docs", workspaceId] });

  const startDoc = async (kind: DocRecord["kind"] = "doc", customTitle?: string) => {
    if (!workspaceId) {
      setCreateError("Choose a workspace before creating a doc.");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      const nextTitle =
        customTitle?.trim() ||
        title.trim() ||
        (kind === "meeting_notes" ? "Meeting Notes" : "Untitled");
      const doc = await createDoc(workspaceId, nextTitle, kind);
      setTitle("");
      await refreshDocs();
      router.push(`/${workspaceId}/docs/${doc.id}`);
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : "Could not create the doc.");
    } finally {
      setCreating(false);
    }
  };

  const pageText = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of textQuery.data ?? []) {
      map.set(row.docId, [...(map.get(row.docId) ?? []), row.text]);
    }
    return map;
  }, [textQuery.data]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const doc of docs.data ?? []) {
      if (!doc.isTemplate) {
        for (const t of doc.tags) set.add(t);
      }
    }
    return Array.from(set).sort();
  }, [docs.data]);

  const profileMap = useMemo(() => {
    const map = new Map<string, { name: string }>();
    for (const person of people.data ?? []) {
      map.set(person.id, {
        name: person.signUpFullName || person.signUpEmail || "Member",
      });
    }
    return map;
  }, [people.data]);

  const visible = (docs.data ?? []).filter((doc) => {
    if (doc.isTemplate) return false;
    if (filter === "mine" && doc.createdBy !== userId) return false;
    if (filter === "private" && doc.visibility !== "private") return false;
    if (filter === "shared" && doc.visibility === "private") return false;
    if (filter === "wiki" && doc.kind !== "wiki") return false;
    if (filter === "meeting" && doc.kind !== "meeting_notes") return false;
    if (tag && !doc.tags.some((item) => item.toLowerCase().includes(tag.toLowerCase()))) return false;
    const texts = pageText.get(doc.id) ?? [];
    return docMatchesSearch(doc.title, texts, search);
  });

  const templates = (docs.data ?? []).filter((doc) => doc.isTemplate);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-cu-page">
      <div className="flex min-w-0 flex-1 flex-col bg-cu-page">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "Docs", icon: <FileText className="h-3.5 w-3.5 text-cu-accent" /> },
          ]}
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="docs-create-header"
            disabled={creating}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white"
            onClick={() => void startDoc("doc")}
          >
            <Plus className="h-3.5 w-3.5" />
            New Doc
          </button>
          <button
            type="button"
            onClick={() => setNotepadOpen((v) => !v)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
              notepadOpen
                ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Notepad</span>
          </button>
        </div>
      </WidgetHeader>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
        {/* ClickUp Docs Home Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-cu-text">Docs</h1>
            <p className="text-xs text-cu-text-muted mt-0.5">
              Create collaborative documents, team wikis, and structured meeting notes.
            </p>
          </div>

          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void startDoc("doc");
            }}
          >
            <input
              data-testid="docs-title"
              aria-label="New doc title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Doc title (optional)"
              className="h-9 w-40 sm:w-52 rounded-lg border border-cu-border bg-cu-page px-3 text-sm text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
            <button
              type="submit"
              data-testid="docs-create"
              disabled={creating}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cu-accent px-3.5 text-sm font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-60 shadow-sm transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? "Creating..." : "New Doc"}</span>
            </button>

            <button
              type="button"
              data-testid="docs-new-meeting"
              disabled={creating}
              onClick={() => void startDoc("meeting_notes", title.trim() || "Meeting Notes")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text hover:bg-cu-hover transition-colors"
            >
              <CalendarDays className="h-3.5 w-3.5 text-amber-500" />
              <span>Meeting Notes</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setTemplateMenuOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text hover:bg-cu-hover transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 text-cu-accent" />
                <span>New from Template</span>
                <ChevronDown className="h-3.5 w-3.5 text-cu-text-muted" />
              </button>
              {templateMenuOpen && (
                <div className="absolute right-0 top-full mt-1 w-60 rounded-xl border border-cu-border bg-cu-elevated p-1.5 shadow-xl z-30 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      void startDoc("wiki", "Team Wiki");
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-cu-text hover:bg-cu-hover"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-purple-500" />
                    <span>Team Wiki Starter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      void startDoc("meeting_notes", "Weekly Sync Notes");
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-cu-text hover:bg-cu-hover"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-amber-500" />
                    <span>Meeting Notes Template</span>
                  </button>
                  {templates.length > 0 && <div className="my-1 h-px bg-cu-border" />}
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      data-testid="docs-template"
                      onClick={() => {
                        setTemplateMenuOpen(false);
                        void createDocFromTemplate(tpl.id)
                          .then(async (created) => {
                            await refreshDocs();
                            router.push(`/${workspaceId}/docs/${created.id}`);
                          })
                          .catch((caught) =>
                            setCreateError(caught instanceof Error ? caught.message : "Could not use the template.")
                          );
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-cu-text hover:bg-cu-hover"
                    >
                      <FileText className="h-3.5 w-3.5 text-cu-accent" />
                      <span className="truncate">Use {tpl.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </form>
        </div>

        {createError ? (
          <div
            data-testid="docs-error"
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
          >
            {createError}
          </div>
        ) : null}

        {/* Search, Filter Pills & Tag Filter Bar */}
        <div className="flex flex-col gap-3 rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-cu-border bg-cu-page px-3 h-9">
              <Search className="h-4 w-4 text-cu-text-muted shrink-0" />
              <input
                data-testid="docs-search"
                aria-label="Search docs"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search docs by title or content..."
                className="w-full min-w-0 bg-transparent text-sm text-cu-text placeholder:text-cu-text-muted focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-2.5 h-9">
                <Tag className="h-3.5 w-3.5 text-cu-text-muted shrink-0" />
                <input
                  data-testid="docs-tag"
                  aria-label="Tag filter"
                  value={tag}
                  onChange={(event) => setTag(event.target.value)}
                  placeholder="Filter by tag..."
                  className="w-28 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
                />
              </div>

              <div className="flex items-center rounded-lg border border-cu-border bg-cu-page p-0.5">
                <button
                  type="button"
                  aria-label="Grid view"
                  onClick={() => setViewMode("grid")}
                  className={`rounded-md p-1.5 ${viewMode === "grid" ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-muted hover:text-cu-text"}`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  onClick={() => setViewMode("list")}
                  className={`rounded-md p-1.5 ${viewMode === "list" ? "bg-cu-accent-soft text-cu-accent-text" : "text-cu-text-muted hover:text-cu-text"}`}
                >
                  <ListIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                ["all", "All"],
                ["mine", "My docs"],
                ["private", "Private"],
                ["shared", "Shared"],
                ["wiki", "Wikis"],
                ["meeting", "Meeting notes"],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`docs-filter-${id}`}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    filter === id
                      ? "bg-cu-accent text-white shadow-sm"
                      : "border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                  }`}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {allTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {allTags.slice(0, 6).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTag((prev) => (prev === t ? "" : t))}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      tag === t
                        ? "bg-cu-accent text-white"
                        : "bg-cu-page border border-cu-border text-cu-text-secondary hover:bg-cu-hover"
                    }`}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Docs Grid / List or Empty State */}
        {docs.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-xl border border-cu-border bg-cu-surface" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface p-10 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-cu-accent-soft text-cu-accent">
              <FileText className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-cu-text">
              {(docs.data ?? []).filter((d) => !d.isTemplate).length === 0
                ? "Create your first Doc"
                : "No matching docs"}
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-xs text-cu-text-secondary">
              Write project specs, team wikis, and meeting notes connected directly to your workspace tasks.
            </p>
            <button
              type="button"
              data-testid="docs-create-empty"
              disabled={creating}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-cu-accent px-4 text-sm font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-60"
              onClick={() => void startDoc("doc")}
            >
              <Plus className="h-4 w-4" />
              <span>+ New Doc</span>
            </button>
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((doc) => (
              <DocCard
                key={doc.id}
                doc={doc}
                workspaceId={workspaceId}
                author={profileMap.get(doc.createdBy)}
              />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-cu-border overflow-hidden rounded-xl border border-cu-border bg-cu-surface">
            {visible.map((doc) => (
              <DocRow
                key={doc.id}
                doc={doc}
                workspaceId={workspaceId}
                author={profileMap.get(doc.createdBy)}
              />
            ))}
          </div>
        )}

        {/* Saved Templates Strip */}
        {templates.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cu-text-muted">
              Saved Workspace Templates
            </h2>
            <div className="flex flex-wrap gap-2">
              {templates.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  data-testid="docs-template"
                  onClick={() =>
                    void createDocFromTemplate(doc.id)
                      .then(async (created) => {
                        await refreshDocs();
                        router.push(`/${workspaceId}/docs/${created.id}`);
                      })
                      .catch((caught) =>
                        setCreateError(caught instanceof Error ? caught.message : "Could not use the template.")
                      )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 py-1.5 text-xs font-medium text-cu-text hover:border-cu-accent hover:bg-cu-hover transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5 text-cu-accent" />
                  <span>Use {doc.title}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Personal Workspace Notepad */}
        {notepadOpen && (
          <section className="rounded-xl border border-cu-border bg-cu-surface p-4 space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="workspace-notepad" className="flex items-center gap-2 text-xs font-semibold text-cu-text">
                <StickyNote className="h-3.5 w-3.5 text-amber-500" />
                <span>Personal Notepad (Private to you)</span>
              </label>
              <span className="text-[11px] text-cu-text-muted">Auto-saves on blur</span>
            </div>
            <textarea
              id="workspace-notepad"
              data-testid="notepad-body"
              aria-label="Notepad"
              value={note}
              placeholder="Jot down private scratch notes..."
              onChange={(event) => {
                noteDirty.current = true;
                setNote(event.target.value);
              }}
              onBlur={(event) => {
                if (workspaceId) void saveNotepad(workspaceId, event.target.value);
              }}
              className="h-24 w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-sm text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
          </section>
        )}
      </div>
    </div>
    </div>
  );
}

function DocIconBadge({ kind }: { kind: DocRecord["kind"] }) {
  if (kind === "wiki") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-500/15 text-purple-600 dark:text-purple-300">
        <BookOpen className="h-4 w-4" />
      </span>
    );
  }
  if (kind === "meeting_notes") {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
        <CalendarDays className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-300">
      <FileText className="h-4 w-4" />
    </span>
  );
}

function DocCard({
  doc,
  workspaceId,
  author,
}: {
  doc: DocRecord;
  workspaceId: string;
  author?: { name: string; avatar?: string };
}) {
  const [cover, setCover] = useState("");
  useEffect(() => {
    if (!doc.coverPath) {
      setCover("");
      return;
    }
    void signedDocCover(doc.coverPath).then(setCover).catch(() => setCover(""));
  }, [doc.coverPath]);

  const kindLabel = doc.kind === "wiki" ? "Wiki" : doc.kind === "meeting_notes" ? "Meeting notes" : "Doc";
  const authorName = author?.name || "Member";
  const initial = authorName.trim().charAt(0).toUpperCase() || "M";

  return (
    <Link
      href={`/${workspaceId}/docs/${doc.id}`}
      data-testid="docs-item"
      data-title={doc.title}
      className="group flex flex-col overflow-hidden rounded-xl border border-cu-border bg-cu-page text-left shadow-sm transition-all hover:border-cu-accent/60 hover:shadow-md"
    >
      {cover ? (
        <img alt="" src={cover} className="h-24 w-full object-cover" />
      ) : (
        <div
          data-testid="doc-card-cover"
          className="h-20 w-full bg-gradient-to-br from-cu-accent-soft via-cu-surface to-blue-500/10"
        />
      )}

      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="flex items-start gap-2.5">
          <DocIconBadge kind={doc.kind} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-cu-text group-hover:text-cu-accent-text">
                {doc.title}
              </span>
              {doc.kind === "wiki" && doc.wikiVerified && (
                <span title="Verified Wiki" className="inline-flex shrink-0 items-center gap-0.5 text-sky-500">
                  <BadgeCheck className="h-4 w-4" />
                  <span className="sr-only">Verified</span>
                </span>
              )}
              {doc.visibility === "private" && (
                <Lock className="h-3 w-3 shrink-0 text-cu-text-muted" aria-label="Private" />
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-cu-surface px-2 py-0.5 text-[11px] font-medium text-cu-text-secondary border border-cu-border">
                {kindLabel}
              </span>
              {doc.kind === "meeting_notes" && <span className="sr-only">Notes</span>}
              {doc.tags.slice(0, 3).map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-cu-accent-soft px-2 py-0.5 text-[10px] font-medium text-cu-accent-text"
                >
                  #{t}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-auto flex items-center justify-between pt-2 border-t border-cu-border text-[11px] text-cu-text-muted">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cu-accent text-[10px] font-bold text-white">
              {initial}
            </span>
            <span className="truncate">{authorName}</span>
          </span>
          <time dateTime={doc.updatedAt} className="shrink-0">
            {formatRelativeTime(doc.updatedAt)}
          </time>
        </div>
      </div>
    </Link>
  );
}

function DocRow({
  doc,
  workspaceId,
  author,
}: {
  doc: DocRecord;
  workspaceId: string;
  author?: { name: string; avatar?: string };
}) {
  const kindLabel = doc.kind === "wiki" ? "Wiki" : doc.kind === "meeting_notes" ? "Meeting notes" : "Doc";
  const authorName = author?.name || "Member";

  return (
    <Link
      href={`/${workspaceId}/docs/${doc.id}`}
      data-testid="docs-item"
      data-title={doc.title}
      className="flex flex-wrap items-center justify-between gap-3 bg-cu-page px-4 py-2.5 hover:bg-cu-hover transition-colors"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <DocIconBadge kind={doc.kind} />
        <span className="truncate text-sm font-medium text-cu-text">{doc.title}</span>
        {doc.kind === "wiki" && doc.wikiVerified && (
          <BadgeCheck className="h-4 w-4 shrink-0 text-sky-500" aria-label="Verified" />
        )}
        <span className="rounded-full bg-cu-surface px-2 py-0.5 text-[11px] text-cu-text-secondary border border-cu-border">
          {kindLabel}
        </span>
      </div>
      <div className="flex items-center gap-3 text-xs text-cu-text-muted shrink-0">
        <span>{authorName}</span>
        <time dateTime={doc.updatedAt}>{formatRelativeTime(doc.updatedAt)}</time>
      </div>
    </Link>
  );
}
