import { describe, expect, it } from "vitest";
import {
  advance,
  applyCommand,
  elapsedMs,
  initialState,
  phaseEndsAt,
  remainingMs,
  sanitizeConfig,
  TIMER_PRESETS,
  type TimerConfig,
} from "@/lib/timer/engine";

const MIN = 60_000;
const pomodoro: TimerConfig = { ...TIMER_PRESETS.classic.config, autoStartBreaks: true, autoStartFocus: true };
const t0 = 1_700_000_000_000;

describe("timer engine", () => {
  it("derives remaining time from timestamps, identically for any observer", () => {
    const { state } = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0);
    // Two clients reading at the same instant always agree, no matter when they joined.
    expect(remainingMs(state, pomodoro, t0 + 12 * MIN)).toBe(13 * MIN);
    expect(remainingMs(state, pomodoro, t0 + 12 * MIN)).toBe(remainingMs({ ...state }, pomodoro, t0 + 12 * MIN));
    expect(phaseEndsAt(state, pomodoro)).toBe(t0 + 25 * MIN);
  });

  it("pause freezes and resume continues without drift", () => {
    let s = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    s = applyCommand(s, pomodoro, { type: "pause" }, t0 + 10 * MIN).state;
    expect(s.status).toBe("paused");
    expect(remainingMs(s, pomodoro, t0 + 60 * MIN)).toBe(15 * MIN);
    s = applyCommand(s, pomodoro, { type: "resume" }, t0 + 60 * MIN).state;
    expect(remainingMs(s, pomodoro, t0 + 65 * MIN)).toBe(10 * MIN);
    expect(phaseEndsAt(s, pomodoro)).toBe(t0 + 75 * MIN);
  });

  it("is idempotent for repeated commands (simultaneous requests)", () => {
    const s1 = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    const s2 = applyCommand(s1, pomodoro, { type: "start" }, t0 + 1000).state;
    expect(s2).toEqual(s1);
    const p1 = applyCommand(s1, pomodoro, { type: "pause" }, t0 + 5000).state;
    const p2 = applyCommand(p1, pomodoro, { type: "pause" }, t0 + 9000).state;
    expect(p2).toEqual(p1);
  });

  it("advances through phase boundaries at their exact times", () => {
    const s = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    // 25 focus + 5 break + 3 minutes into the second focus
    const { state, events } = advance(s, pomodoro, t0 + 33 * MIN);
    expect(events.map((e) => [e.phase, e.endedAt])).toEqual([
      ["focus", t0 + 25 * MIN],
      ["short_break", t0 + 30 * MIN],
    ]);
    expect(state.phase).toBe("focus");
    expect(state.completedFocus).toBe(1);
    expect(elapsedMs(state, t0 + 33 * MIN)).toBe(3 * MIN);
  });

  it("produces the same result whether advanced once or many times", () => {
    const s = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    const once = advance(s, pomodoro, t0 + 200 * MIN);
    let stepped = s;
    const events = [];
    for (let t = t0; t <= t0 + 200 * MIN; t += 7 * 1000) {
      const r = advance(stepped, pomodoro, t);
      stepped = r.state;
      events.push(...r.events);
    }
    expect(stepped.phase).toBe(once.state.phase);
    expect(stepped.phaseStartedAt).toBe(once.state.phaseStartedAt);
    expect(events.map((e) => e.phaseIndex)).toEqual(once.events.map((e) => e.phaseIndex));
  });

  it("inserts a long break after the configured number of cycles", () => {
    const s = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    // 4 × (25 + 5) minus the last short break → after the 4th focus comes a long break
    const { state } = advance(s, pomodoro, t0 + (4 * 25 + 3 * 5) * MIN + 1);
    expect(state.phase).toBe("long_break");
  });

  it("waits for the user when auto-start is off", () => {
    const cfg = { ...pomodoro, autoStartBreaks: false };
    const s = applyCommand(initialState("r1"), cfg, { type: "start" }, t0).state;
    const { state, events } = advance(s, cfg, t0 + 40 * MIN);
    expect(events).toHaveLength(1);
    expect(state.status).toBe("idle");
    expect(state.phase).toBe("short_break");
  });

  it("countdown mode finishes once and returns to idle", () => {
    const cfg = sanitizeConfig({ mode: "countdown", focusMinutes: 90 });
    const s = applyCommand(initialState("r1"), cfg, { type: "start" }, t0).state;
    const { state, events } = advance(s, cfg, t0 + 500 * MIN);
    expect(events).toHaveLength(1);
    expect(state.status).toBe("idle");
    expect(state.completedFocus).toBe(1);
  });

  it("stopwatch counts up with no phases", () => {
    const cfg = sanitizeConfig({ mode: "stopwatch" });
    const s = applyCommand(initialState("r1"), cfg, { type: "start" }, t0).state;
    expect(remainingMs(s, cfg, t0 + 5 * MIN)).toBeNull();
    expect(elapsedMs(s, t0 + 5 * MIN)).toBe(5 * MIN);
    expect(advance(s, cfg, t0 + 5 * MIN).events).toHaveLength(0);
  });

  it("reset and configure start a new run so session records can't collide", () => {
    const s = applyCommand(initialState("r1"), pomodoro, { type: "start" }, t0).state;
    const reset = applyCommand(s, pomodoro, { type: "reset" }, t0 + MIN);
    expect(reset.state.runId).not.toBe(s.runId);
    expect(reset.state.version).toBeGreaterThan(s.version);
    const conf = applyCommand(s, pomodoro, { type: "configure", config: { ...pomodoro, focusMinutes: 50 } }, t0 + MIN);
    expect(conf.config.focusMinutes).toBe(50);
    expect(conf.state.status).toBe("idle");
  });

  it("sanitizes hostile config input", () => {
    const c = sanitizeConfig({ mode: "evil" as never, focusMinutes: 1e9, shortBreakMinutes: -4, cyclesBeforeLongBreak: NaN });
    expect(c.mode).toBe("pomodoro");
    expect(c.focusMinutes).toBe(240);
    expect(c.shortBreakMinutes).toBe(1);
    expect(c.cyclesBeforeLongBreak).toBe(4);
  });
});
