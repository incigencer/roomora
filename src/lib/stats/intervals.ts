/**
 * Focus-time accounting.
 *
 * A user's focus time is the *union* of every interval in which they were focusing —
 * from their personal timer, or from being present in a room while its group timer
 * was in a focus phase. Overlapping intervals (e.g. personal and group timers running
 * at once, or two tabs) are merged, so time is never double counted.
 */

export interface Interval {
  start: number;
  end: number;
}

export interface SegmentLike {
  startedAt: Date | number;
  endedAt: Date | number | null;
  plannedEndAt: Date | number | null;
  heartbeatAt: Date | number | null;
}

/** An open segment whose heartbeat is older than this is considered abandoned. */
export const HEARTBEAT_GRACE_MS = 2 * 60_000;

const ms = (d: Date | number | null): number | null => (d === null ? null : typeof d === "number" ? d : d.getTime());

/** Resolves the effective end of a (possibly still open) focus segment. */
export function effectiveEnd(seg: SegmentLike, now: number): number {
  const ended = ms(seg.endedAt);
  if (ended !== null) return ended;
  const planned = ms(seg.plannedEndAt);
  const heartbeat = ms(seg.heartbeatAt);
  let end = now;
  if (planned !== null) end = Math.min(end, planned);
  if (heartbeat !== null && now - heartbeat > HEARTBEAT_GRACE_MS) end = Math.min(end, heartbeat);
  return Math.max(ms(seg.startedAt)!, end);
}

export function toIntervals(segments: SegmentLike[], now: number): Interval[] {
  return segments
    .map((s) => ({ start: ms(s.startedAt)!, end: effectiveEnd(s, now) }))
    .filter((i) => i.end > i.start);
}

export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const cur of sorted) {
    const last = out[out.length - 1];
    if (last && cur.start <= last.end) last.end = Math.max(last.end, cur.end);
    else out.push({ ...cur });
  }
  return out;
}

export function totalMs(intervals: Interval[]): number {
  return mergeIntervals(intervals).reduce((sum, i) => sum + (i.end - i.start), 0);
}

/** Total ms of merged intervals that fall inside [from, to). */
export function totalWithin(intervals: Interval[], from: number, to: number): number {
  return mergeIntervals(intervals).reduce((sum, i) => {
    const s = Math.max(i.start, from);
    const e = Math.min(i.end, to);
    return e > s ? sum + (e - s) : sum;
  }, 0);
}

/** Returns YYYY-MM-DD for `t` in the given IANA time zone. */
export function dayKey(t: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Start (epoch ms) of the local day containing `t` in `timeZone`. */
export function startOfDay(t: number, timeZone: string): number {
  const key = dayKey(t, timeZone);
  // Walk back from t in 15-minute steps to find the first instant with the same day key.
  // Robust across DST changes and arbitrary offsets without a tz database dependency.
  let lo = t - 26 * 3600_000;
  let hi = t;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(mid, timeZone) === key) hi = mid;
    else lo = mid;
  }
  return Math.floor(hi / 1000) * 1000;
}

/** Splits merged focus time into per-local-day totals for the last `days` days (oldest first). */
export function dailyTotals(intervals: Interval[], now: number, timeZone: string, days: number) {
  const result: { day: string; ms: number }[] = [];
  let end = now;
  let dayStart = startOfDay(now, timeZone);
  const merged = mergeIntervals(intervals);
  for (let i = 0; i < days; i++) {
    result.unshift({ day: dayKey(dayStart, timeZone), ms: totalWithin(merged, dayStart, end) });
    end = dayStart;
    dayStart = startOfDay(dayStart - 1, timeZone);
  }
  return result;
}

export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
