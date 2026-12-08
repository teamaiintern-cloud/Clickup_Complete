import { dateFromDayKey, shiftDayKey } from "./viewState";

export type GanttDependencyType = "FS" | "SS" | "FF" | "SF";

export interface GanttTaskSpan {
  id: string;
  startDay: string;
  dueDay: string;
}

export interface GanttDependencyEdge {
  id?: string;
  sourceId: string;
  targetId: string;
  dependencyType: GanttDependencyType;
  lagDays?: number;
}

export interface GanttShiftResult {
  id: string;
  startDay: string;
  dueDay: string;
}

export interface CriticalPathAnalysis {
  criticalIds: Set<string>;
  slackByTaskId: Record<string, number>;
  earliestStart: Record<string, number>;
  earliestFinish: Record<string, number>;
  latestStart: Record<string, number>;
  latestFinish: Record<string, number>;
  projectDurationDays: number;
}

const MS_PER_DAY = 86_400_000;

/** Signed integer difference in days: endDay - startDay. */
export function diffDayKeys(startDay: string, endDay: string): number {
  const a = dateFromDayKey(startDay).getTime();
  const b = dateFromDayKey(endDay).getTime();
  return Math.round((b - a) / MS_PER_DAY);
}

/** Inclusive duration in days (minimum 1 day). */
export function spanDurationDays(startDay: string, dueDay: string): number {
  return Math.max(1, diffDayKeys(startDay, dueDay) + 1);
}

/**
 * Clean-room recursive dependency date-shift solver supporting FS, SS, FF, SF + lagDays.
 * Preserves each downstream task's duration and guarantees termination even if cycles exist.
 */
export function cascadeDependencyShifts(
  tasks: GanttTaskSpan[],
  edges: GanttDependencyEdge[],
  movedTaskId: string,
  newStartDay: string,
  newDueDay: string
): GanttShiftResult[] {
  const spans = new Map<string, { startDay: string; dueDay: string; duration: number }>();
  for (const t of tasks) {
    const startDay = t.startDay <= t.dueDay ? t.startDay : t.dueDay;
    const dueDay = t.dueDay >= startDay ? t.dueDay : startDay;
    spans.set(t.id, {
      startDay,
      dueDay,
      duration: spanDurationDays(startDay, dueDay),
    });
  }

  const normalizedStart = newStartDay <= newDueDay ? newStartDay : newDueDay;
  const normalizedDue = newDueDay >= normalizedStart ? newDueDay : normalizedStart;
  spans.set(movedTaskId, {
    startDay: normalizedStart,
    dueDay: normalizedDue,
    duration: spanDurationDays(normalizedStart, normalizedDue),
  });

  const outgoing = new Map<string, GanttDependencyEdge[]>();
  for (const edge of edges) {
    if (!edge.sourceId || !edge.targetId || edge.sourceId === edge.targetId) continue;
    const list = outgoing.get(edge.sourceId) ?? [];
    list.push(edge);
    outgoing.set(edge.sourceId, list);
  }

  const changed = new Map<string, GanttShiftResult>();
  const queue: string[] = [movedTaskId];
  const visitCounts = new Map<string, number>();
  const maxVisitsPerNode = Math.max(2, tasks.length + 1);

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const pred = spans.get(currentId);
    if (!pred) continue;

    const nextEdges = outgoing.get(currentId) ?? [];
    for (const edge of nextEdges) {
      if (edge.targetId === movedTaskId) continue;
      const succ = spans.get(edge.targetId);
      if (!succ) continue;
      const lag = Number.isFinite(edge.lagDays) ? Math.trunc(edge.lagDays as number) : 0;
      const type: GanttDependencyType = edge.dependencyType || "FS";

      let requiredStart = succ.startDay;
      if (type === "FS") {
        // Successor starts after predecessor finishes (+1 day + lag)
        requiredStart = shiftDayKey(pred.dueDay, 1 + lag);
      } else if (type === "SS") {
        // Successor starts on or after predecessor start + lag
        requiredStart = shiftDayKey(pred.startDay, lag);
      } else if (type === "FF") {
        // Successor finishes on or after predecessor finish + lag -> derive start from duration
        const requiredDue = shiftDayKey(pred.dueDay, lag);
        requiredStart = shiftDayKey(requiredDue, -(succ.duration - 1));
      } else if (type === "SF") {
        // Successor finishes on or after predecessor start + lag -> derive start from duration
        const requiredDue = shiftDayKey(pred.startDay, lag);
        requiredStart = shiftDayKey(requiredDue, -(succ.duration - 1));
      }

      if (diffDayKeys(succ.startDay, requiredStart) > 0) {
        const visits = visitCounts.get(edge.targetId) ?? 0;
        if (visits >= maxVisitsPerNode) continue;
        visitCounts.set(edge.targetId, visits + 1);

        const nextStart = requiredStart;
        const nextDue = shiftDayKey(nextStart, succ.duration - 1);
        spans.set(edge.targetId, {
          startDay: nextStart,
          dueDay: nextDue,
          duration: succ.duration,
        });
        changed.set(edge.targetId, {
          id: edge.targetId,
          startDay: nextStart,
          dueDay: nextDue,
        });
        queue.push(edge.targetId);
      }
    }
  }

  return Array.from(changed.values());
}

/**
 * Computes real duration-based Critical Path and Slack Time (ES, EF, LS, LF, Total Float)
 * over FS, SS, FF, SF dependencies with lagDays.
 */
export function computeCriticalPathAndSlack(
  tasks: GanttTaskSpan[],
  edges: GanttDependencyEdge[]
): CriticalPathAnalysis {
  const duration: Record<string, number> = {};
  const taskIds: string[] = [];
  for (const t of tasks) {
    taskIds.push(t.id);
    duration[t.id] = spanDurationDays(t.startDay, t.dueDay);
  }

  const validEdges = edges.filter(
    (e) =>
      e.sourceId !== e.targetId &&
      duration[e.sourceId] !== undefined &&
      duration[e.targetId] !== undefined
  );

  const es: Record<string, number> = {};
  const ef: Record<string, number> = {};
  for (const id of taskIds) {
    es[id] = 0;
    ef[id] = duration[id];
  }

  // Forward pass (Bellman-Ford relaxation handles arbitrary DAG ordering & stops on cycles)
  for (let pass = 0; pass < taskIds.length; pass += 1) {
    let updated = false;
    for (const edge of validEdges) {
      const lag = Number.isFinite(edge.lagDays) ? Math.trunc(edge.lagDays as number) : 0;
      const type = edge.dependencyType || "FS";
      let candidateEs = es[edge.targetId];
      if (type === "FS") {
        candidateEs = ef[edge.sourceId] + lag;
      } else if (type === "SS") {
        candidateEs = es[edge.sourceId] + lag;
      } else if (type === "FF") {
        candidateEs = ef[edge.sourceId] + lag - duration[edge.targetId];
      } else if (type === "SF") {
        candidateEs = es[edge.sourceId] + lag - duration[edge.targetId];
      }
      if (candidateEs > es[edge.targetId]) {
        es[edge.targetId] = candidateEs;
        ef[edge.targetId] = candidateEs + duration[edge.targetId];
        updated = true;
      }
    }
    if (!updated) break;
  }

  const projectDurationDays = taskIds.reduce((max, id) => Math.max(max, ef[id] ?? 0), 0);

  const ls: Record<string, number> = {};
  const lf: Record<string, number> = {};
  for (const id of taskIds) {
    lf[id] = projectDurationDays;
    ls[id] = projectDurationDays - duration[id];
  }

  // Backward pass
  for (let pass = 0; pass < taskIds.length; pass += 1) {
    let updated = false;
    for (const edge of validEdges) {
      const lag = Number.isFinite(edge.lagDays) ? Math.trunc(edge.lagDays as number) : 0;
      const type = edge.dependencyType || "FS";
      let candidateLf = lf[edge.sourceId];
      if (type === "FS") {
        candidateLf = ls[edge.targetId] - lag;
      } else if (type === "SS") {
        candidateLf = ls[edge.targetId] - lag + duration[edge.sourceId];
      } else if (type === "FF") {
        candidateLf = lf[edge.targetId] - lag;
      } else if (type === "SF") {
        candidateLf = lf[edge.targetId] - lag + duration[edge.sourceId];
      }
      if (candidateLf < lf[edge.sourceId]) {
        lf[edge.sourceId] = candidateLf;
        ls[edge.sourceId] = candidateLf - duration[edge.sourceId];
        updated = true;
      }
    }
    if (!updated) break;
  }

  const slackByTaskId: Record<string, number> = {};
  const criticalIds = new Set<string>();
  for (const id of taskIds) {
    const slack = Math.max(0, Math.round(ls[id] - es[id]));
    slackByTaskId[id] = slack;
    if (slack === 0 && projectDurationDays > 0) {
      criticalIds.add(id);
    }
  }

  return {
    criticalIds,
    slackByTaskId,
    earliestStart: es,
    earliestFinish: ef,
    latestStart: ls,
    latestFinish: lf,
    projectDurationDays,
  };
}
