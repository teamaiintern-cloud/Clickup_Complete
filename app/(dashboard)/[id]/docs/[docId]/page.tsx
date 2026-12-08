"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  BadgeCheck,
  ChevronRight,
  Copy,
  FilePlus2,
  ImagePlus,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
const DocBlockEditor = dynamic(() => import("../../../_components/Docs/DocBlockEditor"), {
  ssr: false,
  loading: () => <div className="h-32 animate-pulse rounded-xl bg-cu-surface" />,
});
import DocCommentsAside from "../../../_components/Docs/DocCommentsAside";
const DocCollab = dynamic(() => import("../../../_components/Docs/DocCollab"), {
  ssr: false,
  loading: () => <div className="h-32 animate-pulse rounded-xl bg-cu-surface" />,
});
import SyncedBlocks from "../../../_components/Docs/SyncedBlocks";
import WidgetHeader from "../../../_components/SubNavBar/WidgetHeader";
import { ShellBreadcrumbs, WorkspaceBadgeIcon } from "../../../_components/ShellStates/ShellBreadcrumbs";
import { PermissionDeniedState } from "../../../_components/ShellStates/PermissionDeniedState";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  DocPageRecord,
  DocRecord,
  createDocPage,
  currentDocAccess,
  deleteDoc,
  deleteDocPage,
  getDoc,
  grantDocAccess,
  issueDocShare,
  listDocPages,
  listDocPermissions,
  listDocs,
  revokeDocAccess,
  revokeDocShare,
  saveDocTemplate,
  savePageVersion,
  signedDocCover,
  updateDoc,
  updateDocPage,
  uploadDocCover,
} from "@/lib/supabase/docs";

export default function DocEditorPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const docId = typeof params?.docId === "string" ? params.docId : "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shareOpen) return;
    const onDown = (e: MouseEvent) => {
      if (shareRef.current && !shareRef.current.contains(e.target as Node)) {
        setShareOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [shareOpen]);
  const [pageId, setPageId] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [body, setBody] = useState("");
  const bodyRef = useRef(body);
  const writeBody = (value: string) => {
    bodyRef.current = value;
    setBody(value);
  };

  const [renamingPageId, setRenamingPageId] = useState<string | null>(null);
  const [renamingPageTitle, setRenamingPageTitle] = useState("");
  const [newTagDraft, setNewTagDraft] = useState("");
  const [grantUser, setGrantUser] = useState("");
  const [grantAccess, setGrantAccess] = useState<"view" | "comment" | "edit">("view");
  const [coverUrl, setCoverUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const docQuery = useQuery({
    queryKey: ["doc", docId],
    queryFn: () => getDoc(docId),
    enabled: Boolean(docId),
  });
  const docsQuery = useQuery({
    queryKey: ["docs", workspaceId],
    queryFn: () => listDocs(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const pagesQuery = useQuery({
    queryKey: ["docPages", docId],
    queryFn: () => listDocPages(docId),
    enabled: Boolean(docId),
  });
  const accessQuery = useQuery({
    queryKey: ["docAccess", docId],
    queryFn: () => currentDocAccess(docId),
    enabled: Boolean(docId),
  });
  const permissionsQuery = useQuery({
    queryKey: ["docPermissions", docId],
    queryFn: () => listDocPermissions(docId),
    enabled: Boolean(docId),
  });
  const peopleQuery = useQuery({
    queryKey: ["docEditorPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const doc = docQuery.data ?? null;
  const pages = pagesQuery.data ?? [];
  const selectedPage = pages.find((page) => page.id === pageId) ?? pages[0] ?? null;

  useEffect(() => {
    if (!selectedPage) return;
    setPageId(selectedPage.id);
    setPageTitle(selectedPage.title);
    writeBody(selectedPage.bodyText);
  }, [selectedPage?.id, selectedPage?.title, selectedPage?.bodyText]);

  useEffect(() => {
    if (!doc?.coverPath) {
      setCoverUrl("");
      return;
    }
    void signedDocCover(doc.coverPath).then(setCoverUrl).catch(() => setCoverUrl(""));
  }, [doc?.coverPath]);

  const canEdit = accessQuery.data === "edit";
  const canComment = accessQuery.data === "comment" || accessQuery.data === "edit";

  const refreshDoc = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["doc", docId] }),
      queryClient.invalidateQueries({ queryKey: ["docs", workspaceId] }),
    ]);
  const refreshPages = () => queryClient.invalidateQueries({ queryKey: ["docPages", docId] });
  const refreshPermissions = () => queryClient.invalidateQueries({ queryKey: ["docPermissions", docId] });

  const profileMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of peopleQuery.data ?? []) {
      map.set(p.id, p.signUpFullName || p.signUpEmail || p.id);
    }
    return map;
  }, [peopleQuery.data]);

  const orderedTree = useMemo(() => {
    const sorted = [...pages].sort((a, b) => a.position - b.position);
    const byParent = new Map<string | null, DocPageRecord[]>();
    for (const p of sorted) {
      const key = p.parentPageId ?? null;
      byParent.set(key, [...(byParent.get(key) ?? []), p]);
    }
    const result: { page: DocPageRecord; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const item of byParent.get(parentId) ?? []) {
        result.push({ page: item, depth });
        walk(item.id, depth + 1);
      }
    };
    walk(null, 0);
    // Include any orphaned pages
    const seen = new Set(result.map((r) => r.page.id));
    for (const p of sorted) {
      if (!seen.has(p.id)) result.push({ page: p, depth: 0 });
    }
    return result;
  }, [pages]);

  if (docQuery.isLoading || accessQuery.isLoading) {
    return (
      <div className="flex flex-1 flex-col bg-cu-page p-6">
        <div className="h-8 w-56 animate-pulse rounded bg-cu-surface" />
        <div className="mt-4 h-64 animate-pulse rounded-xl bg-cu-surface" />
      </div>
    );
  }

  if (!doc || accessQuery.data === null) {
    return (
      <PermissionDeniedState
        title="Doc unavailable"
        description="This doc does not exist or you do not have permission to view it."
        backHref={workspaceId ? `/${workspaceId}/docs` : "/"}
      />
    );
  }

  const saveCurrentPage = (value?: string) => {
    if (!selectedPage || !canEdit) return;
    const next = value ?? bodyRef.current;
    setError("");
    void updateDocPage(selectedPage.id, { title: pageTitle.trim() || selectedPage.title, bodyText: next })
      .then(() => savePageVersion(selectedPage.id, next))
      .then(() => {
        setNotice("Saved");
        return refreshPages();
      })
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save the page."));
  };

  const movePage = (direction: -1 | 1) => {
    if (!selectedPage || !canEdit) return;
    const ordered = [...pages].sort((a, b) => a.position - b.position);
    const index = ordered.findIndex((p) => p.id === selectedPage.id);
    const swap = ordered[index + direction];
    if (!swap) return;
    void Promise.all([
      updateDocPage(selectedPage.id, { position: swap.position }),
      updateDocPage(swap.id, { position: selectedPage.position }),
    ]).then(refreshPages);
  };

  const addTag = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || !canEdit) return;
    const nextTags = Array.from(new Set([...doc.tags, cleaned]));
    void updateDoc(doc.id, { tags: nextTags }).then(refreshDoc);
    setNewTagDraft("");
  };

  const shareUrl =
    doc.shareToken && !doc.shareRevoked
      ? `/share/doc/${doc.shareToken}`
      : "";

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-cu-page">
      {/* Top Bar */}
      <WidgetHeader className="justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? "Collapse pages sidebar" : "Expand pages sidebar"}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-cu-text-secondary hover:bg-cu-hover"
          >
            {sidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>

          <Link
            href={`/${workspaceId}/docs`}
            data-testid="docs-back-hub"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Docs</span>
          </Link>

          <ShellBreadcrumbs
            items={[
              {
                label: workspace?.name || "Workspace",
                href: workspaceId ? `/${workspaceId}/home` : "/",
                icon: <WorkspaceBadgeIcon name={workspace?.name} />,
              },
              { label: "Docs", href: `/${workspaceId}/docs` },
              { label: doc.title },
            ]}
          />
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <select
            data-testid="docs-kind"
            aria-label="Doc kind"
            disabled={!canEdit}
            value={doc.kind}
            onChange={(event) => void updateDoc(doc.id, { kind: event.target.value as DocRecord["kind"] }).then(refreshDoc)}
            className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text disabled:opacity-60"
          >
            <option value="doc">Doc</option>
            <option value="wiki">Wiki</option>
            <option value="meeting_notes">Meeting notes</option>
          </select>

          {doc.kind === "wiki" && (
            <label
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium ${
                doc.wikiVerified
                  ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                  : "border-cu-border bg-cu-surface text-cu-text-secondary"
              }`}
            >
              <input
                data-testid="docs-verified"
                type="checkbox"
                disabled={!canEdit}
                checked={doc.wikiVerified}
                onChange={(event) => void updateDoc(doc.id, { wikiVerified: event.target.checked }).then(refreshDoc)}
              />
              <BadgeCheck className="h-3.5 w-3.5 text-sky-500" />
              <span>Verified</span>
            </label>
          )}

          <div className="relative" ref={shareRef}>
            <button
              type="button"
              data-testid="docs-share-open"
              onClick={() => setShareOpen((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>

            {shareOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-80 rounded-xl border border-cu-border bg-cu-elevated p-3.5 shadow-2xl z-40 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-cu-text flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-cu-accent" />
                    Share & Permissions
                  </span>
                  <button type="button" onClick={() => setShareOpen(false)} className="text-cu-text-muted hover:text-cu-text">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-cu-text-secondary">Workspace access</label>
                  <select
                    data-testid="docs-visibility"
                    aria-label="Doc visibility"
                    disabled={!canEdit}
                    value={doc.visibility}
                    onChange={(event) =>
                      void updateDoc(doc.id, { visibility: event.target.value as DocRecord["visibility"] }).then(refreshDoc)
                    }
                    className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                  >
                    <option value="private">Private (invited only)</option>
                    <option value="protected">Protected (workspace read)</option>
                    <option value="public">Workspace Public</option>
                  </select>
                </div>

                <div className="space-y-1.5 border-t border-cu-border pt-2.5">
                  <span className="block text-[11px] font-medium text-cu-text-secondary">Grant member access</span>
                  <div className="flex flex-wrap gap-1">
                    <select
                      aria-label="Select member"
                      disabled={!canEdit}
                      value=""
                      onChange={(e) => {
                        if (e.target.value) setGrantUser(e.target.value);
                      }}
                      className="h-7 w-full rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                    >
                      <option value="">Choose workspace member...</option>
                      {(peopleQuery.data ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.signUpFullName || p.signUpEmail}
                        </option>
                      ))}
                    </select>
                    <input
                      data-testid="docs-grant-user"
                      aria-label="Grant user"
                      value={grantUser}
                      disabled={!canEdit}
                      onChange={(event) => setGrantUser(event.target.value)}
                      placeholder="User ID"
                      className="h-7 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                    />
                    <select
                      data-testid="docs-grant-access"
                      aria-label="Grant access"
                      disabled={!canEdit}
                      value={grantAccess}
                      onChange={(event) => setGrantAccess(event.target.value as "view" | "comment" | "edit")}
                      className="h-7 rounded-md border border-cu-border bg-cu-page px-1.5 text-xs text-cu-text"
                    >
                      <option value="view">View</option>
                      <option value="comment">Comment</option>
                      <option value="edit">Edit</option>
                    </select>
                    <button
                      type="button"
                      data-testid="docs-grant-save"
                      disabled={!canEdit}
                      onClick={() =>
                        void grantDocAccess(doc.id, grantUser, grantAccess)
                          .then(() => {
                            setNotice("Permission saved");
                            return refreshPermissions();
                          })
                          .catch((caught) => setError(caught instanceof Error ? caught.message : "Could not save permission."))
                      }
                      className="h-7 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                  </div>

                  {(permissionsQuery.data ?? []).length > 0 && (
                    <div className="space-y-1 pt-1">
                      {(permissionsQuery.data ?? []).map((perm) => (
                        <div key={perm.userId} className="flex items-center justify-between rounded bg-cu-surface px-2 py-1">
                          <span className="truncate text-cu-text">
                            {profileMap.get(perm.userId) || perm.userId.slice(0, 8)} · <strong className="uppercase">{perm.access}</strong>
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void revokeDocAccess(doc.id, perm.userId).then(refreshPermissions)}
                              className="text-cu-text-muted hover:text-red-500"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-cu-border pt-2.5">
                  <span className="block text-[11px] font-medium text-cu-text-secondary">Public share link</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        void issueDocShare(doc.id).then((token) => {
                          setNotice(`/share/doc/${token}`);
                          return refreshDoc();
                        })
                      }
                      className="flex-1 rounded-md border border-cu-border bg-cu-surface px-2 py-1.5 font-medium text-cu-text hover:bg-cu-hover"
                    >
                      {shareUrl ? "Regenerate link" : "Create share link"}
                    </button>
                    {shareUrl && (
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() =>
                          void revokeDocShare(doc.id).then(() => {
                            setNotice("Share revoked");
                            return refreshDoc();
                          })
                        }
                        className="rounded-md border border-red-300 px-2 py-1.5 text-red-600 hover:bg-red-50"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                  {shareUrl && (
                    <div className="flex items-center gap-1 rounded bg-cu-surface px-2 py-1 font-mono text-[11px] text-cu-text-secondary">
                      <span className="truncate flex-1">{shareUrl}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.origin + shareUrl);
                          setNotice("Share URL copied");
                        }}
                        className="text-cu-accent-text hover:underline"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="docs-template-save"
            disabled={!canEdit}
            onClick={() =>
              void saveDocTemplate(doc, pages).then(() => {
                setNotice("Saved as template");
                return refreshDoc();
              })
            }
            className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
          >
            <Sparkles className="h-3 w-3 text-cu-accent" />
            <span className="hidden sm:inline">Save template</span>
            <span className="sr-only sm:hidden">Save template</span>
          </button>

          <button
            type="button"
            disabled={!canEdit}
            onClick={() =>
              void deleteDoc(doc.id).then(async () => {
                await refreshDoc();
                router.push(`/${workspaceId}/docs`);
              })
            }
            aria-label="Delete doc"
            title="Delete doc"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-surface text-cu-text-muted hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </WidgetHeader>

      {/* Two-Pane Body */}
      <div className="flex flex-1 min-h-0 min-w-0 md:h-[calc(100vh-84px)] md:overflow-hidden">
        {/* Left Collapsible Page Tree Sidebar */}
        {sidebarOpen && (
          <aside
            data-testid="doc-tree"
            aria-label="Doc pages"
            className="w-60 shrink-0 border-r border-cu-border bg-cu-surface flex flex-col p-3 gap-2 overflow-y-auto custom-scrollbar"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
                Pages ({pages.length})
              </span>
              <button
                type="button"
                data-testid="doc-page-add"
                disabled={!canEdit}
                onClick={() =>
                  void createDocPage(doc.id, "Nested page", selectedPage?.id ?? null, pages.length).then((created) => {
                    setPageId(created.id);
                    return refreshPages();
                  })
                }
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-cu-accent-text hover:bg-cu-accent-soft disabled:opacity-40"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>+ Add Page</span>
              </button>
            </div>

            <div className="space-y-0.5">
              {orderedTree.map(({ page, depth }) => {
                const isSelected = page.id === selectedPage?.id;
                return (
                  <div
                    key={page.id}
                    style={{ paddingLeft: `${8 + depth * 14}px` }}
                    className={`group flex items-center justify-between gap-1 rounded-md pr-1 py-1 text-xs transition-colors ${
                      isSelected
                        ? "bg-cu-accent-soft text-cu-accent-text font-medium"
                        : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                    }`}
                  >
                    {renamingPageId === page.id ? (
                      <input
                        autoFocus
                        value={renamingPageTitle}
                        onChange={(e) => setRenamingPageTitle(e.target.value)}
                        onBlur={() => {
                          const trimmed = renamingPageTitle.trim();
                          setRenamingPageId(null);
                          if (trimmed && trimmed !== page.title) {
                            void updateDocPage(page.id, { title: trimmed }).then(refreshPages);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                          if (e.key === "Escape") setRenamingPageId(null);
                        }}
                        className="min-w-0 flex-1 rounded border border-cu-accent bg-cu-page px-1.5 py-0.5 text-xs text-cu-text focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        data-testid="doc-page"
                        data-title={page.title}
                        onClick={() => {
                          setPageId(page.id);
                          setPageTitle(page.title);
                          writeBody(page.bodyText);
                        }}
                        onDoubleClick={() => {
                          if (!canEdit) return;
                          setRenamingPageId(page.id);
                          setRenamingPageTitle(page.title);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        {depth > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />}
                        <span className="truncate">{page.title}</span>
                      </button>
                    )}

                    {canEdit && (
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          title="Add subpage"
                          onClick={() =>
                            void createDocPage(doc.id, "Subpage", page.id, pages.length).then((created) => {
                              setPageId(created.id);
                              return refreshPages();
                            })
                          }
                          className="rounded p-0.5 hover:bg-cu-page"
                        >
                          +
                        </button>
                        {pages.length > 1 && (
                          <button
                            type="button"
                            title="Delete page"
                            onClick={() => void deleteDocPage(page.id).then(refreshPages)}
                            className="rounded p-0.5 hover:bg-cu-page hover:text-red-500"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Page Reorder & Reparent Controls */}
            {selectedPage && (
              <div className="mt-auto space-y-2 border-t border-cu-border pt-3 text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="doc-page-up"
                    disabled={!canEdit}
                    onClick={() => movePage(-1)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-cu-border bg-cu-page py-1 text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
                  >
                    <ArrowUp className="h-3 w-3" /> Up
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => movePage(1)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-cu-border bg-cu-page py-1 text-cu-text-secondary hover:bg-cu-hover disabled:opacity-40"
                  >
                    <ArrowDown className="h-3 w-3" /> Down
                  </button>
                </div>

                <select
                  aria-label="Reparent page"
                  disabled={!canEdit}
                  value={selectedPage.parentPageId ?? ""}
                  onChange={(event) =>
                    void updateDocPage(selectedPage.id, { parentPageId: event.target.value || null }).then(refreshPages)
                  }
                  className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                >
                  <option value="">Root level</option>
                  {pages
                    .filter((page) => page.id !== selectedPage.id)
                    .map((page) => (
                      <option key={page.id} value={page.id}>
                        Inside: {page.title}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </aside>
        )}

        {/* Right Editor Canvas */}
        <div className="flex min-w-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto custom-scrollbar">
          <div className="mx-auto w-full max-w-4xl space-y-5 p-5 sm:p-8">
            {/* Cover Banner */}
            {coverUrl ? (
              <div className="group relative overflow-hidden rounded-xl border border-cu-border">
                <img alt="" src={coverUrl} className="h-40 w-full object-cover" />
                {canEdit && (
                  <div className="absolute right-3 bottom-3 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <label className="cursor-pointer rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-white hover:bg-black">
                      Change cover
                      <input
                        data-testid="docs-cover"
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) void uploadDocCover(doc.id, file).then(refreshDoc);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void updateDoc(doc.id, { coverPath: null }).then(refreshDoc)}
                      className="rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-white hover:bg-black"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-cu-border px-2.5 py-1 text-xs text-cu-text-muted hover:border-cu-accent hover:text-cu-text">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Add cover</span>
                  <input
                    data-testid="docs-cover"
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    disabled={!canEdit}
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadDocCover(doc.id, file).then(refreshDoc);
                    }}
                  />
                </label>
                {notice && <span className="text-xs text-emerald-600">{notice}</span>}
                {error && <span className="text-xs text-red-600" role="alert">{error}</span>}
              </div>
            )}

            {/* Doc Title + Tags */}
            <div className="space-y-2.5">
              <input
                data-testid="docs-rename"
                aria-label="Doc title"
                defaultValue={doc.title}
                key={doc.id}
                disabled={!canEdit}
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next && next !== doc.title) void updateDoc(doc.id, { title: next }).then(refreshDoc);
                }}
                className="w-full bg-transparent text-2xl sm:text-3xl font-bold tracking-tight text-cu-text focus:outline-none border-b border-transparent focus:border-cu-border pb-1"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-cu-text-muted" />
                {doc.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-xs font-medium text-cu-accent-text"
                  >
                    #{t}
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Remove tag ${t}`}
                        onClick={() =>
                          void updateDoc(doc.id, { tags: doc.tags.filter((x) => x !== t) }).then(refreshDoc)
                        }
                        className="hover:text-red-500"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
                <input
                  data-testid="docs-tags"
                  aria-label="Doc tags"
                  disabled={!canEdit}
                  value={newTagDraft}
                  placeholder="Add tags (comma or Enter)..."
                  onChange={(event) => setNewTagDraft(event.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addTag(newTagDraft.replace(/,$/, ""));
                    }
                  }}
                  onBlur={(event) => {
                    const raw = event.target.value;
                    if (!raw.trim()) return;
                    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
                    if (parts.length > 0) {
                      const nextTags = Array.from(new Set([...doc.tags, ...parts]));
                      void updateDoc(doc.id, { tags: nextTags }).then(refreshDoc);
                      setNewTagDraft("");
                    }
                  }}
                  className="h-6 w-44 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Active Page Header & Save */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cu-border pt-4">
              <input
                data-testid="doc-page-title"
                aria-label="Page title"
                value={pageTitle}
                disabled={!canEdit}
                onChange={(event) => setPageTitle(event.target.value)}
                onBlur={() => saveCurrentPage()}
                className="min-w-0 flex-1 bg-transparent text-lg font-semibold text-cu-text focus:outline-none"
              />
              <button
                type="button"
                data-testid="doc-page-save"
                disabled={!canEdit}
                onClick={() => saveCurrentPage()}
                className="h-8 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-40"
              >
                Save page
              </button>
            </div>

            {/* Collaborative Yjs Layer + Presence + Version History + Meeting Template */}
            {selectedPage && (
              <>
                <DocCollab
                  key={`collab-${selectedPage.id}`}
                  pageId={selectedPage.id}
                  workspaceId={workspaceId}
                  canEdit={canEdit}
                  docKind={doc.kind}
                />

                <SyncedBlocks
                  key={`synced-${selectedPage.id}`}
                  pageId={selectedPage.id}
                  workspaceId={workspaceId}
                  canEdit={canEdit}
                />

                <DocBlockEditor
                  body={body}
                  canEdit={canEdit}
                  canComment={canComment}
                  workspaceId={workspaceId}
                  docId={doc.id}
                  pageId={selectedPage.id}
                  docs={docsQuery.data ?? [doc]}
                  onBody={writeBody}
                  onSave={saveCurrentPage}
                  commentsAside
                />
              </>
            )}
          </div>
        </div>
        <DocCommentsAside pageId={selectedPage?.id ?? ""} canComment={canComment} />
        </div>
      </div>
    </div>
  );
}
