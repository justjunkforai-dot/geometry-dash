import type { SpokenWord } from '../types.ts';

/**
 * Finds every line and word of a script in somebody's own recording.
 *
 * The same lines are spoken by the built-in voice, whose word times are known. Both recordings are turned into a
 * description of their sounds, and the shortest path that bends one onto the other carries the times across.
 */
export interface Sound { pcm: Float32Array; rate: number }
export interface Reference extends Sound { text: string; words: SpokenWord[] }
export interface Found { text: string; /** Seconds in the recording. */ from: number; to: number; /** Relative to `from`. */ words: SpokenWord[]; /** 0..1, how well the line could be recognised. */ fit: number }

const RATE = 16000, N = 512, BANDS = 26, KEEP = 12;

function resampled({ pcm, rate }: Sound): Float32Array {
  if (rate === RATE) return pcm;
  const k = rate / RATE, out = new Float32Array(Math.floor(pcm.length / k));
  // Averaging over the step is filter enough for describing speech.
  for (let i = 0; i < out.length; i++) { const a = Math.floor(i * k), b = Math.min(pcm.length, Math.max(a + 1, Math.floor((i + 1) * k))); let s = 0; for (let j = a; j < b; j++) s += pcm[j]; out[i] = s / (b - a); }
  return out;
}

const COS = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)), SIN = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N)), HANN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
function fft(re: Float32Array, im: Float32Array) {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let size = 2; size <= N; size *= 2) for (let i = 0, half = size / 2, step = N / size; i < N; i += size) for (let j = 0; j < half; j++) {
    const c = COS[j * step], s = SIN[j * step], a = i + j, b = a + half, x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700), hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) => (hz(mel(90) + ((mel(7200) - mel(90)) * i) / (BANDS + 1)) * N) / RATE);

interface Shape { n: number; /** Timbre, loudness and how both are changing, per frame. */ v: Float32Array; size: number; quiet: Uint8Array; level: Float32Array }
/** What is heard at each moment, with the character of the voice and the room taken out. */
function shapeOf(x: Float32Array, hop: number): Shape {
  const n = Math.max(1, Math.floor((x.length - N) / hop) + 1), base = KEEP + 1, size = base * 2, c = new Float32Array(n * base), level = new Float32Array(n), re = new Float32Array(N), im = new Float32Array(N), bands = new Float32Array(BANDS);
  for (let t = 0; t < n; t++) {
    im.fill(0); let power = 0;
    for (let i = 0; i < N; i++) { const s = x[t * hop + i] ?? 0; power += s * s; re[i] = (s - 0.95 * (x[t * hop + i - 1] ?? 0)) * HANN[i]; }
    level[t] = 10 * Math.log10(power / N + 1e-10); fft(re, im);
    for (let b = 0; b < BANDS; b++) { let e = 0; for (let k = Math.ceil(EDGES[b]); k < EDGES[b + 2]; k++) e += (re[k] * re[k] + im[k] * im[k]) * (k < EDGES[b + 1] ? (k - EDGES[b]) / (EDGES[b + 1] - EDGES[b]) : (EDGES[b + 2] - k) / (EDGES[b + 2] - EDGES[b + 1])); bands[b] = Math.log(e + 1e-7); }
    for (let q = 0; q < KEEP; q++) { let s = 0; for (let b = 0; b < BANDS; b++) s += bands[b] * Math.cos((Math.PI * (q + 1) * (b + 0.5)) / BANDS); c[t * base + q] = s; }
    c[t * base + KEEP] = level[t];
  }
  // Quiet is measured against this recording's own floor and its own speech.
  const sorted = Float32Array.from(level).sort(), floor = sorted[Math.floor(n * 0.05)], loud = sorted[Math.floor(n * 0.9)], line = Math.min(floor + Math.max(6, (loud - floor) * 0.3), loud - 12), quiet = Uint8Array.from(level, (l) => (l < line ? 1 : 0)), v = new Float32Array(n * size);
  for (let q = 0; q < base; q++) {
    let m = 0, d = 0, k = 0; for (let t = 0; t < n; t++) if (!quiet[t]) { m += c[t * base + q]; k++; } m /= k || 1;
    for (let t = 0; t < n; t++) if (!quiet[t]) d += (c[t * base + q] - m) ** 2; d = Math.sqrt(d / (k || 1)) || 1;
    for (let t = 0; t < n; t++) v[t * size + q] = Math.max(-3, Math.min(3, (c[t * base + q] - m) / d));
    for (let t = 0; t < n; t++) v[t * size + base + q] = (v[Math.min(n - 1, t + 2) * size + q] - v[Math.max(0, t - 2) * size + q]) * 0.7;
  }
  return { n, v, size, quiet, level };
}

/** For each moment of the reference, the first and last moment of the recording that belongs to it, and how alike they sound. */
function bend(a: Shape, b: Shape): { first: Int32Array; last: Int32Array; cost: Float32Array } {
  const { n, size } = a, m = b.n, from = new Uint8Array(n * m), cost = new Float32Array(n), first = new Int32Array(n).fill(-1), last = new Int32Array(n).fill(-1);
  let row = new Float32Array(m), up = new Float32Array(m);
  const far = (i: number, j: number) => { if (a.quiet[i] && b.quiet[j]) return 0.15; let s = 0; for (let q = 0, x = i * size, y = j * size; q < size; q++) { const d = a.v[x + q] - b.v[y + q]; s += d * d; } return Math.max(0.05, Math.sqrt(s / size) - 0.3) + (a.quiet[i] !== b.quiet[j] ? 0.5 : 0); };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const d = far(i, j); let best = Infinity, w = 0;
      if (!i && !j) best = d;
      if (i && j && up[j - 1] + d * 1.3 < best) { best = up[j - 1] + d * 1.3; w = 0; }
      if (i && up[j] + d * 1.3 < best) { best = up[j] + d * 1.3; w = 1; }
      // People pause where they like. Waiting through silence costs next to nothing.
      const wait = b.quiet[j] ? 0.06 : d * 1.3; if (j && row[j - 1] + wait < best) { best = row[j - 1] + wait; w = 2; }
      row[j] = best; from[i * m + j] = w;
    }
    [row, up] = [up, row];
  }
  for (let i = n - 1, j = m - 1, k = 0; ;) {
    if (last[i] < 0) { last[i] = j; k = 0; cost[i] = Infinity; } first[i] = j; const d = far(i, j); if (d < cost[i]) cost[i] = d; k++;
    if (!i && !j) break; const w = !i ? 2 : !j ? 1 : from[i * m + j]; if (w !== 2) i--; if (w !== 1) j--;
  }
  return { first, last, cost };
}

const part = (s: Shape, a: number, b: number): Shape => ({ n: b - a, size: s.size, v: s.v.subarray(a * s.size, b * s.size), quiet: s.quiet.subarray(a, b), level: s.level.subarray(a, b) });
const GAP = 0.3, FINE = 160, MID = N / 2 / RATE;
/** Times of every line and word of `lines` in `voice`. The lines must come in the order they are spoken in. */
export function align(voice: Sound, lines: Reference[]): Found[] {
  if (!lines.length) return [];
  const x = resampled(voice), parts = lines.map((l) => resampled(l)), gap = Math.round(GAP * RATE), starts: number[] = []; let total = gap; for (const p of parts) { starts.push(total); total += p.length + gap; }
  const y = new Float32Array(total); parts.forEach((p, i) => y.set(p, starts[i]));
  // First the lines are found in the whole recording. A long one is looked at less closely, so that the table still fits in memory.
  const hop = FINE * Math.max(1, Math.ceil(Math.sqrt((x.length * y.length) / 60e6) / FINE)), b = shapeOf(x, FINE), a = shapeOf(y, FINE), rough = hop === FINE ? bend(a, b) : bend(shapeOf(y, hop), shapeOf(x, hop)), k = hop / FINE;
  const sec = (t: number) => (t * FINE) / RATE + MID, frame = (s: number, n = a.n) => Math.max(0, Math.min(n - 1, Math.round(((s - MID) * RATE) / FINE)));
  // The moment inside a word where the lips close is not a pause.
  const still = new Uint8Array(b.n), least = Math.round((0.07 * RATE) / FINE); for (let j = 0, q = 0; j <= b.n; j++) if (j === b.n || !b.quiet[j]) { if (j - q >= least) still.fill(1, q, j); q = j + 1; }
  const hears = (j: number) => j >= 0 && j < b.n && !still[j], reach = Math.round((0.42 * RATE) / FINE);
  /** From a place near the edge of a word to the edge itself: out of the word if it lies inside, towards it if it lies in the pause. */
  const begin = (j: number) => { let q = j; if (hears(q)) { while (hears(q - 1) && j - q < reach) q--; return hears(q - 1) ? j : q; } while (!hears(q) && q < b.n - 1) q++; return q; };
  const finish = (j: number) => { let q = j; if (hears(q)) { while (hears(q + 1) && q - j < reach) q++; return hears(q + 1) ? j : q; } while (!hears(q) && q > 0) q--; return q; };
  const calm = (p: number, q: number) => { let best = p; for (let j = p; j <= q; j++) if (b.level[j] < b.level[best]) best = j; return best; };
  const at = (n: number, s: number) => frame(starts[n] / RATE + s), coarse = (f: number, l: Int32Array) => Math.min(b.n - 1, l[Math.min(l.length - 1, Math.round(f / k))] * k);
  const spans = lines.map((l, n) => { const s = begin(coarse(at(n, l.words[0]?.at ?? 0), rough.last)), e = finish(coarse(at(n, l.words.at(-1)?.end ?? 0), rough.first)); return { s, e: Math.max(s + 1, e) }; });
  const end = voice.pcm.length / voice.rate;
  return lines.map((l, n) => {
    if (!l.words.length) return { text: l.text, from: 0, to: 0, words: [], fit: 0 };
    // Between two lines the cut goes through the quietest moment. Then each line is looked at again by itself.
    const { s, e } = spans[n], lo = n ? calm(Math.min(spans[n - 1].e, s), s) : 0, hi = n < lines.length - 1 ? calm(e, Math.max(e, spans[n + 1].s)) : b.n - 1, x0 = Math.max(lo, s - 8), x1 = Math.max(x0 + 2, Math.min(hi, e + 12) + 1), y0 = Math.max(0, at(n, l.words[0].at) - 6), y1 = Math.min(a.n, at(n, l.words[l.words.length - 1].end) + 7);
    const near = part(a, y0, y1), { first, last, cost } = bend(near, part(b, x0, x1)), mine = (t: number) => Math.max(0, Math.min(near.n - 1, at(n, t) - y0));
    const raw = l.words.map((w, i) => { const f = mine(w.at), g = Math.max(f, mine(w.end)), rest = i > 0 && w.at - l.words[i - 1].end > 0.07; let p = x0 + last[f], q = x0 + first[g]; if (!i || rest) p = begin(p); if (i === l.words.length - 1) q = finish(q); return { p, q: Math.max(p + 1, q) }; });
    const from = Math.max(n ? sec(lo) : 0, sec(raw[0].p) - 0.07), to = Math.min(end, n < lines.length - 1 ? sec(hi) : end, sec(raw[raw.length - 1].q) + 0.28), words: SpokenWord[] = []; let t = 0;
    for (const [i, r] of raw.entries()) { const start = Math.max(t, sec(r.p) - from), stop = Math.max(start + 0.04, Math.min(to, sec(r.q)) - from); words.push({ text: l.words[i].text, at: start, end: stop }); t = start + 0.02; }
    for (let i = 0; i < words.length - 1; i++) words[i].end = Math.max(words[i].at + 0.03, Math.min(words[i].end, words[i + 1].at));
    let sum = 0, c = 0; for (let f = 0; f < near.n; f++) if (!near.quiet[f]) { sum += cost[f]; c++; }
    return { text: l.text, from, to, words, fit: Math.max(0, Math.min(1, 1.3 - (c ? sum / c : 2))) };
  });
}

/** Lines that were probably left out or said in other words: they came out far shorter or longer than the pace of the reading allows. */
export function doubtful(found: Found[], lines: Reference[]): boolean[] {
  const long = (w: SpokenWord[]) => (w.length ? w[w.length - 1].end - w[0].at : 0), pace = found.map((f, i) => long(f.words) / Math.max(0.2, long(lines[i].words))), middle = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 1;
  const usual = found.length > 2 ? Math.min(1.8, Math.max(0.6, middle(pace))) : 1, fit = middle(found.map((f) => f.fit));
  return found.map((f, i) => !f.words.length || pace[i] / usual < 0.66 || pace[i] / usual > (found.length > 2 ? 1.6 : 2.4) || f.fit < Math.min(0.45, fit - 0.12));
}
