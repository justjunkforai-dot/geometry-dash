import type { Channels } from './material.ts';
import type { Random } from './random.ts';

/**
 * Short sounds written sample by sample: grains, hits and cracks. Node automation cannot draw a 1 ms attack or a
 * thousand grains a second, plain arithmetic can, and it gives the same result in every browser.
 */

export interface Grain {
  /** Hz */
  f: number;
  /** Seconds to fall to 37 percent. */
  decay: number;
  amp: number;
  pan?: number;
  /** Octaves per second. */
  glide?: number;
  attack?: number;
  /** When set, the grain is noise ringing at f with this resonance instead of a pure tone. */
  q?: number;
  /** Ratio, loudness and decay of overtones, relative to the grain. */
  partials?: readonly (readonly [number, number, number])[];
  /** Number of amplitude steps, for a broken digital edge. */
  steps?: number;
}

export const GLASS = [[1, 1, 1], [1.83, 0.6, 0.7], [2.71, 0.45, 0.5], [4.16, 0.25, 0.35]] as const;
export const BELL = [[1, 1, 1], [2, 0.45, 0.7], [3.01, 0.2, 0.45], [5.42, 0.1, 0.25]] as const;

export const silence = (rate: number, seconds: number): Channels => {
  const n = Math.max(2, Math.ceil(rate * seconds));
  return [new Float32Array(n), new Float32Array(n)];
};

export const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Sawtooth without the harsh mirror tones of a naive one. */
export const saw = (phase: number, step: number) => {
  let v = 2 * phase - 1;
  if (phase < step) { const x = phase / step; v -= x + x - x * x - 1; } else if (phase > 1 - step) { const x = (phase - 1) / step; v -= x * x + x + x + 1; }
  return v;
};

const sides = (pan: number): [number, number] => {
  const a = (Math.max(-1, Math.min(1, pan)) + 1) * Math.PI / 4;
  return [Math.cos(a), Math.sin(a)];
};

export function addGrain(out: Channels, rate: number, at: number, g: Grain, rand: Random): void {
  if (g.partials) {
    for (const [ratio, amp, decay] of g.partials) addGrain(out, rate, at, { ...g, partials: undefined, f: g.f * ratio, amp: g.amp * amp, decay: g.decay * decay }, rand);
    return;
  }
  if (g.f > rate * 0.45) return;
  const [L, R] = out, [l, r] = sides(g.pan ?? 0);
  const start = Math.max(0, Math.round(at * rate)), attack = Math.max(1, (g.attack ?? 0.0008) * rate);
  const end = Math.min(L.length, start + Math.ceil(attack + g.decay * 6 * rate));
  // The tail is lowered a hair so that it reaches zero where it is cut.
  const fall = Math.exp(-1 / (g.decay * rate)), floor = g.amp * Math.exp(-6);
  let step = 2 * Math.PI * g.f / rate, level = g.amp, y1 = 0, y2 = 0;
  const loud = (i: number) => {
    const rise = (i - start) / attack;
    if (rise >= 1) { level *= fall; return level - floor; }
    return rise * (level - floor);
  };

  if (g.q) {
    const pole = Math.exp(-step / (2 * g.q)), p2 = pole * pole, turn = 2 * pole * Math.cos(step);
    const feed = Math.sqrt((1 - p2) * (1 - 2 * p2 * Math.cos(2 * step) + p2 * p2) / (1 + p2)) * 1.7;
    for (let i = start; i < end; i++) {
      const v = (rand() * 2 - 1) * feed * loud(i) + turn * y1 - p2 * y2;
      y2 = y1; y1 = v;
      L[i] += v * l; R[i] += v * r;
    }
  } else if (g.glide || g.steps) {
    const bend = 2 ** ((g.glide ?? 0) / rate);
    for (let i = start, phase = 0; i < end; i++, phase += step, step *= bend) {
      const wave = Math.sin(phase), v = (g.steps ? Math.round(wave * g.steps) / g.steps : wave) * loud(i);
      L[i] += v * l; R[i] += v * r;
    }
  } else {
    // A steady sine is one rotation per sample, several times cheaper than asking for the sine.
    const c = Math.cos(step), s = Math.sin(step);
    for (let i = start, x = 1, y = 0; i < end; i++) {
      const v = y * loud(i), nx = x * c - y * s;
      y = x * s + y * c; x = nx;
      L[i] += v * l; R[i] += v * r;
    }
  }
}

export interface Burst {
  at?: number;
  length: number;
  mode: 'low' | 'band' | 'high';
  /** Filter frequency over the burst's own time. */
  f: (t: number) => number;
  q?: number;
  gain: (t: number) => number;
  /** 1 is a different noise in each ear, 0 is mono. */
  width?: number;
}

/** Filter and envelope are worked out every few samples and drawn straight in between. */
const STRIDE = 8;

/** Filtered noise with its own envelope and a sweeping state-variable filter. */
export function addBurst(out: Channels, rate: number, b: Burst, rand: Random): void {
  const start = Math.round((b.at ?? 0) * rate), n = Math.min(Math.ceil(b.length * rate), out[0].length - start);
  const k = 1 / (b.q ?? 0.7), width = b.width ?? 1, state = [0, 0, 0, 0];
  let g = 0, a1 = 0, a2 = 0, a3 = 0, level = b.gain(0), slope = 0;
  for (let i = 0; i < n; i++, level += slope) {
    if (i % STRIDE === 0) {
      const t = i / rate;
      g = Math.tan(Math.PI * Math.min(0.45, Math.max(10, b.f(t)) / rate));
      a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
      level = b.gain(t); slope = (b.gain(t + STRIDE / rate) - level) / STRIDE;
    }
    const mid = rand() * 2 - 1, side = rand() * 2 - 1;
    for (let c = 0; c < 2; c++) {
      const x = mid * (1 - width * 0.5) + (c ? side : -side) * width * 0.5;
      const s1 = state[c * 2], s2 = state[c * 2 + 1];
      const v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
      state[c * 2] = 2 * v1 - s1; state[c * 2 + 1] = 2 * v2 - s2;
      out[c][start + i] += level * (b.mode === 'low' ? v2 : b.mode === 'band' ? v1 * k : x - k * v1 - v2);
    }
  }
}

/** A sine that falls in pitch: the weight under a hit. */
export function addDrop(out: Channels, rate: number, o: { at?: number; from: number; to: number; bend: number; attack?: number; decay: number; amp: number }): void {
  const start = Math.round((o.at ?? 0) * rate), attack = (o.attack ?? 0.004) * rate;
  let phase = 0;
  for (let i = 0; start + i < out[0].length; i++) {
    const t = i / rate, level = o.amp * Math.min(1, i / attack) * Math.exp(-t / o.decay);
    if (level < 1e-5 && i > attack) break;
    phase += 2 * Math.PI * (o.to + (o.from - o.to) * Math.exp(-t / o.bend)) / rate;
    const v = Math.sin(phase) * level;
    out[0][start + i] += v; out[1][start + i] += v;
  }
}

/** Soft saturation: adds the harmonics that make a low hit audible on a phone. */
export function saturate(out: Channels, drive: number): Channels {
  const top = Math.tanh(drive);
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * drive) / top;
  return out;
}

/** Ends a buffer at exactly zero. */
export function taper(out: Channels, rate: number, seconds: number): Channels {
  for (const c of out) { const n = Math.min(c.length, Math.round(seconds * rate)); for (let i = 0; i < n; i++) c[c.length - 1 - i] *= i / n; }
  return out;
}

const fall = (t: number, decay: number) => Math.exp(-t / decay);

/** The big one: snap, body, sub drop and the room answering. Size 0..1. */
export function impact(rate: number, rand: Random, o: { size: number; bright: number }): Channels {
  const out = silence(rate, 1.6 + 1.8 * o.size);
  addBurst(out, rate, { length: 1.2, mode: 'low', f: (t) => 260 + o.bright * fall(t, 0.07), gain: (t) => 1.9 * Math.min(1, t / 0.0012) * fall(t, 0.12 + 0.14 * o.size), width: 0.6 }, rand);
  addBurst(out, rate, { length: 3.4, mode: 'low', f: (t) => 170 + 900 * fall(t, 0.45), gain: (t) => 2.4 * o.size * Math.min(1, t / 0.03) * fall(t, 0.5), width: 1 }, rand);
  addDrop(out, rate, { from: 150, to: 43, bend: 0.11, decay: 0.2 + 0.28 * o.size, amp: 0.8 });
  saturate(out, 1.3 + 1.3 * o.size);
  addBurst(out, rate, { length: 0.05, mode: 'high', f: () => 1800, gain: (t) => 0.5 * (o.bright / 4000) * fall(t, 0.006), width: 0.3 }, rand);
  return taper(out, rate, 0.2);
}

/** A dull, close thud, for a camera that stops dead. */
export function thump(rate: number, rand: Random): Channels {
  const out = silence(rate, 0.7);
  addDrop(out, rate, { from: 130, to: 52, bend: 0.04, decay: 0.1, amp: 0.8 });
  addBurst(out, rate, { length: 0.3, mode: 'low', f: (t) => 120 + 500 * fall(t, 0.03), gain: (t) => 0.9 * Math.min(1, t / 0.002) * fall(t, 0.045), width: 0.5 }, rand);
  return taper(saturate(out, 1.3), rate, 0.1);
}

/** Air torn by something quick. Loudest at `peak` seconds. */
export function whip(rate: number, rand: Random, peak: number): Channels {
  const out = silence(rate, peak + 0.5);
  const shape = (t: number) => (t < peak ? (t / peak) ** 3 : fall(t - peak, 0.07));
  addBurst(out, rate, { length: peak + 0.5, mode: 'band', q: 1.5, f: (t) => 500 + 3600 * shape(t), gain: shape }, rand);
  addBurst(out, rate, { length: peak + 0.5, mode: 'band', q: 2.5, f: (t) => 280 + 1100 * shape(t), gain: (t) => 1.1 * shape(t) }, rand);
  return taper(out, rate, 0.1);
}

/** Lightning up close: a tear made of many tiny snaps, then sizzle. */
export function crack(rate: number, rand: Random): Channels {
  const out = silence(rate, 0.9);
  for (let i = 0; i < 16; i++) {
    const at = i === 0 ? 0 : 0.11 * rand() ** 1.6;
    addBurst(out, rate, { at, length: 0.03, mode: 'high', f: () => 500 + 1500 * rand(), gain: (t) => (i === 0 ? 1.3 : 0.9 * (1 - at / 0.13)) * fall(t, 0.0035), width: 0.7 }, rand);
  }
  addBurst(out, rate, { length: 0.8, mode: 'low', f: (t) => 700 + 7000 * fall(t, 0.07), gain: (t) => 1.1 * Math.min(1, t / 0.001) * fall(t, 0.075) }, rand);
  addDrop(out, rate, { from: 170, to: 50, bend: 0.03, decay: 0.09, amp: 0.7 });
  return taper(saturate(out, 1.8), rate, 0.1);
}

/** Thunder rolling away: a few overlapping swells under a closing filter. */
export function thunder(rate: number, rand: Random, seconds: number): Channels {
  const out = silence(rate, seconds);
  const rolls = Array.from({ length: 7 }, (_, i) => ({ at: seconds * 0.62 * (i / 7 + 0.12 * rand()), amp: (1 - i * 0.11) * (0.6 + 0.4 * rand()), hold: 0.12 + 0.22 * rand() }));
  const swell = (t: number) => rolls.reduce((sum, r) => { const u = t - r.at; return u < 0 ? sum : sum + r.amp * Math.min(1, u / 0.05) * fall(u, r.hold); }, 0);
  addBurst(out, rate, { length: seconds, mode: 'low', f: (t) => 75 + 420 * fall(t, seconds * 0.22), q: 0.9, gain: (t) => 3.4 * swell(t) }, rand);
  return taper(saturate(out, 1.1), rate, seconds * 0.3);
}
