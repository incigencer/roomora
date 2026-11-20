"use client";

import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TimerCommand, TimerConfig, TimerState } from "@/lib/timer/engine";
import { unlockAudio } from "@/lib/sound";
import { cn } from "@/lib/utils";

export function TimerControls({
  state,
  config,
  onCommand,
  disabled,
  busy,
  tone = "group",
  size = "md",
  labelPrefix,
}: {
  state: TimerState;
  config: TimerConfig;
  onCommand: (c: TimerCommand) => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: "group" | "personal";
  size?: "md" | "sm";
  labelPrefix: string;
}) {
  const running = state.status === "running";
  const primaryLabel = running ? "Pause" : state.status === "paused" ? "Resume" : "Start";
  const primaryCmd: TimerCommand = running ? { type: "pause" } : state.status === "paused" ? { type: "resume" } : { type: "start" };
  const canReset = state.status !== "idle" || state.elapsedMs > 0 || state.completedFocus > 0 || state.phase !== "focus";

  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        variant="ghost"
        size={size === "md" ? "icon" : "icon-sm"}
        aria-label={`Reset ${labelPrefix}`}
        title="Reset"
        disabled={disabled || busy || !canReset}
        onClick={() => onCommand({ type: "reset" })}
      >
        <RotateCcw />
      </Button>
      <Button
        size={size === "md" ? "lg" : "sm"}
        aria-label={`${primaryLabel} ${labelPrefix}`}
        disabled={disabled || busy}
        onClick={() => {
          unlockAudio();
          onCommand(primaryCmd);
        }}
        className={cn(
          size === "md" ? "min-w-36" : "min-w-24",
          tone === "personal" && "bg-sage-strong hover:bg-sage-strong hover:brightness-95",
        )}
      >
        {running ? <Pause /> : <Play />}
        {primaryLabel}
      </Button>
      <Button
        variant="ghost"
        size={size === "md" ? "icon" : "icon-sm"}
        aria-label={`Skip to next phase of ${labelPrefix}`}
        title={config.mode === "pomodoro" ? "Skip to next phase" : "Finish"}
        disabled={disabled || busy || (config.mode !== "pomodoro" && state.status === "idle")}
        onClick={() => onCommand({ type: "skip" })}
      >
        <SkipForward />
      </Button>
    </div>
  );
}
