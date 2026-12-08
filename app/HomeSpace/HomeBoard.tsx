"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { getFavorites } from "@/lib/supabase/hierarchy";
import { listMyWork } from "@/lib/supabase/homeCards";
import { listInbox } from "@/lib/supabase/inbox";
import {
  HOME_CARDS,
  HomeCardKey,
  deleteReminder,
  downloadReminderAttachment,
  ensurePersonalList,
  listHomeCardOrder,
  listPersonalPriorities,
  listReminders,
  removePersonalPriority,
  saveHomeCardOrder,
  savePersonalPriorityOrder,
  updateReminder,
} from "@/lib/supabase/productivity";
import { GripVertical, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { favoriteHref, reminderIsHidden } from "@/lib/views/viewState";
import RecentsCard from "./RecentsCard";
import MyWorkContent from "./MyWorkContent";
import AssignedContent from "./AssignedContent";
import CardContainer from "./Components/CardContainer";

function Lines({ items }: { items: { id: string; label: string; href: string }[] }) {
  if (items.length === 0) return <p className="px-4 py-3 text-sm text-cu-text-muted">Nothing here yet.</p>;
  return (
    <div className="h-[220px] overflow-y-auto">
      {items.slice(0, 8).map((item) => (
        <Link key={item.id} href={item.href} className="block truncate px-4 py-1.5 text-sm text-cu-text hover:bg-cu-hover">
          {item.label}
        </Link>
      ))}
    </div>
  );
}

export default function HomeBoard() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const order = useQuery({
    queryKey: ["homeOrder", workspaceId],
    queryFn: () => listHomeCardOrder(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const [keys, setKeys] = useState<HomeCardKey[]>([...HOME_CARDS]);
  const [draggingCard, setDraggingCard] = useState<HomeCardKey | null>(null);
  useEffect(() => {
    if (order.data) setKeys(order.data);
  }, [order.data]);

  const favorites = useQuery({
    queryKey: ["homeFavorites", workspaceId],
    queryFn: () => getFavorites(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const work = useQuery({
    queryKey: ["myWork", workspaceId],
    queryFn: () => listMyWork(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const { userId } = useCurrentAuthUser();
  const priorities = useQuery({
    queryKey: ["personalPriorities", workspaceId],
    queryFn: () => listPersonalPriorities(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const readableTasks = useQuery({
    queryKey: ["readableTasks", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, lists!tasks_list_id_fkey!inner(spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(30);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId),
  });
  const personalList = useQuery({
    queryKey: ["personalList", workspaceId],
    queryFn: () => ensurePersonalList(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const personalTasks = useQuery({
    queryKey: ["personalListTasks", personalList.data],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase.from("tasks").select("id, task_name").eq("list_id", personalList.data).is("deleted_at", null);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(personalList.data),
  });
  const assignedComments = useQuery({
    queryKey: ["assignedComments", workspaceId, userId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase.from("comments").select("id, body_text, task_id").eq("workspace_id", workspaceId).eq("assignee_id", userId).is("deleted_at", null).limit(12);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId && userId),
  });
  const reminders = useQuery({
    queryKey: ["reminders", workspaceId],
    queryFn: () => listReminders(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const comments = useQuery({
    queryKey: ["inbox", workspaceId],
    queryFn: () => listInbox(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const move = async (key: HomeCardKey, direction: -1 | 1) => {
    const index = keys.indexOf(key);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= keys.length) return;
    const copy = [...keys];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    setKeys(copy);
    await saveHomeCardOrder(workspaceId, copy);
    await queryClient.invalidateQueries({ queryKey: ["homeOrder", workspaceId] });
  };

  const card = (key: HomeCardKey) => {
    if (key === "recents") return <RecentsCard />;
    if (key === "my-work") return <MyWorkContent />;
    if (key === "assigned") return <AssignedContent />;
    if (key === "favorites") {
      return (
        <CardContainer title="Favorites" NumberIcons={3} height="280px">
          <Lines items={(favorites.data ?? []).map((item) => ({ id: item.id, label: item.label || item.entityType, href: favoriteHref(workspaceId, item.entityType, item.entityId) }))} />
        </CardContainer>
      );
    }
    if (key === "priorities") {
      const existingIds = new Set((priorities.data ?? []).map((row) => row.taskId));
      const availableTasks = (readableTasks.data ?? []).filter(
        (task) => !existingIds.has(String(task.id))
      );
      return (
        <CardContainer title="Personal Priorities" NumberIcons={3} height="280px">
          <div className="h-[220px] overflow-y-auto">
            <form
              className="flex gap-1 px-4 py-1"
              onSubmit={(event) => {
                event.preventDefault();
                const selected = new FormData(event.currentTarget).get("task");
                if (!selected) return;
                const ids = Array.from(
                  new Set([...(priorities.data ?? []).map((row) => row.taskId), String(selected)])
                );
                void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                  queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                );
              }}
            >
              <select
                name="task"
                data-testid="priority-task"
                aria-label="Task for priorities"
                className="h-7 min-w-0 flex-1 rounded border border-cu-border bg-cu-surface px-1.5 text-xs text-cu-text"
              >
                {availableTasks.length === 0 ? (
                  <option value="">All tasks added</option>
                ) : (
                  availableTasks.map((task) => (
                    <option key={String(task.id)} value={String(task.id)}>
                      {String(task.task_name)}
                    </option>
                  ))
                )}
              </select>
              <button
                type="submit"
                data-testid="priority-add"
                disabled={availableTasks.length === 0}
                className="rounded border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover disabled:opacity-50"
              >
                Add
              </button>
            </form>
            {(priorities.data ?? []).map((item, index) => (
              <div
                key={item.taskId}
                draggable
                onDragStart={(event) => {
                  event.stopPropagation();
                  event.dataTransfer.setData("text/priority-index", String(index));
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const raw = event.dataTransfer.getData("text/priority-index");
                  if (!raw) return;
                  const from = Number(raw);
                  const ids = (priorities.data ?? []).map((row) => row.taskId);
                  const [moved] = ids.splice(from, 1);
                  ids.splice(index, 0, moved);
                  void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                    queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                  );
                }}
                className="flex items-center justify-between gap-2 px-4 py-1 text-sm hover:bg-cu-hover/60"
              >
                <Link href={`/t/${item.taskId}`} className="truncate text-cu-text hover:text-cu-accent-text">
                  {item.taskName}
                </Link>
                <button
                  type="button"
                  aria-label={`Remove ${item.taskName}`}
                  onClick={() =>
                    void removePersonalPriority(workspaceId, item.taskId).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                    )
                  }
                  className="shrink-0 rounded p-0.5 text-cu-text-muted hover:bg-cu-surface hover:text-red-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </CardContainer>
      );
    }
    if (key === "personal-list") {
      return (
        <CardContainer title="Personal List" NumberIcons={3} height="280px">
          <Lines items={(personalTasks.data ?? []).map((task) => ({ id: String(task.id), label: String(task.task_name), href: `/t/${task.id}` }))} />
        </CardContainer>
      );
    }
    if (key === "assigned-comments") {
      return (
        <CardContainer title="Assigned Comments" NumberIcons={3} height="280px">
          <Lines items={(assignedComments.data ?? []).map((row) => ({ id: String(row.id), label: String(row.body_text), href: `/t/${row.task_id}#comment-${row.id}` }))} />
        </CardContainer>
      );
    }
    if (key === "agenda") {
      return (
        <CardContainer title="Agenda" NumberIcons={3} height="280px">
          <div className="h-[220px] overflow-y-auto text-sm">
            <p className="px-4 pt-2 text-xs font-semibold text-cu-text-secondary">Today</p>
            {(work.data?.today ?? []).map((task) => <Link key={task.id} href={`/t/${task.id}`} className="block px-4 py-1">{task.taskName} · {task.dueDate ? task.dueDate.slice(0, 10) : "No due date"}</Link>)}
            <p className="px-4 pt-2 text-xs font-semibold text-cu-text-secondary">Upcoming</p>
            {(work.data?.upcoming ?? []).map((task) => <Link key={task.id} href={`/t/${task.id}`} className="block px-4 py-1">{task.taskName} · {task.dueDate ? task.dueDate.slice(0, 10) : "No due date"}</Link>)}
          </div>
        </CardContainer>
      );
    }
    return (
      <CardContainer title="Reminders" NumberIcons={3} height="280px">
        <div data-testid="reminders-card" className="h-[220px] overflow-y-auto">
          {(reminders.data ?? []).length === 0 ? (
            <p className="px-4 py-3 text-sm text-cu-text-muted">No reminders.</p>
          ) : (
            reminders.data?.filter((item) => !reminderIsHidden(item.snoozedUntil, new Date().toISOString())).map((item) => (
              <div key={item.id} data-testid="reminder-item" className="px-4 py-1.5 text-sm text-cu-text">
                <p>{item.completedAt ? "Done · " : ""}{item.title}</p>
                <p className="text-[11px] text-cu-text-muted">{item.remindAt ? item.remindAt.slice(0, 16).replace("T", " ") : ""}</p>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {item.taskId ? <Link data-testid="reminder-link" href={item.commentId ? `/t/${item.taskId}#comment-${item.commentId}` : `/t/${item.taskId}`} className="text-cu-accent-text hover:underline">{item.commentId ? "Linked comment" : "Linked task"}</Link> : null}
                  {item.attachmentPath ? <button type="button" data-testid="reminder-attachment" className="text-cu-accent-text hover:underline" onClick={() => void downloadReminderAttachment(item)}>{item.attachmentName}</button> : null}
                </div>
                <div className="flex flex-wrap gap-1 text-[11px]">
                  <button type="button" data-testid="reminder-complete" onClick={() => void updateReminder(item.id, { completedAt: new Date().toISOString() }).then(() => queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }))}>Complete</button>
                  <button type="button" onClick={() => void updateReminder(item.id, { snoozedUntil: new Date(Date.now() + 86400000).toISOString() }).then(() => queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }))}>Snooze</button>
                  <button type="button" onClick={() => void updateReminder(item.id, { remindAt: new Date(Date.now() + 2 * 86400000).toISOString() }).then(() => queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }))}>Reschedule</button>
                  <button type="button" onClick={() => void deleteReminder(item.id, item.attachmentPath).then(() => queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }))}>Delete</button>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContainer>
    );
  };

  const dropCard = async (targetKey: HomeCardKey) => {
    if (!draggingCard || draggingCard === targetKey) {
      setDraggingCard(null);
      return;
    }
    const fromIdx = keys.indexOf(draggingCard);
    const toIdx = keys.indexOf(targetKey);
    setDraggingCard(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...keys];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setKeys(copy);
    await saveHomeCardOrder(workspaceId, copy);
    await queryClient.invalidateQueries({ queryKey: ["homeOrder", workspaceId] });
  };

  return (
    <div className="mt-4 mb-4 grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
      {keys.map((key) => (
        <div
          key={key}
          draggable
          onDragStart={() => setDraggingCard(key)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void dropCard(key);
          }}
          className={`group/homecard relative min-w-0 transition-opacity ${
            draggingCard === key ? "opacity-60" : ""
          }`}
        >
          <div className="absolute right-3 top-2.5 z-10 flex items-center gap-1 opacity-0 group-hover/homecard:opacity-100 focus-within:opacity-100 transition-opacity">
            <span
              title="Drag card to reorder"
              className="inline-flex h-5 w-5 cursor-grab items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-muted"
            >
              <GripVertical className="h-3 w-3" />
            </span>
            <button
              type="button"
              className="rounded border border-cu-border bg-cu-surface px-1.5 py-0.5 text-[10px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              onClick={() => void move(key, -1)}
              aria-label={`Move ${key} up`}
            >
              Up
            </button>
            <button
              type="button"
              className="rounded border border-cu-border bg-cu-surface px-1.5 py-0.5 text-[10px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              onClick={() => void move(key, 1)}
              aria-label={`Move ${key} down`}
            >
              Down
            </button>
          </div>
          {card(key)}
        </div>
      ))}
    </div>
  );
}
