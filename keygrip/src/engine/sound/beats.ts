import { clamp } from '../math.ts';

/**
 * Finds the beat of a piece of music: onset strength from a spectrum, tempo from how well the onsets repeat, then the
 * best-fitting chain of beats through the whole piece (after Ellis, "Beat tracking by dynamic programming", 2007).
 */

const WINDOW = 512, RATE = 200;
/** Frames per beat at 200 and at 60 BPM. */
const SHORTEST = RATE * 60 / 200, LONGEST = RATE * 60 / 60;
/** An onset shows before the window is centred on it. Measured on clicks. */
const EARLY = 0.0055;

export interface Beats { bpm: number; beats: number[]; bars: number[]; confidence: number }
/** The part of AudioBuffer this needs, so it can run on plain arrays too. */
export interface Recording { readonly sampleRate: number; readonly length: number; readonly numberOfChannels: number; getChannelData(c: number): Float32Array }

const NONE: Beats = { bpm: 0, beats: [], bars: [], confidence: 0 };

/** In-place radix-2 FFT with precomputed twiddles. */
function fft(n: number): (re: Float32Array, im: Float32Array) => void {
  const cos = Float32Array.from({ length: n / 2 }, (_, i) => Math.cos(2 * Math.PI * i / n));
  const sin = Float32Array.from({ length: n / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / n));
  const bits = Math.log2(n), order = Uint16Array.from({ length: n }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = order[i]; if (j > i) { const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let start = 0; start < n; start += size) for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half, c = cos[k * step], s = sin[k * step];
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  };
}

/**
 * How much new sound arrives at each moment, 200 values per second. `all` is compressed the way hearing is, so quiet
 * instruments help to find the grid; `hit` and `bass` are plain loudness, to tell a drum from a hi-hat.
 */
function onsets(audio: Recording): { all: Float32Array; hit: Float32Array; bass: Float32Array } {
  // A lower rate loses nothing that matters here and makes each step four times cheaper.
  const skip = Math.max(1, Math.round(audio.sampleRate / 22050)), rate = audio.sampleRate / skip, n = Math.floor(audio.length / skip);
  const mono = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const x = audio.getChannelData(c);
    for (let i = 0; i < n; i++) { let sum = 0; for (let k = 0; k < skip; k++) sum += x[i * skip + k]; mono[i] += sum; }
  }
  const size = WINDOW, hann = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const transform = fft(size), re = new Float32Array(size), im = new Float32Array(size);
  const edges = [0, 110, 220, 440, 880, 1760, 3520, 7040, 11025].map((f) => Math.min(size / 2, Math.round(f / rate * size)));
  const frames = Math.ceil(n / rate * RATE), bands = edges.length - 1, before = new Float32Array(bands), was = new Float32Array(bands);
  const all = new Float32Array(frames), hit = new Float32Array(frames), bass = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    const first = Math.round(t / RATE * rate) - size / 2;
    // Music that is cut off mid-note would look like a hit.
    if (first + size > n) break;
    for (let i = 0; i < size; i++) { re[i] = (mono[first + i] ?? 0) * hann[i]; im[i] = 0; }
    transform(re, im);
    for (let b = 0; b < bands; b++) {
      let power = 0;
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) power += re[k] * re[k] + im[k] * im[k];
      const plain = Math.sqrt(power) / size, level = Math.log1p(plain * 200), rise = Math.max(0, plain - was[b]);
      all[t] += Math.max(0, level - before[b]);
      hit[t] += rise;
      if (b < 2) bass[t] += rise;
      before[b] = level; was[b] = plain;
    }
  }
  return { all, hit, bass };
}

/** Removes the slow trend, smooths to about 20 ms and brings the curve to unit deviation. */
function shape(x: Float32Array): Float32Array {
  const n = x.length, half = Math.round(RATE * 0.25), sums = new Float64Array(n + 1), out = new Float32Array(n);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + x[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
    const local = ((x[i - 2] ?? 0) + 2 * (x[i - 1] ?? 0) + 3 * x[i] + 2 * (x[i + 1] ?? 0) + (x[i + 2] ?? 0)) / 9;
    out[i] = Math.max(0, local - (sums[b] - sums[a]) / (b - a));
  }
  let power = 0;
  for (const v of out) power += v * v;
  const gain = 1 / (Math.sqrt(power / Math.max(1, n)) || 1);
  return out.map((v) => v * gain);
}

/** Frames between beats, and how regular the piece is (0..1). */
function tempo(x: Float32Array): { period: number; strength: number } {
  const n = x.length, longest = Math.min(n - 1, Math.ceil(LONGEST * 4) + 2);
  const repeat = new Float32Array(longest + 1);
  for (let lag = 0; lag <= longest; lag++) { let sum = 0; for (let i = lag; i < n; i++) sum += x[i] * x[i - lag]; repeat[lag] = sum / (n - lag); }
  const at = (lag: number) => { const i = Math.floor(lag); return i + 1 > longest ? 0 : repeat[i] + (repeat[i + 1] - repeat[i]) * (lag - i); };
  const best = (lag: number, slack: number) => { let top = 0; for (let d = -slack; d <= slack; d++) top = Math.max(top, at(lag + d)); return top; };
  let period = 0, top = 0;
  for (let lag = SHORTEST; lag <= LONGEST; lag += 0.25) {
    // A true beat also repeats at two, three and four times its length.
    const comb = at(lag) + 0.5 * best(lag * 2, 1) + 0.33 * best(lag * 3, 1) + 0.25 * best(lag * 4, 2);
    const taste = Math.exp(-0.5 * (Math.log2(RATE * 60 / lag / 120) / 1.1) ** 2);
    if (comb * taste > top) { top = comb * taste; period = lag; }
  }
  if (!period) return { period: 0, strength: 0 };
  return { period, strength: Math.min(1, best(period, 1) / (repeat[0] || 1)) };
}

/** The exact period, measured over ever longer stretches so that a small error has room to show. */
function sharpen(x: Float32Array, period: number): number {
  for (let beats = 2; beats <= 32 && beats * period < x.length * 0.6; beats *= 2) {
    let top = 0, lag = beats * period;
    const middle = Math.round(lag), slack = Math.max(2, Math.round(period * 0.04));
    const at = (d: number) => { let sum = 0; for (let i = middle + d; i < x.length; i++) sum += x[i] * x[i - middle - d]; return sum / (x.length - middle - d); };
    for (let d = -slack; d <= slack; d++) { const v = at(d); if (v > top) { top = v; const a = at(d - 1), c = at(d + 1), bend = a - 2 * v + c; lag = middle + d + (bend < 0 ? 0.5 * (a - c) / bend : 0); } }
    period = lag / beats;
  }
  return period;
}

function chain(x: Float32Array, period: number): number[] {
  const n = x.length, score = new Float32Array(n), from = new Int32Array(n).fill(-1);
  const near = Math.round(period * 0.5), far = Math.round(period * 2), cost = Float32Array.from({ length: far + 1 }, (_, lag) => (lag ? 90 * Math.log(lag / period) ** 2 : 0));
  for (let i = 0; i < n; i++) {
    let top = 0, prev = -1;
    for (let lag = near; lag <= far && lag <= i; lag++) { const s = score[i - lag] - cost[lag]; if (s > top) { top = s; prev = i - lag; } }
    score[i] = x[i] + top; from[i] = prev;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - Math.ceil(period)); i < n; i++) if (score[i] > score[end]) end = i;
  const beats: number[] = [];
  for (let i = end; i >= 0; i = from[i]) beats.push(i);
  return beats.reverse();
}

/** Peak position between frames, looking a little to each side of where the chain put the beat. */
function refine(x: Float32Array, i: number): number {
  let p = i;
  for (let k = Math.max(1, i - 4); k <= Math.min(x.length - 2, i + 4); k++) if (x[k] > x[p]) p = k;
  const a = x[p - 1] ?? 0, b = x[p], c = x[p + 1] ?? 0, bend = a - 2 * b + c;
  return b <= 0 ? i : p + (bend < 0 ? 0.5 * (a - c) / bend : 0);
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

export function detectBeats(buffer: Recording): Beats {
  if (buffer.length < buffer.sampleRate) return NONE;
  const raw = onsets(buffer), x = shape(raw.all), hit = shape(raw.hit), bass = shape(raw.bass), { period: guess, strength } = tempo(x);
  if (!guess || strength < 0.02) return NONE;

  const near = (v: Float32Array, f: number, reach = 3) => { let top = 0; for (let i = Math.round(f) - reach; i <= Math.round(f) + reach; i++) top = Math.max(top, v[i] ?? 0); return top; };
  const strong = (at: number[]) => mean(at.map((f) => near(hit, f)));
  // The same rhythm fits at half and at double speed. People tap where the drums are: take every other beat when the
  // ones between are only hi-hats, and go twice as fast when the gaps hold beats just as strong.
  let period = guess, line = chain(x, period);
  const [even, odd] = [0, 1].map((p) => strong(line.filter((_, i) => i % 2 === p)));
  // Past 150 an even pulse is more often eighth notes than a beat, and below 72 hardly anyone taps.
  const weak = Math.min(even, odd) / Math.max(even, odd), fast = period < RATE * 60 / 150, slow = period > RATE * 60 / 72;
  if (period * 2 <= RATE * 60 / 69 && weak < (fast ? 0.5 : 0.3)) line = chain(x, period *= 2);
  else if (period / 2 >= SHORTEST && strong(line.slice(1).map((f, i) => (f + line[i]) / 2)) > (slow ? 0.2 : 0.6) * strong(line)) line = chain(x, period /= 2);
  period = sharpen(x, period);
  line = chain(x, period);

  const frames = line.map((i) => refine(x, i));
  // Leading and trailing beats laid over silence are guesses, not beats.
  const floor = 0.2 * strong(frames);
  while (frames.length && near(hit, frames[0]) < floor) frames.shift();
  while (frames.length && near(hit, frames[frames.length - 1]) < floor) frames.pop();
  if (frames.length < 4) return NONE;

  // Slope of a straight line through all beats; far more exact than any single gap.
  const middle = (frames.length - 1) / 2, centre = mean(frames);
  let over = 0, under = 0;
  frames.forEach((f, i) => { over += (i - middle) * (f - centre); under += (i - middle) ** 2; });
  const slope = over / under, bpm = 60 * RATE / (Math.abs(slope / period - 1) < 0.004 ? slope : period);

  const weight = (f: number) => 2 * near(bass, f) + near(hit, f);
  const phases = [0, 1, 2, 3].map((p) => mean(frames.filter((_, i) => i % 4 === p).map(weight)));
  const first = phases.indexOf(Math.max(...phases));

  const beats = frames.map((f) => Math.max(0, f / RATE + EARLY)), loud = mean(frames.map((f) => near(x, f, 1)));
  const contrast = clamp((loud / (loud + 2 * mean([...x])) - 0.35) / 0.5);
  return { bpm, beats, bars: beats.filter((_, i) => i % 4 === first), confidence: clamp(Math.sqrt(strength) * contrast) };
}
