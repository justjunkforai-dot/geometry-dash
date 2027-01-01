import type { Channels } from './material.ts';

/** Look-ahead peak limiter on finished audio. Because it sees the whole signal, the ceiling is a guarantee. */

/** A little under -1 dBTP, because meters with longer filters than ours read slightly higher. */
export const CEILING = 10 ** (-1.2 / 20);

const TAPS = 12, PHASES = [0.25, 0.5, 0.75];
/** Windowed sinc readings between samples, where the real analogue peak may hide. */
const KERNELS = PHASES.map((phase) => Float32Array.from({ length: TAPS }, (_, k) => {
  const x = k - TAPS / 2 + 1 - phase, w = 0.5 + 0.5 * Math.cos(Math.PI * x / (TAPS / 2));
  return (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w;
}));

/** Largest level around sample i, including between it and the next one. */
function truePeak(x: Float32Array, i: number): number {
  let top = Math.abs(x[i]);
  for (const kernel of KERNELS) {
    let v = 0;
    for (let k = 0; k < TAPS; k++) v += (x[i + k - TAPS / 2 + 1] ?? 0) * kernel[k];
    top = Math.max(top, Math.abs(v));
  }
  return top;
}

export function truePeakOf(channels: readonly Float32Array[]): number {
  let top = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) if (Math.abs(c[i]) > top * 0.6) top = Math.max(top, truePeak(c, i));
  return top;
}

export function limit(channels: Channels | Float32Array[], sampleRate: number, ceiling: number, release = 0.15): void {
  const n = channels[0].length, look = Math.max(1, Math.round(sampleRate * 0.004));
  const need = new Float32Array(n).fill(1);
  let quiet = true;
  for (const c of channels) for (let i = 0; i < n; i++) {
    if (!Number.isFinite(c[i])) c[i] = 0;
    // The interpolated peak is never far above its neighbours, so quiet passages can skip the filter.
    if (Math.abs(c[i]) < ceiling * 0.5) continue;
    const top = truePeak(c, i);
    if (top > ceiling) { quiet = false; const g = ceiling / top; if (g < need[i]) need[i] = g; if (i + 1 < n && g < need[i + 1]) need[i + 1] = g; }
  }
  if (quiet) return;

  // Lowest gain within reach on both sides, then an exponential release, then an average no wider than the reach:
  // the result is smooth and never above what any peak needs.
  const low = slidingMin(need, look), back = Math.exp(-1 / (release * sampleRate));
  let g = 1;
  for (let i = 0; i < n; i++) low[i] = g = Math.min(low[i], 1 - (1 - g) * back);
  let sum = 0;
  const gain = new Float32Array(n), half = Math.floor(look / 2), width = half * 2 + 1;
  for (let k = -half; k <= half; k++) sum += low[Math.min(n - 1, Math.max(0, k))];
  for (let i = 0; i < n; i++) {
    gain[i] = sum / width;
    sum += low[Math.min(n - 1, i + half + 1)] - low[Math.max(0, i - half)];
  }
  for (const c of channels) for (let i = 0; i < n; i++) c[i] *= gain[i];
}

/** Minimum over [i - reach, i + reach] in linear time. */
export function slidingMin(x: Float32Array, reach: number): Float32Array {
  const n = x.length, out = new Float32Array(n), queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n + reach; i++) {
    if (i < n) { while (tail > head && x[queue[tail - 1]] >= x[i]) tail--; queue[tail++] = i; }
    const at = i - reach;
    if (at < 0) continue;
    while (queue[head] < at - reach) head++;
    out[at] = x[queue[head]];
  }
  return out;
}
