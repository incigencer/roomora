"use client";

import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FieldHint, Input, Label, Switch } from "@/components/ui/input";
import { sanitizeConfig, TIMER_PRESETS, type TimerConfig, type TimerMode } from "@/lib/timer/engine";
import { cn } from "@/lib/utils";

const MODES: { id: TimerMode; label: string; hint: string }[] = [
  { id: "pomodoro", label: "Pomodoro", hint: "Focus and break cycles" },
  { id: "countdown", label: "Countdown", hint: "One focus block" },
  { id: "stopwatch", label: "Stopwatch", hint: "Count up, no end" },
];

export function presetIdFor(config: TimerConfig): string {
  for (const [id, p] of Object.entries(TIMER_PRESETS)) {
    const c = p.config as TimerConfig;
    if (c.mode === config.mode && c.focusMinutes === config.focusMinutes && (c.mode !== "pomodoro" || c.shortBreakMinutes === config.shortBreakMinutes)) return id;
  }
  return "custom";
}

export function describeConfig(config: TimerConfig) {
  if (config.mode === "stopwatch") return "Stopwatch";
  if (config.mode === "countdown") return `${config.focusMinutes} min countdown`;
  return `${config.focusMinutes} / ${config.shortBreakMinutes} Pomodoro`;
}

/** Inline editor for a timer config: presets + custom durations. */
export function TimerConfigEditor({ value, onChange, idPrefix }: { value: TimerConfig; onChange: (c: TimerConfig) => void; idPrefix: string }) {
  const preset = presetIdFor(value);
  const set = (patch: Partial<TimerConfig>) => onChange({ ...value, ...patch });
  const num = (k: keyof TimerConfig) => (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: Number(e.target.value) } as Partial<TimerConfig>);

  return (
    <div className="space-y-4">
      <div>
        <Label>Presets</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.entries(TIMER_PRESETS).map(([id, p]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChange({ ...(p.config as TimerConfig) })}
              className={cn(
                "rounded-xl border px-3 py-2 text-left text-[13px] font-semibold transition-colors",
                preset === id ? "border-accent bg-accent-soft text-accent-strong" : "border-line text-ink-soft hover:border-line-strong",
              )}
            >
              {p.label}
            </button>
          ))}
          <span
            className={cn(
              "rounded-xl border px-3 py-2 text-[13px] font-semibold",
              preset === "custom" ? "border-accent bg-accent-soft text-accent-strong" : "border-dashed border-line text-muted",
            )}
          >
            Custom
          </span>
        </div>
      </div>

      <div>
        <Label>Mode</Label>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Timer mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={value.mode === m.id}
              onClick={() => set({ mode: m.id })}
              className={cn(
                "rounded-xl border px-3 py-2 text-left transition-colors",
                value.mode === m.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
              )}
            >
              <span className="block text-[13px] font-semibold text-ink">{m.label}</span>
              <span className="block text-[11px] text-muted">{m.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {value.mode !== "stopwatch" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <Label htmlFor={`${idPrefix}-focus`}>Focus (min)</Label>
            <Input id={`${idPrefix}-focus`} type="number" min={1} max={240} value={value.focusMinutes} onChange={num("focusMinutes")} />
          </div>
          {value.mode === "pomodoro" && (
            <>
              <div>
                <Label htmlFor={`${idPrefix}-short`}>Short break</Label>
                <Input id={`${idPrefix}-short`} type="number" min={1} max={60} value={value.shortBreakMinutes} onChange={num("shortBreakMinutes")} />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-long`}>Long break</Label>
                <Input id={`${idPrefix}-long`} type="number" min={1} max={90} value={value.longBreakMinutes} onChange={num("longBreakMinutes")} />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-cycles`}>Cycles</Label>
                <Input id={`${idPrefix}-cycles`} type="number" min={1} max={12} value={value.cyclesBeforeLongBreak} onChange={num("cyclesBeforeLongBreak")} />
              </div>
            </>
          )}
        </div>
      )}

      {value.mode === "pomodoro" && (
        <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5">
          <label className="flex items-center justify-between gap-3 text-[13px] font-medium text-ink">
            Start breaks automatically
            <Switch label="Start breaks automatically" checked={value.autoStartBreaks} onCheckedChange={(v) => set({ autoStartBreaks: v })} />
          </label>
          <label className="flex items-center justify-between gap-3 text-[13px] font-medium text-ink">
            Start the next focus automatically
            <Switch label="Start the next focus automatically" checked={value.autoStartFocus} onCheckedChange={(v) => set({ autoStartFocus: v })} />
          </label>
        </div>
      )}
    </div>
  );
}

export function TimerSettingsDialog({
  open,
  onOpenChange,
  config,
  onSave,
  title,
  description,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  config: TimerConfig;
  onSave: (c: TimerConfig) => Promise<void> | void;
  title: string;
  description: string;
}) {
  const [draft, setDraft] = useState(config);
  const [saving, setSaving] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setDraft(config);
        onOpenChange(o);
      }}
    >
      <DialogContent title={title} description={description} wide>
        <TimerConfigEditor value={draft} onChange={setDraft} idPrefix="ts" />
        <FieldHint className="mt-4">Saving a new schedule resets this timer.</FieldHint>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(sanitizeConfig(draft));
                onOpenChange(false);
              } finally {
                setSaving(false);
              }
            }}
          >
            Save schedule
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
