import { clamp } from '../math.ts';
import type { MotionTrack } from './types.ts';

/** Reads the camera track the way an editor would: how loud, how bright, where the whips and the hard stops are. */

export const TRACK_RATE = 60;

export interface Cue { time: number; /** 0..1 */ strength: number }
export interface CameraCues {
  /** 0..1, how much air the move pushes. */
  energy: Float32Array;
  /** -1..1 */
  pan: Float32Array;
  /** 0..1 */
  shake: Float32Array;
  whips: Cue[];
  stops: Cue[];
}

/** Gaussian smoothing without delay. Edges repeat. */
export function blur(x: Float32Array, sigma: number): Float32Array {
  const reach = Math.ceil(sigma * 3), weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-(((i - reach) / sigma) ** 2) / 2));
  const total = weights.reduce((a, b) => a + b, 0), last = x.length - 1;
  return x.map((_, i) => weights.reduce((sum, w, k) => sum + w * x[clamp(i + k - reach, 0, last)], 0) / total);
}

/** Linear read at a time in seconds. */
export function read(x: Float32Array, time: number): number {
  if (!x.length) return 0;
  const p = clamp(time * TRACK_RATE, 0, x.length - 1), i = Math.floor(p), next = Math.min(i + 1, x.length - 1);
  return x[i] + (x[next] - x[i]) * (p - i);
}

/** Slow moves are nearly silent, a fast one is past half way, and a whip pan still has somewhere to go. */
export const loudness = (speed: number) => { const s = Math.max(0, speed) ** 1.6; return s / (s + 0.7); };

/** Local maxima above a floor, strongest first, never closer than `gap` seconds. */
export function peaks(x: Float32Array, floor: number, gap: number): number[] {
  const found: number[] = [];
  for (let i = 1; i < x.length - 1; i++) if (x[i] > floor && x[i] >= x[i - 1] && x[i] > x[i + 1]) found.push(i);
  found.sort((a, b) => x[b] - x[a]);
  const kept: number[] = [];
  for (const i of found) if (kept.every((k) => Math.abs(k - i) >= gap * TRACK_RATE)) kept.push(i);
  return kept.sort((a, b) => a - b);
}

const clean = (x: Float32Array) => x.map((v) => (Number.isFinite(v) ? v : 0));

export function readMotion(track: MotionTrack): CameraCues {
  const speed = blur(clean(track.speed).map(Math.abs), 2.2);
  const energy = new Float32Array(speed.length);
  // The ear stops hearing a steady wind, so a long even move settles down while every change stays audible.
  let used = 0;
  for (let i = 0; i < speed.length; i++) {
    const now = loudness(speed[i]);
    used += (now - used) / (0.8 * TRACK_RATE);
    energy[i] = clamp(now - 0.6 * used);
  }

  const accel = new Float32Array(speed.length), brake = new Float32Array(speed.length);
  for (let i = 1; i < speed.length - 1; i++) {
    const a = (speed[i + 1] - speed[i - 1]) * TRACK_RATE / 2;
    accel[i] = Math.max(0, a); brake[i] = Math.max(0, -a);
  }
  const around = (i: number, from: number, to: number, pick: (...v: number[]) => number) => {
    let v = speed[i];
    for (let k = Math.max(0, i + from); k <= Math.min(speed.length - 1, i + to); k++) v = pick(v, speed[k]);
    return v;
  };

  const whips = peaks(accel, 3.2, 0.3)
    .filter((i) => around(i, 0, 18, Math.max) > 0.55)
    .map((i) => ({ time: i / TRACK_RATE, strength: clamp(0.35 + (accel[i] - 3.2) / 14) }));
  const stops = peaks(brake, 3.2, 0.3).flatMap((i) => {
    const before = around(i, -24, 0, Math.max), after = around(i, 0, 18, Math.min);
    if (before < 0.55 || after > before * 0.25) return [];
    // The hit belongs where the camera comes to rest, not where it starts braking.
    let rest = i;
    while (rest < speed.length - 1 && speed[rest] > after + (before - after) * 0.15) rest++;
    return [{ time: rest / TRACK_RATE, strength: clamp(0.35 + (brake[i] - 3.2) / 14) }];
  });
  return {
    energy, whips, stops,
    pan: blur(clean(track.pan), 4).map((v) => 0.75 * Math.tanh(v * 1.4)),
    shake: blur(clean(track.shake), 2).map((v) => clamp(v)),
  };
}
