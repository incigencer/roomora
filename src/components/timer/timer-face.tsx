"use client";

import { cn } from "@/lib/utils";
import { elapsedMs, formatClock, phaseDurationMs, PHASE_LABEL, remainingMs, type TimerConfig, type TimerState } from "@/lib/timer/engine";

export type TimerTone = "group" | "personal";

const TONE = {
  group: { ring: "var(--accent)", track: "var(--accent-soft)", text: "text-accent-strong", chip: "bg-accent-soft text-accent-strong" },
  personal: { ring: "var(--sage-strong)", track: "var(--sage)", text: "text-sage-strong", chip: "bg-sage text-sage-strong" },
} as const;

export function timerReadout(state: TimerState, config: TimerConfig, now: number) {
  const remaining = remainingMs(state, config, now);
  const duration = phaseDurationMs(config, state.phase);
  const elapsed = elapsedMs(state, now);
  const clock = remaining === null ? formatClock(elapsed) : formatClock(remaining);
  const progress = duration ? Math.min(1, elapsed / duration) : 0;
  return { clock, progress, remaining, elapsed };
}

export function statusText(state: TimerState, config: TimerConfig) {
  if (state.status === "paused") return "Paused";
  if (state.status === "idle") {
    if (state.phase !== "focus") return `Ready for a ${PHASE_LABEL[state.phase].toLowerCase()}`;
    return state.completedFocus > 0 && config.mode === "pomodoro" ? "Ready for the next focus" : "Ready when you are";
  }
  return config.mode === "stopwatch" ? "Stopwatch running" : PHASE_LABEL[state.phase];
}

/** Circular progress + large clock. Purely presentational: values come from the timer state. */
export function TimerFace({
  state,
  config,
  now,
  tone,
  size = "lg",
  label,
}: {
  state: TimerState;
  config: TimerConfig;
  now: number;
  tone: TimerTone;
  size?: "lg" | "md" | "sm" | "xl";
  label: string;
}) {
  const { clock, progress } = timerReadout(state, config, now);
  const t = TONE[tone];
  const dims = { xl: 320, lg: 240, md: 176, sm: 128 }[size];
  const stroke = { xl: 9, lg: 8, md: 7, sm: 6 }[size];
  const r = dims / 2 - stroke;
  const c = 2 * Math.PI * r;
  const isBreak = state.phase !== "focus";

  return (
    <div className="relative grid place-items-center" style={{ width: dims, height: dims }}>
      <svg width={dims} height={dims} className="-rotate-90" aria-hidden>
        <circle cx={dims / 2} cy={dims / 2} r={r} fill="none" stroke={t.track} strokeWidth={stroke} />
        {config.mode !== "stopwatch" && (
          <circle
            cx={dims / 2}
            cy={dims / 2}
            r={r}
            fill="none"
            stroke={isBreak ? "var(--peach-strong)" : t.ring}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - progress)}
            style={{ transition: "stroke-dashoffset 300ms linear" }}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          role="timer"
          aria-label={`${label}: ${clock}`}
          className={cn(
            "tabular font-semibold tracking-tight text-ink",
            { xl: "text-7xl", lg: "text-[52px]", md: "text-4xl", sm: "text-2xl" }[size],
            state.status === "paused" && "opacity-60",
          )}
        >
          {clock}
        </span>
        {size !== "sm" && (
          <span className={cn("mt-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", isBreak ? "bg-peach text-peach-strong" : t.chip)}>
            {statusText(state, config)}
          </span>
        )}
      </div>
    </div>
  );
}
