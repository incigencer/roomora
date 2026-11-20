"use client";

let ctx: AudioContext | null = null;

export function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** A soft two-note chime played when a phase ends. Synthesised — no audio assets. */
export function playChime(kind: "focus-end" | "break-end" = "focus-end") {
  const ac = audioContext();
  if (!ac || ac.state === "suspended") return; // only after a user gesture has unlocked audio
  const notes = kind === "focus-end" ? [659.25, 880] : [523.25, 659.25];
  const t0 = ac.currentTime + 0.02;
  notes.forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const start = t0 + i * 0.22;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.2);
    osc.connect(gain).connect(ac.destination);
    osc.start(start);
    osc.stop(start + 1.3);
  });
}

/** Call from a click handler so later chimes are allowed to play. */
export function unlockAudio() {
  void audioContext()?.resume();
}
