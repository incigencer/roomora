/**
 * Roomora timer engine — pure, deterministic, shared by server and client.
 *
 * A timer is never "ticked". Its state stores the authoritative timestamps of the
 * current run segment, and everything else (remaining time, phase completion) is
 * derived from those timestamps and a clock reading. The server persists state
 * transitions only; clients render `remainingMs(state, config, serverNow())`.
 */

export type TimerMode = "pomodoro" | "countdown" | "stopwatch";
export type TimerPhase = "focus" | "short_break" | "long_break";
export type TimerStatus = "idle" | "running" | "paused";

export interface TimerConfig {
  mode: TimerMode;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** Number of focus blocks before a long break (pomodoro only). */
  cyclesBeforeLongBreak: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
}

export interface TimerState {
  status: TimerStatus;
  phase: TimerPhase;
  /** Focus blocks completed in the current run (resets on reset). */
  completedFocus: number;
  /** Monotonic counter of phases entered in this run; used to dedupe session records. */
  phaseIndex: number;
  /** Epoch ms when the current running segment began; null unless running. */
  phaseStartedAt: number | null;
  /** Elapsed ms in the current phase accumulated before `phaseStartedAt`. */
  elapsedMs: number;
  /** Identifies one run of the timer; a reset starts a new run. */
  runId: string;
  /** Incremented on every transition; used for optimistic concurrency. */
  version: number;
}

export type TimerCommand =
  | { type: "start" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "reset" }
  | { type: "skip" }
  | { type: "configure"; config: TimerConfig };

export interface PhaseCompletedEvent {
  type: "phase_completed";
  phase: TimerPhase;
  runId: string;
  phaseIndex: number;
  durationMs: number;
  endedAt: number;
}

export const MAX_STOPWATCH_MS = 12 * 60 * 60 * 1000;
const MAX_AUTO_ADVANCES = 48;

export const TIMER_PRESETS = {
  classic: {
    label: "25 / 5 Pomodoro",
    config: {
      mode: "pomodoro",
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
      cyclesBeforeLongBreak: 4,
      autoStartBreaks: true,
      autoStartFocus: false,
    },
  },
  deep: {
    label: "50 / 10 Deep Work",
    config: {
      mode: "pomodoro",
      focusMinutes: 50,
      shortBreakMinutes: 10,
      longBreakMinutes: 20,
      cyclesBeforeLongBreak: 3,
      autoStartBreaks: true,
      autoStartFocus: false,
    },
  },
  ninety: {
    label: "90-minute Focus",
    config: {
      mode: "countdown",
      focusMinutes: 90,
      shortBreakMinutes: 10,
      longBreakMinutes: 20,
      cyclesBeforeLongBreak: 4,
      autoStartBreaks: false,
      autoStartFocus: false,
    },
  },
} as const satisfies Record<string, { label: string; config: TimerConfig }>;

export const DEFAULT_CONFIG: TimerConfig = { ...TIMER_PRESETS.classic.config };

export function newRunId(): string {
  return globalThis.crypto.randomUUID();
}

export function initialState(runId: string = newRunId()): TimerState {
  return {
    status: "idle",
    phase: "focus",
    completedFocus: 0,
    phaseIndex: 0,
    phaseStartedAt: null,
    elapsedMs: 0,
    runId,
    version: 0,
  };
}

const clampInt = (n: unknown, min: number, max: number, fallback: number) => {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : fallback;
  return Math.min(max, Math.max(min, v));
};

/** Coerces untrusted input into a valid config. */
export function sanitizeConfig(input: Partial<TimerConfig> | null | undefined): TimerConfig {
  const c = input ?? {};
  const mode: TimerMode =
    c.mode === "countdown" || c.mode === "stopwatch" || c.mode === "pomodoro" ? c.mode : "pomodoro";
  return {
    mode,
    focusMinutes: clampInt(c.focusMinutes, 1, 240, DEFAULT_CONFIG.focusMinutes),
    shortBreakMinutes: clampInt(c.shortBreakMinutes, 1, 60, DEFAULT_CONFIG.shortBreakMinutes),
    longBreakMinutes: clampInt(c.longBreakMinutes, 1, 90, DEFAULT_CONFIG.longBreakMinutes),
    cyclesBeforeLongBreak: clampInt(c.cyclesBeforeLongBreak, 1, 12, DEFAULT_CONFIG.cyclesBeforeLongBreak),
    autoStartBreaks: typeof c.autoStartBreaks === "boolean" ? c.autoStartBreaks : DEFAULT_CONFIG.autoStartBreaks,
    autoStartFocus: typeof c.autoStartFocus === "boolean" ? c.autoStartFocus : DEFAULT_CONFIG.autoStartFocus,
  };
}

/** Duration of a phase in ms, or null when the phase is open-ended (stopwatch). */
export function phaseDurationMs(config: TimerConfig, phase: TimerPhase): number | null {
  if (config.mode === "stopwatch") return null;
  const minutes =
    phase === "focus"
      ? config.focusMinutes
      : phase === "short_break"
        ? config.shortBreakMinutes
        : config.longBreakMinutes;
  return minutes * 60_000;
}

export function elapsedMs(state: TimerState, now: number): number {
  const live = state.status === "running" && state.phaseStartedAt !== null ? Math.max(0, now - state.phaseStartedAt) : 0;
  return state.elapsedMs + live;
}

/** Remaining ms in the current phase (null for stopwatch). Never negative. */
export function remainingMs(state: TimerState, config: TimerConfig, now: number): number | null {
  const d = phaseDurationMs(config, state.phase);
  if (d === null) return null;
  return Math.max(0, d - elapsedMs(state, now));
}

/** Epoch ms at which the current running phase will end, or null. */
export function phaseEndsAt(state: TimerState, config: TimerConfig): number | null {
  const d = phaseDurationMs(config, state.phase);
  if (d === null || state.status !== "running" || state.phaseStartedAt === null) return null;
  return state.phaseStartedAt + (d - state.elapsedMs);
}

export function isFocusing(state: TimerState): boolean {
  return state.status === "running" && state.phase === "focus";
}

function nextPhase(state: TimerState, config: TimerConfig, completedFocus: number): TimerPhase {
  if (state.phase !== "focus") return "focus";
  return completedFocus % config.cyclesBeforeLongBreak === 0 ? "long_break" : "short_break";
}

/**
 * Rolls a running timer forward through any phase boundaries that have passed by `now`.
 * Each boundary is placed at its exact theoretical time, so the result is identical no
 * matter when (or how many times) this is called.
 */
export function advance(
  state: TimerState,
  config: TimerConfig,
  now: number,
): { state: TimerState; events: PhaseCompletedEvent[] } {
  const events: PhaseCompletedEvent[] = [];
  let s = state;

  for (let i = 0; i < MAX_AUTO_ADVANCES; i++) {
    if (s.status !== "running" || s.phaseStartedAt === null) break;
    const duration = phaseDurationMs(config, s.phase);

    if (duration === null) {
      // Stopwatch: hard cap so a forgotten stopwatch cannot run forever.
      if (elapsedMs(s, now) >= MAX_STOPWATCH_MS) {
        const endedAt = s.phaseStartedAt + (MAX_STOPWATCH_MS - s.elapsedMs);
        events.push({ type: "phase_completed", phase: s.phase, runId: s.runId, phaseIndex: s.phaseIndex, durationMs: MAX_STOPWATCH_MS, endedAt });
        s = { ...s, status: "idle", phaseStartedAt: null, elapsedMs: 0, phaseIndex: s.phaseIndex + 1, version: s.version + 1 };
      }
      break;
    }

    if (elapsedMs(s, now) < duration) break;

    const boundary = s.phaseStartedAt + (duration - s.elapsedMs);
    events.push({ type: "phase_completed", phase: s.phase, runId: s.runId, phaseIndex: s.phaseIndex, durationMs: duration, endedAt: boundary });

    const completedFocus = s.phase === "focus" ? s.completedFocus + 1 : s.completedFocus;

    if (config.mode === "countdown") {
      s = { ...s, status: "idle", phase: "focus", completedFocus, phaseStartedAt: null, elapsedMs: 0, phaseIndex: s.phaseIndex + 1, version: s.version + 1 };
      break;
    }

    const phase = nextPhase(s, config, completedFocus);
    const auto = phase === "focus" ? config.autoStartFocus : config.autoStartBreaks;
    s = {
      ...s,
      status: auto ? "running" : "idle",
      phase,
      completedFocus,
      phaseStartedAt: auto ? boundary : null,
      elapsedMs: 0,
      phaseIndex: s.phaseIndex + 1,
      version: s.version + 1,
    };
  }

  // Safety valve: if we hit the advance limit the timer has been unattended for a very long time.
  if (s.status === "running" && events.length >= MAX_AUTO_ADVANCES) {
    s = { ...s, status: "idle", phaseStartedAt: null, elapsedMs: 0, version: s.version + 1 };
  }

  return { state: s, events };
}

export class TimerCommandError extends Error {}

/**
 * Applies a command at time `now`. The state is advanced to `now` first, so a command
 * always acts on the phase that is actually current.
 */
export function applyCommand(
  state: TimerState,
  config: TimerConfig,
  command: TimerCommand,
  now: number,
): { state: TimerState; config: TimerConfig; events: PhaseCompletedEvent[] } {
  const advanced = advance(state, config, now);
  let s = advanced.state;
  let c = config;
  const bump = (next: Partial<TimerState>): TimerState => ({ ...s, ...next, version: s.version + 1 });

  switch (command.type) {
    case "start":
      if (s.status === "running") break;
      if (s.status === "paused") s = bump({ status: "running", phaseStartedAt: now });
      else s = bump({ status: "running", phaseStartedAt: now, elapsedMs: 0 });
      break;
    case "resume":
      if (s.status !== "paused") break;
      s = bump({ status: "running", phaseStartedAt: now });
      break;
    case "pause":
      if (s.status !== "running") break;
      s = bump({ status: "paused", elapsedMs: elapsedMs(s, now), phaseStartedAt: null });
      break;
    case "reset":
      s = { ...initialState(newRunId()), version: s.version + 1 };
      break;
    case "skip": {
      if (c.mode !== "pomodoro") {
        s = bump({ status: "idle", phase: "focus", phaseStartedAt: null, elapsedMs: 0, phaseIndex: s.phaseIndex + 1 });
        break;
      }
      // Skipping does not count as completing the phase, but the cycle position still moves on.
      const completedFocus = s.phase === "focus" ? s.completedFocus + 1 : s.completedFocus;
      const phase = nextPhase(s, c, completedFocus);
      const keepRunning = s.status === "running";
      s = bump({
        phase,
        completedFocus,
        status: keepRunning ? "running" : "idle",
        phaseStartedAt: keepRunning ? now : null,
        elapsedMs: 0,
        phaseIndex: s.phaseIndex + 1,
      });
      break;
    }
    case "configure":
      c = sanitizeConfig(command.config);
      // Changing the schedule restarts the run so durations never mismatch the state.
      s = { ...initialState(newRunId()), version: s.version + 1 };
      break;
  }

  return { state: s, config: c, events: advanced.events };
}

/** Formats ms as M:SS or H:MM:SS. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export const PHASE_LABEL: Record<TimerPhase, string> = {
  focus: "Focus",
  short_break: "Short break",
  long_break: "Long break",
};
