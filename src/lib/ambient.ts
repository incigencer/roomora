"use client";

import { audioContext } from "./sound";

/**
 * Ambient soundscapes synthesised in the browser with the Web Audio API.
 * No recordings are bundled, so there is nothing to license.
 */
export type AmbientId = "rain" | "brown" | "waves" | "fire" | "cafe";

export const AMBIENT_SOUNDS: { id: AmbientId; label: string; emoji: string }[] = [
  { id: "rain", label: "Soft rain", emoji: "🌧" },
  { id: "waves", label: "Ocean waves", emoji: "🌊" },
  { id: "fire", label: "Fireplace", emoji: "🔥" },
  { id: "cafe", label: "Café murmur", emoji: "☕" },
  { id: "brown", label: "Brown noise", emoji: "🍂" },
];

function noiseBuffer(ac: AudioContext, kind: "white" | "pink" | "brown", seconds = 6) {
  const len = ac.sampleRate * seconds;
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "white") d[i] = w * 0.5;
      else if (kind === "brown") {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
  }
  return buf;
}

function loop(ac: AudioContext, buffer: AudioBuffer) {
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  return src;
}

export class AmbientPlayer {
  private master: GainNode | null = null;
  private stops: (() => void)[] = [];
  current: AmbientId | null = null;

  async play(id: AmbientId, volume: number) {
    const ac = audioContext();
    if (!ac) return;
    await ac.resume();
    this.stop();
    const master = ac.createGain();
    master.gain.value = 0;
    master.connect(ac.destination);
    master.gain.linearRampToValueAtTime(volume, ac.currentTime + 1.2);
    this.master = master;
    this.current = id;
    const out = master;
    let alive = true;
    const later = (fn: () => void, ms: number) => setTimeout(() => alive && fn(), ms);

    if (id === "brown") {
      const s = loop(ac, noiseBuffer(ac, "brown"));
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 900;
      s.connect(lp).connect(out);
      s.start();
      this.stops.push(() => s.stop());
    }

    if (id === "rain") {
      const s = loop(ac, noiseBuffer(ac, "pink"));
      const hp = ac.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 500;
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 7000;
      const g = ac.createGain();
      g.gain.value = 0.9;
      s.connect(hp).connect(lp).connect(g).connect(out);
      s.start();
      // occasional heavier drops
      const drops = loop(ac, noiseBuffer(ac, "white", 2));
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2500;
      bp.Q.value = 2;
      const dg = ac.createGain();
      dg.gain.value = 0;
      drops.connect(bp).connect(dg).connect(out);
      drops.start();
      const drip = () => {
        const t = ac.currentTime;
        dg.gain.setValueAtTime(0.25 * Math.random(), t);
        dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        later(drip, 40 + Math.random() * 220);
      };
      drip();
      this.stops.push(() => (s.stop(), drops.stop()));
    }

    if (id === "waves") {
      const s = loop(ac, noiseBuffer(ac, "brown"));
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1200;
      const g = ac.createGain();
      g.gain.value = 0.5;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.09;
      const lfoGain = ac.createGain();
      lfoGain.gain.value = 0.45;
      lfo.connect(lfoGain).connect(g.gain);
      const lfo2 = ac.createOscillator();
      lfo2.frequency.value = 0.09;
      const lfo2Gain = ac.createGain();
      lfo2Gain.gain.value = 500;
      lfo2.connect(lfo2Gain).connect(lp.frequency);
      s.connect(lp).connect(g).connect(out);
      s.start();
      lfo.start();
      lfo2.start();
      this.stops.push(() => (s.stop(), lfo.stop(), lfo2.stop()));
    }

    if (id === "fire") {
      const s = loop(ac, noiseBuffer(ac, "brown"));
      const lp = ac.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 500;
      const g = ac.createGain();
      g.gain.value = 0.8;
      s.connect(lp).connect(g).connect(out);
      s.start();
      const crackle = loop(ac, noiseBuffer(ac, "white", 2));
      const hp = ac.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1800;
      const cg = ac.createGain();
      cg.gain.value = 0;
      crackle.connect(hp).connect(cg).connect(out);
      crackle.start();
      const pop = () => {
        const t = ac.currentTime;
        const burst = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < burst; i++) {
          const at = t + i * 0.03;
          cg.gain.setValueAtTime(0.15 + Math.random() * 0.35, at);
          cg.gain.exponentialRampToValueAtTime(0.0001, at + 0.02 + Math.random() * 0.03);
        }
        later(pop, 120 + Math.random() * 900);
      };
      pop();
      this.stops.push(() => (s.stop(), crackle.stop()));
    }

    if (id === "cafe") {
      const s = loop(ac, noiseBuffer(ac, "pink"));
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 700;
      bp.Q.value = 0.7;
      const g = ac.createGain();
      g.gain.value = 0.7;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.3;
      const lg = ac.createGain();
      lg.gain.value = 0.15;
      lfo.connect(lg).connect(g.gain);
      s.connect(bp).connect(g).connect(out);
      s.start();
      lfo.start();
      const clink = () => {
        const t = ac.currentTime;
        const osc = ac.createOscillator();
        const og = ac.createGain();
        osc.frequency.value = 2400 + Math.random() * 1800;
        og.gain.setValueAtTime(0.0001, t);
        og.gain.exponentialRampToValueAtTime(0.02 + Math.random() * 0.03, t + 0.005);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        osc.connect(og).connect(out);
        osc.start(t);
        osc.stop(t + 0.4);
        later(clink, 2500 + Math.random() * 9000);
      };
      later(clink, 3000);
      this.stops.push(() => (s.stop(), lfo.stop()));
    }

    this.stops.push(() => {
      alive = false;
    });
  }

  setVolume(volume: number) {
    const ac = audioContext();
    if (this.master && ac) this.master.gain.setTargetAtTime(volume, ac.currentTime, 0.1);
  }

  stop() {
    for (const s of this.stops) {
      try {
        s();
      } catch {}
    }
    this.stops = [];
    this.master?.disconnect();
    this.master = null;
    this.current = null;
  }
}
