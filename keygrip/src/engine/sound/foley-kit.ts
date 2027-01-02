import { smooth } from '../math.ts';
import type { Channels } from './material.ts';
import { wander, type Random } from './random.ts';
import { addBurst, saw, silence } from './synth.ts';

/** Small tools that every made-up sound needs. */
export interface Ask { /** Seconds. */ d?: number; /** Which one of its kind: higher, heavier, faster. */ k?: number }
export type Make = (rate: number, rand: Random, o: Required<Ask>) => Channels;
export const mix = (a: number, b: number, k: number) => a + (b - a) * k, pick = (r: Random, a: number, b: number) => a + (b - a) * r(), oct = (r: Random, a: number, b: number) => a * (b / a) ** r(), ease = (d: number, rise = 0.25, fall = 0.4) => (t: number) => smooth(0, Math.min(rise, d / 3), t) * smooth(d, d - Math.min(fall, d / 3), t), die = (t: number, k: number) => Math.exp(-Math.max(0, t) / k), PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

/** A tone whose pitch and loudness are functions of time. `rich` 0 is a sine, 1 a saw behind a soft filter. */
export function voice(out: Channels, rate: number, o: { at?: number; d: number; f: (t: number) => number; gain: (t: number) => number; rich?: number; pan?: number; dark?: number }) {
  const from = Math.round((o.at ?? 0) * rate), n = Math.min(Math.ceil(o.d * rate), out[0].length - from), a = ((o.pan ?? 0) + 1) * Math.PI / 4, l = Math.cos(a), r = Math.sin(a); let ph = 0, lp = 0, f = 0, g = 0, cut = 0;
  for (let i = 0; i < n; i++) { if (i % 16 === 0) { const t = i / rate; f = o.f(t); g = o.gain(t); cut = 1 - Math.exp((-2 * Math.PI * Math.min(rate * 0.4, f * (o.dark ?? 4))) / rate); } const step = f / rate; ph = (ph + step) % 1; const s = Math.sin(ph * 2 * Math.PI), v = o.rich ? mix(s, saw(ph, step), o.rich) : s; lp += (v - lp) * cut; const y = (o.rich ? lp : v) * g; out[0][from + i] += y * l; out[1][from + i] += y * r; }
}
export function gale(out: Channels, rate: number, rand: Random, d: number, o: { low: number; high: number; gain: (t: number) => number; q?: number; speed?: number }) { for (const side of [0, 1]) { const k = rand() * 500, gust = (t: number) => smooth(0.15, 0.85, wander(t * (o.speed ?? 0.8), k)), one = silence(rate, d); addBurst(one, rate, { length: d, mode: 'band', q: o.q ?? 1.1, f: (t) => o.low * (o.high / o.low) ** gust(t), gain: (t) => o.gain(t) * (0.25 + gust(t) ** 1.4), width: 0.4 }, rand); for (let i = 0; i < one[0].length; i++) { out[side][i] += one[0][i] * 0.85; out[1 - side][i] += one[0][i] * 0.3; } } }
