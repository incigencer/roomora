"use client";

import { useState } from "react";
import { Lock, Settings2, User, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { useRealtime, useTicker } from "@/lib/realtime/client";
import type { TimerSnapshot } from "@/lib/realtime/types";
import type { TimerCommand, TimerConfig } from "@/lib/timer/engine";
import { cn } from "@/lib/utils";
import { TimerControls } from "./timer-controls";
import { TimerFace } from "./timer-face";
import { describeConfig, TimerSettingsDialog } from "./timer-settings";

function useCommandRunner(send: (c: TimerCommand) => Promise<unknown>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (c: TimerCommand) => {
    setBusy(true);
    try {
      await send(c);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't update the timer.", "error");
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function CycleDots({ config, completed }: { config: TimerConfig; completed: number }) {
  if (config.mode !== "pomodoro") return null;
  const n = config.cyclesBeforeLongBreak;
  const filled = completed % n === 0 && completed > 0 ? n : completed % n;
  return (
    <div className="flex items-center gap-1.5" aria-label={`${filled} of ${n} focus blocks done in this cycle`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={cn("size-1.5 rounded-full", i < filled ? "bg-accent" : "bg-line-strong")} />
      ))}
    </div>
  );
}

/** The room-wide timer. Its state is server-authoritative and identical for every participant. */
export function GroupTimer({
  timer,
  canControl,
  onCommand,
  size = "lg",
  className,
}: {
  timer: TimerSnapshot | null;
  canControl: boolean;
  onCommand: (c: TimerCommand) => Promise<void>;
  size?: "xl" | "lg" | "md";
  className?: string;
}) {
  const { serverNow } = useRealtime();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { busy, run } = useCommandRunner(onCommand);
  useTicker(timer?.state.status === "running");

  return (
    <section aria-labelledby="group-timer-title" className={cn("flex flex-col items-center", className)}>
      <div className="mb-4 flex w-full items-start justify-between gap-3">
        <div>
          <h2 id="group-timer-title" className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <Users className="size-4 text-accent" /> Group Focus
          </h2>
          <p className="text-xs text-muted">Shared with everyone in this room</p>
        </div>
        {timer && (
          <div className="flex items-center gap-1.5">
            <span className="hidden text-xs font-medium text-muted sm:inline">{describeConfig(timer.config)}</span>
            {canControl && (
              <Button variant="ghost" size="icon-sm" aria-label="Group timer settings" onClick={() => setSettingsOpen(true)}>
                <Settings2 />
              </Button>
            )}
          </div>
        )}
      </div>

      {!timer ? (
        <div className="grid h-60 place-items-center text-muted">
          <Spinner />
        </div>
      ) : (
        <>
          <TimerFace state={timer.state} config={timer.config} now={serverNow()} tone="group" size={size} label="Group timer" />
          <div className="mt-3 h-3">
            <CycleDots config={timer.config} completed={timer.state.completedFocus} />
          </div>
          <div className="mt-3">
            <TimerControls
              state={timer.state}
              config={timer.config}
              onCommand={run}
              busy={busy}
              disabled={!canControl}
              labelPrefix="group timer"
            />
          </div>
          {!canControl && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
              <Lock className="size-3" /> The room host controls the group timer
            </p>
          )}
          <TimerSettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            config={timer.config}
            title="Group timer schedule"
            description="Everyone in the room follows this schedule. Saving resets the group timer for all participants."
            onSave={(config) => run({ type: "configure", config })}
          />
        </>
      )}
    </section>
  );
}

/** The viewer's own timer. Independent of the group timer and of everyone else. */
export function PersonalTimer({
  snap,
  send,
  size = "md",
  className,
  compact,
}: {
  snap: TimerSnapshot | null;
  send: (c: TimerCommand) => Promise<unknown>;
  size?: "xl" | "lg" | "md" | "sm";
  className?: string;
  compact?: boolean;
}) {
  const { serverNow } = useRealtime();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { busy, run } = useCommandRunner(send);
  useTicker(snap?.state.status === "running");

  return (
    <section aria-labelledby="personal-timer-title" className={cn("flex flex-col items-center", className)}>
      <div className={cn("flex w-full items-start justify-between gap-3", compact ? "mb-2" : "mb-4")}>
        <div>
          <h2 id="personal-timer-title" className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <User className="size-4 text-sage-strong" /> My Focus
          </h2>
          <p className="text-xs text-muted">Your personal timer</p>
        </div>
        {snap && (
          <div className="flex items-center gap-1.5">
            <span className="hidden text-xs font-medium text-muted sm:inline">{describeConfig(snap.config)}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Personal timer settings" onClick={() => setSettingsOpen(true)}>
              <Settings2 />
            </Button>
          </div>
        )}
      </div>
      {!snap ? (
        <div className="grid h-40 place-items-center text-muted">
          <Spinner />
        </div>
      ) : (
        <>
          <TimerFace state={snap.state} config={snap.config} now={serverNow()} tone="personal" size={size} label="Personal timer" />
          <div className="mt-3">
            <TimerControls
              state={snap.state}
              config={snap.config}
              onCommand={run}
              busy={busy}
              tone="personal"
              size={compact ? "sm" : "md"}
              labelPrefix="personal timer"
            />
          </div>
          <TimerSettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            config={snap.config}
            title="My timer schedule"
            description="Only affects your personal timer — never the group timer or anyone else."
            onSave={(config) => run({ type: "configure", config })}
          />
        </>
      )}
    </section>
  );
}
