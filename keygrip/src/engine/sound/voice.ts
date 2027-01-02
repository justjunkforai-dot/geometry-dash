import type { Channels } from './material.ts';

/** How far everything else steps back while someone speaks. */
export const UNDER_VOICE = { music: 0.3, effects: 0.5 };
export type Span = [from: number, to: number];

/** Level of a track that makes room for speech: straight lines between [second, level] points. Short gaps stay down, so music never pumps between words. */
export function duckPoints(spans: Span[], low: number, attack = 0.16, release = 0.55): [number, number][] {
  const merged: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { const last = merged[merged.length - 1]; if (last && a - last[1] < attack + release + 0.1) last[1] = Math.max(last[1], b); else merged.push([a, b]); }
  const out: [number, number][] = [];
  for (const [a, b] of merged) out.push([a - attack, 1], [a, low], [b, low], [b + release, 1]);
  return out.length ? out : [[0, 1]];
}
export function levelAt(points: [number, number][], t: number): number {
  let i = points.findIndex((p) => p[0] > t);
  if (i === 0) return points[0][1]; if (i < 0) return points[points.length - 1][1];
  const [a, b] = [points[i - 1], points[i]]; return a[1] + ((b[1] - a[1]) * (t - a[0])) / Math.max(1e-6, b[0] - a[0]);
}
/** Puts the same curve on a live gain. `now` is the film time at context time `when`. */
export function automate(gain: AudioParam, points: [number, number][], now: number, when: number) {
  gain.setValueAtTime(levelAt(points, now), when);
  for (const [t, v] of points) if (t > now) gain.linearRampToValueAtTime(v, when + t - now);
}

/** Turns the room down between words, for recordings made at a kitchen table. Nothing is touched where the room is as loud as the voice. */
export function hushed(pcm: Float32Array<ArrayBuffer>, rate: number): Float32Array<ArrayBuffer> {
  const hop = Math.round(rate * 0.01), n = Math.ceil(pcm.length / hop), db = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, k = 0; for (let j = i * hop; j < Math.min(pcm.length, (i + 1) * hop); j++, k++) s += pcm[j] ** 2; db[i] = 10 * Math.log10(s / Math.max(1, k) + 1e-10); }
  const sorted = Float32Array.from(db).sort(), floor = sorted[Math.floor(n * 0.1)], voice = sorted[Math.floor(n * 0.85)]; if (voice - floor < 14) return pcm;
  const line = floor + Math.min(10, (voice - floor) * 0.35), want = Float32Array.from(db, (_, i) => { for (let k = Math.max(0, i - 8); k <= Math.min(n - 1, i + 4); k++) if (db[k] > line) return 1; return 0.14; }), out = new Float32Array(pcm.length); let g = want[0];
  for (let i = 0; i < pcm.length; i++) { const w = want[Math.floor(i / hop)]; g += (w - g) * (w > g ? 1 / (rate * 0.004) : 1 / (rate * 0.05)); out[i] = pcm[i] * g; }
  return out;
}

/** A voice as it comes from the model is clean but thin and uneven. This is the strip a studio would put it through. */
export async function polish(mono: Float32Array<ArrayBuffer>, rate: number): Promise<AudioBuffer> {
  const RATE = 48000, ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil((mono.length / rate) * RATE)), RATE), src = ctx.createBufferSource(), raw = ctx.createBuffer(1, Math.max(1, mono.length), rate);
  raw.copyToChannel(mono, 0); src.buffer = raw;
  const filter = (type: BiquadFilterType, f: number, gain = 0, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.gain.value = gain; n.Q.value = q; return n; };
  const press = ctx.createDynamicsCompressor(); press.threshold.value = -26; press.ratio.value = 3; press.knee.value = 12; press.attack.value = 0.006; press.release.value = 0.16;
  const chain: AudioNode[] = [src, filter('highpass', 70), filter('peaking', 140, 1.5, 0.9), filter('peaking', 380, -2, 1), filter('peaking', 3600, 2, 0.8), filter('highshelf', 8500, 2), press, ctx.destination];
  chain.reduce((a, b) => a.connect(b)); src.start();
  const out = await ctx.startRendering(), d = out.getChannelData(0), loud = spokenLevel(d, RATE), gain = loud > 1e-5 ? Math.min(12, 10 ** (-19 / 20) / loud) : 1;
  // Peaks bend instead of clipping; only the odd plosive reaches this far.
  for (let i = 0; i < d.length; i++) { const x = d[i] * gain, a = Math.abs(x); d[i] = a < 0.6 ? x : Math.sign(x) * (0.6 + 0.34 * Math.tanh((a - 0.6) / 0.34)); }
  return out;
}
/** RMS of the parts where someone is actually speaking. */
function spokenLevel(d: Float32Array, rate: number): number {
  const hop = Math.round(rate * 0.05), e: number[] = [];
  for (let i = 0; i + hop <= d.length; i += hop) { let s = 0; for (let k = 0; k < hop; k++) s += d[i + k] ** 2; e.push(s / hop); }
  const top = Math.max(1e-12, ...e), live = e.filter((v) => v > top * 0.01);
  return Math.sqrt(live.reduce((a, b) => a + b, 0) / Math.max(1, live.length));
}

/** Integrated loudness in LUFS after ITU-R BS.1770, for 48 kHz audio. */
export function loudness(channels: readonly Float32Array[], rate = 48000): number {
  const block = Math.round(rate * 0.4), hop = Math.round(rate * 0.1), n = channels[0].length, power = new Float64Array(Math.max(0, Math.floor((n - block) / hop) + 1));
  if (!power.length) return -Infinity;
  for (const c of channels) {
    // The two K-weighting filters: the lift of a head, then the ear's indifference to rumble.
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0; const acc = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const x = c[i], y = 1.53512485958697 * x + a1; a1 = -2.69169618940638 * x + 1.69065929318241 * y + a2; a2 = 1.19839281085285 * x - 0.73248077421585 * y;
      const z = y + b1; b1 = -2 * y + 1.99004745483398 * z + b2; b2 = y - 0.99007225036621 * z;
      acc[i + 1] = acc[i] + z * z;
    }
    for (let k = 0; k < power.length; k++) power[k] += (acc[k * hop + block] - acc[k * hop]) / block;
  }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p), mean = (floor: number) => { let s = 0, m = 0; for (const p of power) if (p > 0 && lufs(p) > floor) { s += p; m++; } return m ? s / m : 0; };
  const first = mean(-70); return first ? lufs(mean(lufs(first) - 10) || first) : -Infinity;
}
/** Brings a finished mix to the level the platforms play at, so they leave it alone. */
export const TARGET = -14;
export function master(channels: Channels | Float32Array[], rate: number, limit: () => void) {
  for (let pass = 0; pass < 2; pass++) {
    const now = loudness(channels, rate); if (!Number.isFinite(now) || Math.abs(now - TARGET) < 0.3) break;
    const g = 10 ** (Math.min(10, TARGET - now) / 20); for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
    limit();
  }
}
