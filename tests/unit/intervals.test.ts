import { describe, expect, it } from "vitest";
import { dailyTotals, effectiveEnd, HEARTBEAT_GRACE_MS, mergeIntervals, startOfDay, toIntervals, totalMs } from "@/lib/stats/intervals";

const MIN = 60_000;

describe("focus accounting", () => {
  it("never double counts overlapping personal and group focus", () => {
    // Group timer 0–50 min, personal timer 10–35 min running at the same time.
    const total = totalMs([
      { start: 0, end: 50 * MIN },
      { start: 10 * MIN, end: 35 * MIN },
    ]);
    expect(total).toBe(50 * MIN);
  });

  it("adds disjoint intervals", () => {
    expect(totalMs([{ start: 0, end: 10 * MIN }, { start: 20 * MIN, end: 25 * MIN }])).toBe(15 * MIN);
  });

  it("merges touching and nested intervals", () => {
    expect(mergeIntervals([{ start: 5, end: 10 }, { start: 0, end: 5 }, { start: 2, end: 3 }])).toEqual([{ start: 0, end: 10 }]);
  });

  it("caps open segments at their planned end", () => {
    const seg = { startedAt: 0, endedAt: null, plannedEndAt: 25 * MIN, heartbeatAt: null };
    expect(effectiveEnd(seg, 10 * MIN)).toBe(10 * MIN);
    expect(effectiveEnd(seg, 99 * MIN)).toBe(25 * MIN);
  });

  it("stops counting an abandoned group segment at its last heartbeat", () => {
    const seg = { startedAt: 0, endedAt: null, plannedEndAt: 50 * MIN, heartbeatAt: 5 * MIN };
    expect(effectiveEnd(seg, 5 * MIN + HEARTBEAT_GRACE_MS + 1)).toBe(5 * MIN);
  });

  it("drops empty or negative segments", () => {
    expect(toIntervals([{ startedAt: 10, endedAt: 10, plannedEndAt: null, heartbeatAt: null }], 100)).toHaveLength(0);
  });

  it("splits time across local days", () => {
    const tz = "Europe/Istanbul"; // UTC+3
    const now = Date.UTC(2026, 10, 20, 9, 0); // 12:00 local
    const midnight = startOfDay(now, tz);
    expect(new Date(midnight).toISOString()).toBe("2026-11-19T21:00:00.000Z");
    const days = dailyTotals([{ start: midnight - 30 * MIN, end: midnight + 45 * MIN }], now, tz, 2);
    expect(days).toEqual([
      { day: "2026-11-19", ms: 30 * MIN },
      { day: "2026-11-20", ms: 45 * MIN },
    ]);
  });
});
