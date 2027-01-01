import type { SpeedId } from '../types.ts';
import { clamp, lerp, smooth } from '../math.ts';

export interface Speed { id: SpeedId; label: string; hint: string }
export const SPEEDS: Speed[] = [
  { id: 'ease', label: 'Smooth', hint: 'Eases in and out' },
  { id: 'linear', label: 'Constant', hint: 'Same pace throughout' },
  { id: 'ramp-in', label: 'Speed up', hint: 'Starts slow, ends fast' },
  { id: 'ramp-out', label: 'Slow down', hint: 'Starts fast, settles' },
  { id: 'snap', label: 'Snap', hint: 'Holds, whips, holds' },
  { id: 'slow-fast-slow', label: 'Burst', hint: 'Rushes through the middle' },
  { id: 'fast-slow-fast', label: 'Bullet', hint: 'Nearly stops in the middle' },
  { id: 'bounce', label: 'There and back', hint: 'Returns to the start, so it loops' },
  { id: 'custom', label: 'Custom', hint: 'Draw your own curve' },
];

/** Monotone cubic through the user's points: no overshoot, no wobble between handles. */
export function curveAt(points: [number, number][], x: number): number {
  const p = points.length > 1 ? points : ([[0, 0], [1, 1]] as [number, number][]), n = p.length;
  if (x <= p[0][0]) return p[0][1];
  if (x >= p[n - 1][0]) return p[n - 1][1];
  let i = 0; while (i < n - 2 && x > p[i + 1][0]) i++;
  const slope = (k: number) => (p[k + 1][1] - p[k][1]) / Math.max(1e-5, p[k + 1][0] - p[k][0]);
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === n - 1) return slope(n - 2);
    const a = slope(k - 1), b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = Math.max(1e-5, p[i + 1][0] - p[i][0]), t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * tangent(i) + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * tangent(i + 1);
}

/** Maps shot time 0..1 to travel 0..1. */
export function speedAt(id: SpeedId, t: number, curve: [number, number][] = []): number {
  t = clamp(t);
  switch (id) {
    case 'linear': return t;
    case 'ease': { const s = t * t * t * (t * (t * 6 - 15) + 10); return lerp(s, 0.5 - Math.cos(Math.PI * t) / 2, 0.5); }
    case 'ramp-in': return 0.18 * t + 0.82 * Math.pow(t, 3.4);
    case 'ramp-out': return 1 - (0.1 * (1 - t) + 0.9 * Math.pow(1 - t, 3.2));
    case 'snap': { const k = clamp((t - 0.34) / 0.2), e = k < 1 ? 1 - Math.pow(1 - k, 3) * Math.cos(k * 1.2) : 1; return 0.04 * t + 0.92 * (k > 0 ? e * smooth(0, 0.25, k) : 0) + 0.04 * smooth(0.5, 1, t); }
    case 'slow-fast-slow': { const s = 1 / (1 + Math.exp(-15 * (t - 0.5))), a = 1 / (1 + Math.exp(7.5)); return 0.12 * t + 0.88 * ((s - a) / (1 - 2 * a)); }
    case 'fast-slow-fast': { const v = 2 * t - 1; return 0.5 + 0.5 * (0.1 * v + 0.9 * Math.sign(v) * Math.pow(Math.abs(v), 2.7)); }
    case 'bounce': return 0.5 - Math.cos(Math.PI * 2 * t) / 2;
    case 'custom': return curveAt(curve, t);
  }
}
