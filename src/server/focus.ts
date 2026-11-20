import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import type { Database } from "./db";
import { focusSegments, studySessions, tasks, type FocusSource } from "./db/schema";
import {
  isFocusing,
  MAX_STOPWATCH_MS,
  phaseEndsAt,
  type PhaseCompletedEvent,
  type TimerConfig,
  type TimerState,
} from "@/lib/timer/engine";
import { dailyTotals, startOfDay, toIntervals, totalMs, totalWithin } from "@/lib/stats/intervals";

type SegmentKey = { userId: string; source: FocusSource; roomId: string | null };

const keyWhere = (k: SegmentKey) =>
  and(
    eq(focusSegments.userId, k.userId),
    eq(focusSegments.source, k.source),
    k.roomId === null ? isNull(focusSegments.roomId) : eq(focusSegments.roomId, k.roomId),
    isNull(focusSegments.endedAt),
  );

/** Closes any open segment for the key at `at`, never past its planned end. */
export async function closeSegment(db: Database, k: SegmentKey, at: number) {
  await db
    .update(focusSegments)
    .set({
      endedAt: sql`greatest(${focusSegments.startedAt}, least(${new Date(at)}::timestamptz, coalesce(${focusSegments.plannedEndAt}, ${new Date(at)}::timestamptz)))`,
    })
    .where(keyWhere(k));
}

/**
 * Brings the stored focus segment for `k` in line with a timer state: closes the open one
 * and, if the timer is in a running focus phase, opens a new segment for that phase.
 */
export async function syncSegment(
  db: Database,
  k: SegmentKey,
  state: TimerState,
  config: TimerConfig,
  now: number,
  opts: { active: boolean } = { active: true },
) {
  await closeSegment(db, k, now);
  if (!opts.active || !isFocusing(state) || state.phaseStartedAt === null) return;
  const end = phaseEndsAt(state, config) ?? state.phaseStartedAt + (MAX_STOPWATCH_MS - state.elapsedMs);
  // A segment only covers the part of the phase from now on if the user joined mid-phase.
  const start = Math.max(state.phaseStartedAt, k.source === "group" ? now : state.phaseStartedAt);
  if (end <= start) return;
  await db.insert(focusSegments).values({
    userId: k.userId,
    source: k.source,
    roomId: k.roomId,
    runId: state.runId,
    startedAt: new Date(start),
    plannedEndAt: new Date(end),
    heartbeatAt: k.source === "group" ? new Date(now) : null,
  });
}

export async function recordCompletedSessions(
  db: Database,
  userIds: string[],
  source: FocusSource,
  roomId: string | null,
  events: PhaseCompletedEvent[],
) {
  const rows = events
    .filter((e) => e.phase === "focus")
    .flatMap((e) =>
      userIds.map((userId) => ({
        userId,
        source,
        roomId,
        runId: e.runId,
        phaseIndex: e.phaseIndex,
        durationMs: e.durationMs,
        endedAt: new Date(e.endedAt),
      })),
    );
  if (rows.length === 0) return;
  await db.insert(studySessions).values(rows).onConflictDoNothing();
}

/** Keeps open group segments alive for users who are still present. */
export async function heartbeatGroupSegments(db: Database, pairs: { userId: string; roomId: string }[], now: number) {
  for (const p of pairs) {
    await db
      .update(focusSegments)
      .set({ heartbeatAt: new Date(now) })
      .where(keyWhere({ userId: p.userId, source: "group", roomId: p.roomId }));
  }
}

/** On boot, nobody is present yet: close every open group segment at its last heartbeat. */
export async function closeStaleGroupSegments(db: Database) {
  await db
    .update(focusSegments)
    .set({
      endedAt: sql`greatest(${focusSegments.startedAt}, least(coalesce(${focusSegments.heartbeatAt}, ${focusSegments.startedAt}), coalesce(${focusSegments.plannedEndAt}, now())))`,
    })
    .where(and(eq(focusSegments.source, "group"), isNull(focusSegments.endedAt)));
}

/* ─────────────── Statistics (always derived from stored events) ─────────────── */

export async function getStudyStats(db: Database, userId: string, timeZone: string, now = Date.now()) {
  const segments = await db
    .select({
      startedAt: focusSegments.startedAt,
      endedAt: focusSegments.endedAt,
      plannedEndAt: focusSegments.plannedEndAt,
      heartbeatAt: focusSegments.heartbeatAt,
    })
    .from(focusSegments)
    .where(eq(focusSegments.userId, userId));
  const intervals = toIntervals(segments, now);
  const todayStart = startOfDay(now, timeZone);
  const week = dailyTotals(intervals, now, timeZone, 7);

  const [sessionsRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(studySessions)
    .where(eq(studySessions.userId, userId));
  const [todaySessions] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(studySessions)
    .where(and(eq(studySessions.userId, userId), gte(studySessions.endedAt, new Date(todayStart))));
  const [tasksRow] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), isNotNull(tasks.completedAt)));

  // Streak: consecutive local days (ending today or yesterday) with at least 10 focused minutes.
  const days = dailyTotals(intervals, now, timeZone, 120);
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].ms >= 10 * 60_000) streak++;
    else if (i === days.length - 1) continue; // today may not have started yet
    else break;
  }

  return {
    totalMs: totalMs(intervals),
    todayMs: totalWithin(intervals, todayStart, now),
    weekMs: week.reduce((s, d) => s + d.ms, 0),
    week,
    completedSessions: sessionsRow?.n ?? 0,
    todaySessions: todaySessions?.n ?? 0,
    tasksCompleted: tasksRow?.n ?? 0,
    streakDays: streak,
  };
}

export async function getRecentActivity(db: Database, userId: string, limit = 8) {
  const sessions = await db
    .select({ id: studySessions.id, endedAt: studySessions.endedAt, durationMs: studySessions.durationMs, source: studySessions.source, roomId: studySessions.roomId })
    .from(studySessions)
    .where(eq(studySessions.userId, userId))
    .orderBy(desc(studySessions.endedAt))
    .limit(limit);
  const done = await db
    .select({ id: tasks.id, title: tasks.title, completedAt: tasks.completedAt })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), isNotNull(tasks.completedAt)))
    .orderBy(desc(tasks.completedAt))
    .limit(limit);
  type Item =
    | { kind: "session"; id: string; at: number; durationMs: number; source: FocusSource }
    | { kind: "task"; id: string; at: number; title: string };
  const items: Item[] = [
    ...sessions.map((s) => ({ kind: "session" as const, id: s.id, at: s.endedAt.getTime(), durationMs: s.durationMs, source: s.source })),
    ...done.map((t) => ({ kind: "task" as const, id: t.id, at: t.completedAt!.getTime(), title: t.title })),
  ];
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}
