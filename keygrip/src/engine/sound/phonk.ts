import { breathe } from '../export/breathe.ts';
import { clamp, smooth } from '../math.ts';
import type { Channels } from './material.ts';
import { random, seedFor } from './random.ts';
import type { Random } from './random.ts';
import { BELL, addBurst, addDrop, addGrain, hertz, saturate, saw, silence, taper } from './synth.ts';

/**
 * Two dance pieces that follow a story. Everything here is plain arithmetic: tape stops, pumping and clipping need the
 * finished samples, and the same seed gives the same record in every browser.
 */

/** tense drives but leaves room for voices, hush is silence, drop is full force, tender is the same tune on soft keys. */
export type Mood = 'tense' | 'hush' | 'drop' | 'tender';
/** From `at` seconds on the music is in this mood, until the next cue. Before the first cue it is tense. */
export interface Cue { at: number; mood: Mood }

/* ---- the plan ---- */

/** A stretch of the piece in one mood. Its beat starts on its first sample. */
export interface Part {
  from: number; to: number; mood: Mood;
  /** Bars that begin in it. */
  bars: number;
  /** The bar that shifts up a gear. */
  lift: number;
  /** The gear it starts in: 0, or 1 when the piece has been here before. */
  gear: number;
  /** Seconds from its start to the last chord, or null when something follows. */
  end: number | null;
  next: Mood | null;
  /** Written to somebody else's clock, so a voice is likely and the end may cut through a bar. */
  cued: boolean;
}

/** A tape needs this long to come to rest. Half of it lies before the cue. */
const BRAKE = 0.22, OVER = 0.09;

/** The last part keeps its last chord on a downbeat with time to ring. */
function closing(from: number, to: number, mood: Mood, bar: number, ring: number): Pick<Part, 'bars' | 'end'> {
  const length = to - from;
  if (mood === 'hush') return { bars: 0, end: null };
  let bars = length < bar + 1 ? 0 : Math.max(1, Math.floor((length - ring) / bar + 1e-6));
  // The quiet ending always says its whole sentence.
  if (mood === 'tender' && bars > 2) bars -= bars % 2;
  return { bars, end: bars * bar };
}

export function plan(duration: number, bar: number, ring: number, cues?: readonly Cue[]): Part[] {
  const known = (cues ?? []).filter((c) => Number.isFinite(c.at) && c.at < duration).map((c) => ({ at: Math.max(0, c.at), mood: c.mood })).sort((a, b) => a.at - b.at).filter((c, i, all) => !all[i + 1] || all[i + 1].at - c.at > 1e-3);
  if (known.length) {
    const marks = known[0].at > 0 ? [{ at: 0, mood: 'tense' as Mood }, ...known] : known, parts: Part[] = [];
    marks.forEach(({ at, mood }, i) => {
      const until = marks[i + 1]?.at ?? duration, next = marks[i + 1]?.mood ?? null;
      const from = mood === 'hush' && parts.length && parts[parts.length - 1].mood !== 'hush' ? Math.min(until, at + OVER) : at, to = next === 'hush' && mood !== 'hush' ? Math.min(duration, until + OVER) : until;
      const bars = Math.ceil((to - at) / bar - 0.1), half = bars >= 8 ? 4 * Math.round(bars / 8) : bars >= 4 ? 2 * Math.round(bars / 4 + 0.01) : Infinity;
      parts.push({ from, to, mood, bars, lift: mood === 'drop' ? half : Infinity, gear: 0, end: null, next, cued: true, ...(next ? {} : closing(from, to, mood, bar, ring)) });
    });
    return parts;
  }
  // On its own: a taste, the drop, a breath, the drop again and bigger. Long films go round more than once.
  const total = closing(0, duration, 'drop', bar, ring).bars, parts: Part[] = [];
  const add = (mood: Mood, bars: number, lift: number, gear: number) => { if (bars <= 0) return; const from = parts.length ? parts[parts.length - 1].to : 0; if (parts.length) parts[parts.length - 1].next = mood; parts.push({ from, to: from + bars * bar, mood, bars, lift, gear, end: null, next: null, cued: false }); };
  if (total < 6) add('drop', Math.max(total, 1), total >= 4 ? 2 : Infinity, 0);
  else {
    const last = total >= 20 ? 8 : 4, rest = total >= 28 ? 4 : total >= 10 ? 2 : 1;
    let body = Math.max(0, 4 * Math.floor((total - last - rest - 2) / 4)), spare = total - last - rest - body;
    add('tense', Math.min(4, spare), Infinity, 0); spare -= Math.min(4, spare);
    while (body > 20) { add('drop', 16, 8, 0); add('tender', 4, Infinity, 0); body -= 20; }
    add('drop', body, body >= 8 ? 4 * Math.round(body / 8) : 2, 0);
    add('tender', rest + spare, Infinity, 0);
    add('drop', last, last / 2, 1);
  }
  const final = parts[parts.length - 1];
  final.end = total ? final.bars * bar : 0; final.to = duration; if (!total) final.bars = 0;
  return parts;
}

/* ---- instruments ---- */

const drop = (t: number, decay: number) => Math.exp(-t / decay);

/** Brings a sound to full scale, so that the numbers in the arrangement are loudness and nothing else. */
function level(out: Channels, peak = 1): Channels {
  let top = 1e-9;
  for (const c of out) for (const v of c) top = Math.max(top, Math.abs(v));
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= peak / top;
  return out;
}
const backwards = (x: Channels): Channels => [x[0].slice().reverse(), x[1].slice().reverse()];
/** One ear hears it a moment later, which makes a mono sound as wide as the room. */
function wide(x: Channels, rate: number, late = 0.013): Channels {
  const n = x[0].length, lag = Math.round(late * rate), right = new Float32Array(n + lag), left = new Float32Array(n + lag);
  left.set(x[0]); right.set(x[1], lag);
  return [left, right];
}

/**
 * Clipped bass in two layers: a sine for those who have a subwoofer, and the same note as a growl from 95 Hz up, where a
 * phone can play it and the ear fills in the rest.
 */
function growl(rate: number, o: { f: number; from?: number; length: number; decay: number; drive: number; grit: number; punch?: number; glide?: number; /** Seconds to fade in, for a bass that is played with a fingertip. */ ease?: number }): Channels {
  const out = silence(rate, o.length), ease = o.ease ?? 0.0012, loose = Math.max(0.014, ease * 2), n = out[0].length, bend = Math.log2((o.from ?? o.f) / o.f), glide = o.glide ?? 0.045, floor = 1 - Math.exp(-2 * Math.PI * 95 / rate), roof = 1 - Math.exp(-2 * Math.PI * 1900 / rate);
  for (let i = 0, phase = 0, a = 0, b = 0, c = 0; i < n; i++) {
    const t = i / rate, fade = smooth(0, ease, t) * Math.min(1, (n - 1 - i) / (loose * rate)), step = o.f * 2 ** (bend * drop(t, glide)) * (1 + (o.punch ?? 0) * drop(t, 0.011)) / rate;
    phase += step;
    // The second partial makes the clipping lopsided, which fills in the even overtones.
    const fall = drop(t, o.decay), x = fall * (Math.sin(2 * Math.PI * phase) + 0.3 * Math.sin(4 * Math.PI * phase + 0.7)), y = Math.tanh(o.drive * x);
    const buzz = Math.tanh(1.5 * o.drive * fall * (0.7 * saw(phase % 1, step) + 0.3 * y));
    a += (buzz - a) * floor; b += (a - b) * floor; c += (buzz - b - c) * roof;
    out[0][i] = out[1][i] = (0.62 * y + o.grit * c) * fade;
  }
  return level(out);
}

/** The knock on top of the bass: a short fall in pitch and a click, clipped hard. */
function knock(rate: number, rand: Random, o: { from: number; to: number; bend: number; decay: number; snap: number; drive: number }): Channels {
  const out = silence(rate, o.decay * 5);
  addDrop(out, rate, { from: o.from, to: o.to, bend: o.bend, attack: 0.0006, decay: o.decay, amp: 1 });
  addBurst(out, rate, { length: 0.02, mode: 'band', q: 0.8, f: () => 3100, gain: (t) => o.snap * drop(t, 0.004), width: 0.1 }, rand);
  return level(taper(saturate(out, o.drive), rate, 0.03));
}
/** Hands and a snare as one hit: tcha. */
function slap(rate: number, rand: Random, o: { tail: number; body: number; f: number }): Channels {
  const out = silence(rate, 0.45);
  for (const [at, amp] of [[0, 0.75], [0.009, 0.55], [0.019, 1]]) addBurst(out, rate, { at, length: 0.4, mode: 'band', q: 0.9, f: (t) => o.f * (1 + 0.5 * drop(t, 0.02)), gain: (t) => amp * Math.min(1, t / 0.0005) * drop(t, at > 0.015 ? o.tail : 0.005), width: 0.8 }, rand);
  addDrop(out, rate, { from: 360, to: 196, bend: 0.01, attack: 0.0006, decay: 0.045, amp: o.body });
  return level(taper(saturate(out, 2.4), rate, 0.1));
}
/** Metal that stays out of the top octave, where small speakers only hiss. */
function tick(rate: number, rand: Random, decay: number, f = 7600): Channels {
  const out = silence(rate, decay * 6);
  addBurst(out, rate, { length: decay * 6, mode: 'band', q: 1.1, f: () => f, gain: (t) => Math.min(1, t / 0.0006) * drop(t, decay), width: 0.6 }, rand);
  return level(taper(out, rate, decay));
}
/** A hand on a skin. */
function conga(rate: number, rand: Random, f: number, decay: number): Channels {
  const out = silence(rate, decay * 6);
  addDrop(out, rate, { from: f * 1.35, to: f, bend: 0.014, attack: 0.0008, decay, amp: 1 });
  addDrop(out, rate, { from: f * 2.4, to: f * 2.1, bend: 0.01, attack: 0.0008, decay: decay * 0.3, amp: 0.35 });
  addBurst(out, rate, { length: 0.03, mode: 'band', q: 0.9, f: () => 2300, gain: (t) => 1.3 * drop(t, 0.006), width: 0.3 }, rand);
  return level(taper(saturate(out, 1.5), rate, 0.04));
}
/** The big one: the floor gives way, and lands on the key note instead of anywhere. */
function blast(rate: number, rand: Random, note: number): Channels {
  const out = silence(rate, 1.8);
  addBurst(out, rate, { length: 1.1, mode: 'low', f: (t) => 300 + 3400 * drop(t, 0.06), gain: (t) => 1.5 * Math.min(1, t / 0.0008) * drop(t, 0.14), width: 0.7 }, rand);
  addDrop(out, rate, { from: hertz(note) * 3.5, to: hertz(note), bend: 0.07, attack: 0.001, decay: 0.3, amp: 0.8 });
  return level(taper(saturate(out, 1.8), rate, 0.3));
}
const crash = (rate: number, rand: Random): Channels => {
  const out = silence(rate, 2.4);
  addBurst(out, rate, { length: 2.4, mode: 'band', q: 0.5, f: (t) => 4200 + 2600 * drop(t, 0.3), gain: (t) => Math.min(1, t / 0.001) * (0.6 * drop(t, 0.09) + 0.4 * drop(t, 0.55)), width: 1 }, rand);
  return level(taper(out, rate, 0.3));
};

/** The cowbell of the old drum machine: two square waves a flat fifth of 540 to 800 Hz apart, squeezed through a narrow band and crushed. */
function cowbell(rate: number, o: { f: number; ring: number; drive: number }): Channels {
  const out = silence(rate, o.ring * 5), n = out[0].length;
  for (let c = 0; c < 2; c++) {
    const lean = c ? 1.0016 : 0.9984, one = o.f * lean / rate, two = o.f * (800 / 540) / lean / rate, g = Math.tan(Math.PI * clamp(o.f * 2, 800, 2200) / rate), k = 1.15, a1 = 1 / (1 + g * (g + k));
    for (let i = 0, p = 0.1, q = 0.4, s1 = 0, s2 = 0; i < n; i++) {
      const t = i / rate, square = (x: number, step: number) => saw(x, step) - saw((x + 0.5) % 1, step);
      const x = 0.75 * square(p, one) + 0.3 * square(q, two), v3 = x - s2, v1 = a1 * s1 + g * a1 * v3, v2 = s2 + g * v1;
      s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; p = (p + one) % 1; q = (q + two) % 1;
      out[c][i] = Math.tanh(o.drive * (v1 * k + 0.35 * v2) * Math.min(1, t / 0.0007) * (0.55 * drop(t, 0.02) + 0.45 * drop(t, o.ring)));
    }
  }
  return level(taper(out, rate, o.ring));
}

/** Resonances of a throat: frequency, width and strength. */
type Vowel = readonly (readonly [number, number, number])[];
const AH: Vowel = [[820, 120, 1], [1260, 140, 1], [2750, 220, 0.7], [3600, 280, 0.4]], EH: Vowel = [[590, 100, 1], [1880, 160, 1], [2620, 210, 0.75], [3650, 280, 0.4]];
const OH: Vowel = [[500, 100, 1], [920, 120, 0.9], [2650, 210, 0.4], [3500, 280, 0.2]], OO: Vowel = [[370, 90, 1], [760, 120, 0.5], [2500, 210, 0.15], [3400, 280, 0.08]];

/** A voice cut out of a song that never was: two saws per ear in a throat that moves from vowel to vowel. */
function sung(rate: number, rand: Random, o: { f: number; from?: number; length: number; path: readonly [Vowel, Vowel, Vowel]; size?: number; air?: number; sway?: number }): Channels {
  const out = silence(rate, o.length), n = out[0].length, size = o.size ?? 1, bend = Math.log2((o.from ?? o.f * 0.94) / o.f), start = [rand(), rand(), rand()];
  for (let c = 0; c < 2; c++) {
    const state = new Float64Array(8), g = new Float64Array(4), k = new Float64Array(4), loud = new Float64Array(4);
    let p = start[0], q = start[1 + c], low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      if (i % 32 === 0) {
        const open = smooth(0, 0.07, t), turn = smooth(0.1, Math.max(0.2, o.length * 0.8), t);
        for (let v = 0; v < 4; v++) {
          const mix = (e: number) => { const a = o.path[0][v][e], b = o.path[1][v][e]; return (a + (b - a) * open) * (1 - turn) + o.path[2][v][e] * turn; };
          const f = mix(0) * size; g[v] = Math.tan(Math.PI * f / rate); k[v] = mix(1) * size / f; loud[v] = mix(2);
        }
      }
      const f = o.f * 2 ** (bend * drop(t, 0.028) + (o.sway ?? 0.016) * smooth(0.16, 0.4, t) * Math.sin(2 * Math.PI * 5.4 * t)) / rate, side = f * (c ? 1.0055 : 0.9945);
      const x = 0.6 * saw(p, f) + 0.5 * saw(q, side) + (o.air ?? 0.05) * (rand() * 2 - 1);
      p = (p + f) % 1; q = (q + side) % 1;
      low += (x - low) * 0.06;
      let y = 0.3 * low;
      for (let v = 0; v < 4; v++) {
        const a1 = 1 / (1 + g[v] * (g[v] + k[v])), v3 = x - state[v * 2 + 1], v1 = a1 * (state[v * 2] + g[v] * v3), v2 = state[v * 2 + 1] + g[v] * v1;
        state[v * 2] = 2 * v1 - state[v * 2]; state[v * 2 + 1] = 2 * v2 - state[v * 2 + 1];
        y += v1 * k[v] * loud[v];
      }
      out[c][i] = y * Math.min(1, t / 0.006) * smooth(0, 1, (n - 1 - i) / (Math.min(0.06, o.length * 0.4) * rate));
    }
  }
  // Vowels and pitches meet the resonances by chance, so every note is brought to the same loudness, not the same peak.
  let top = 1e-9;
  for (let i = 0, power = 0; i < n; i++) { power += (out[0][i] ** 2 + out[1][i] ** 2 - power) / (0.03 * rate); top = Math.max(top, power); }
  for (const x of out) for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * 0.72 / Math.sqrt(top)) / 1.1;
  return out;
}

/** A dark wooden flute, for the line above the tune. */
function flute(rate: number, rand: Random, o: { f: number; from?: number; length: number }): Channels {
  const out = silence(rate, o.length), n = out[0].length, bend = Math.log2((o.from ?? o.f * 0.97) / o.f);
  for (let i = 0, p = 0, air = 0, was = 0; i < n; i++) {
    const t = i / rate, sway = smooth(0.12, 0.35, t) * Math.sin(2 * Math.PI * 5.1 * t), body = Math.min(1, t / 0.018) * (0.82 + 0.1 * sway + 0.18 * drop(t, 0.05)) * smooth(0, 1, (n - 1 - i) / (0.05 * rate));
    p += o.f * 2 ** (bend * drop(t, 0.03) + 0.011 * sway) / rate;
    const w = 2 * Math.PI * p, noise = rand() * 2 - 1; air += (noise - air) * 0.3; was += (air - was) * 0.08;
    const v = Math.sin(w) + 0.34 * Math.sin(2 * w) + 0.16 * Math.sin(3 * w) + 0.05 * Math.sin(4 * w), breath = (air - was) * (0.1 + 0.5 * drop(t, 0.03));
    out[0][i] = (v + breath) * body; out[1][i] = (v - breath) * body;
  }
  return level(out);
}

/** Saws in unison under a closing filter: pads, stabs and the long distorted lead. */
function unison(rate: number, rand: Random, o: { notes: readonly number[]; from?: number; length: number; cutoff: (t: number) => number; attack: number; decay?: number; spread?: number; drive?: number; floor?: number }): Channels {
  const out = silence(rate, o.length), n = out[0].length, spread = o.spread ?? 7, low = o.floor ? 1 - Math.exp(-2 * Math.PI * o.floor / rate) : 0;
  for (let c = 0; c < 2; c++) {
    const x = out[c];
    for (const note of o.notes) for (const lean of [-1, 0.37]) {
      const f = hertz(note) * 2 ** ((c ? -lean : lean) * spread / 1200) / rate, bend = o.from === undefined ? 0 : o.from - note;
      for (let i = 0, p = rand(); i < n; i++) { const step = bend ? f * 2 ** (bend / 12 * drop(i / rate, 0.05)) : f; x[i] += saw(p, step); p = (p + step) % 1; }
    }
    for (let i = 0, a = 0, b = 0, k = 0, rumble = 0; i < n; i++) {
      const t = i / rate;
      if (i % 16 === 0) k = 1 - Math.exp(-2 * Math.PI * Math.min(rate * 0.4, o.cutoff(t)) / rate);
      const v = o.drive ? Math.tanh(o.drive * x[i] / o.notes.length) : x[i];
      a += (v - a) * k; b += (a - b) * k; rumble += (b - rumble) * low;
      x[i] = (b - rumble) * smooth(0, o.attack, t) * (o.decay ? drop(t, o.decay) : 1) * smooth(0, 1, (n - 1 - i) / (Math.min(0.07, o.length * 0.3) * rate));
    }
  }
  return level(out);
}

/** The comb of a music box. */
function tine(rate: number, rand: Random, f: number, ring: number): Channels {
  const out = silence(rate, ring * 6);
  addGrain(out, rate, 0, { f, partials: [[1, 1, 1], [2, 0.22, 0.7], [3.02, 0.1, 0.4], [6.24, 0.13, 0.12]], attack: 0.0015, decay: ring, amp: 1 }, rand);
  return level(out);
}
const bell = (rate: number, rand: Random, f: number, ring: number): Channels => { const out = silence(rate, ring * 6); addGrain(out, rate, 0, { f, partials: BELL, attack: 0.001, decay: ring, amp: 1 }, rand); return level(out); };
/** A soft electric piano with its lid closed. */
function felt(rate: number, f: number, ring: number): Channels {
  const out = silence(rate, ring * 4), w = 2 * Math.PI * f / rate;
  for (let i = 0; i < out[0].length; i++) {
    const t = i / rate, v = Math.min(1, t / 0.005) * drop(t, ring) * Math.sin(w * i + 0.9 * drop(t, ring * 0.35) * Math.sin(w * i) + 0.12 * drop(t, 0.03) * Math.sin(w * 11 * i)), sway = 0.16 * Math.sin(2 * Math.PI * 3.1 * t);
    out[0][i] = v * (1 - sway); out[1][i] = v * (1 + sway);
  }
  return level(taper(out, rate, 0.2));
}
/** What is left of a record when nothing plays. */
function dust(rate: number, rand: Random, seconds: number): Channels {
  const out = silence(rate, seconds);
  addBurst(out, rate, { length: seconds, mode: 'band', q: 0.5, f: () => 3300, gain: () => 0.1, width: 1 }, rand);
  for (let t = 0; t < seconds - 0.05; t -= Math.log(1 - rand()) / 11) addGrain(out, rate, t, { f: 1500 * 3 ** rand(), q: 1.5, decay: 0.0006 + 0.001 * rand(), amp: 0.15 + 0.85 * rand() ** 4, pan: rand() - 0.5 }, rand);
  return out;
}

/* ---- the desk ---- */

const BUSES = ['kick', 'drums', 'bass', 'lead', 'pad', 'fx'] as const;
type Bus = typeof BUSES[number];
/** How far each bus steps back for a kick, and for how long. */
const PUMP: Record<Bus, readonly [depth: number, seconds: number]> = { kick: [0, 0.1], drums: [0.12, 0.08], bass: [0.55, 0.07], lead: [0.26, 0.15], pad: [0.85, 0.24], fx: [0, 0.1] };

interface Band {
  rate: number; rand: Random; part: Part; step: number; bar: number;
  /** True in the part that opens the piece. */
  first: boolean;
  make(name: string, build: () => Channels): Channels;
  /** Times are seconds from the start of the part. */
  put(bus: Bus, sound: Channels, at: number, gain: number, o?: { pan?: number; send?: number }): void;
  echo(bus: Bus, sound: Channels, at: number, gain: number, o: { pan?: number; send?: number; every: number; times: number }): void;
  /** Everything but the drums makes room for a kick at this moment. */
  pump(at: number, loud?: number): void;
  /** Takes all but the effects away, on the spot or like a tape that is stopped by hand. */
  cut(from: number, to: number, tape?: boolean): void;
}

/** Two-pole low-pass that moves: a door closing on the band. */
function muffle(bus: Channels, rate: number, f: (t: number) => number) {
  for (const x of bus) for (let i = 0, g = 0, a1 = 0, s1 = 0, s2 = 0; i < x.length; i++) {
    if (i % 32 === 0) { g = Math.tan(Math.PI * Math.min(0.44, f(i / rate) / rate)); a1 = 1 / (1 + g * (g + 1.35)); }
    const v3 = x[i] - s2, v1 = a1 * (s1 + g * v3), v2 = s2 + g * v1;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; x[i] = v2;
  }
}

/** Reads a stretch ever more slowly until it stands still, then silence. */
function tape(x: Float32Array, from: number, to: number, brake: number) {
  const source = x.slice(from, Math.min(x.length, from + brake + 2)), end = Math.min(x.length, to);
  for (let i = from, at = 0; i < end; i++) {
    const u = (i - from) / brake;
    if (u >= 1) { x[i] = 0; continue; }
    const k = Math.floor(at), v = source[k] ?? 0;
    x[i] = (v + ((source[k + 1] ?? 0) - v) * (at - k)) * (1 - u) ** 0.5; at += (1 - u) ** 1.1;
  }
}

/** A dense, dark room: eight delays that feed one another and lose their top end on every round. */
function room(rate: number) {
  const size = [1423, 1753, 1999, 2339, 2677, 2999, 3457, 3911].map((n) => Math.round(n * rate / 48000)), lines = size.map((n) => new Float32Array(n)), at = new Int32Array(8), low = new Float64Array(8), y = new Float64Array(8);
  const keep = size.map((n) => 10 ** (-3 * n / rate / 1.7)), damp = 1 - Math.exp(-2 * Math.PI * 4300 / rate), early = [[241, 557], [337, 449]].map((side) => side.map((n) => ({ line: new Float32Array(Math.round(n * rate / 48000)), at: 0 })));
  let floor = [0, 0];
  const spread = (x: number, side: number) => { for (const p of early[side]) { const was = p.line[p.at], v = x + 0.6 * was; p.line[p.at] = v; p.at = (p.at + 1) % p.line.length; x = was - 0.6 * v; } return x; };
  return {
    clear() { for (const l of [...lines, ...early.flat().map((p) => p.line)]) l.fill(0); low.fill(0); floor = [0, 0]; },
    /** Adds the answer of the room to `out`. */
    add(out: Channels, send: Channels, from: number, to: number, gain: (i: number) => number) {
      for (let i = from; i < to; i++) {
        // Bass has no business in a reverb.
        const a = send[0][i], b = send[1][i]; floor[0] += (a - floor[0]) * 0.028; floor[1] += (b - floor[1]) * 0.028;
        const l = spread(a - floor[0], 0), r = spread(b - floor[1], 1);
        let sum = 0;
        for (let k = 0; k < 8; k++) { low[k] += (lines[k][at[k]] - low[k]) * damp; y[k] = low[k] * keep[k]; sum += y[k]; }
        for (let k = 0; k < 8; k++) { lines[k][at[k]] = y[k] - sum / 4 + (k % 2 ? r : l); if (++at[k] === size[k]) at[k] = 0; }
        const g = gain(i) * 0.5;
        out[0][i] += g * (y[0] - y[2] + y[4] - y[6]); out[1][i] += g * (y[1] - y[3] + y[5] - y[7]);
      }
    },
  };
}

/** What a mood does to the sound of the whole band, over the seconds of its part. */
interface Shade { drums: (t: number) => number; bass: (t: number) => number; lead: (t: number) => number; width: (t: number) => number }

/** How near a tense part is to what comes next: still at first, then ever faster. */
const nearing = (p: Part, t: number) => clamp(t / (p.to - p.from)) ** 2;
function shade(b: Band): Shade | null {
  const p = b.part;
  if (p.mood !== 'tense') return null;
  // The piece opens with the door wide open and closes it once the tune has been heard.
  const shut = b.first ? (t: number) => smooth(b.bar * (p.cued ? 0.75 : 1.5), b.bar * (p.cued ? 1.5 : 2.5), t) : () => 1, between = (open: number, closed: (x: number) => number) => (t: number) => open * (closed(nearing(p, t)) / open) ** shut(t);
  return { drums: between(17000, (x) => 1000 * 4 ** x), bass: between(9000, (x) => 620 * 2.2 ** x), lead: p.cued ? between(17000, (x) => 1250 * 2 ** x) : () => 17000, width: (t) => 1 - 0.6 * shut(t) };
}

export interface Song { /** Writes the notes of one part. Yields at every bar. */ write: (b: Band) => Generator<void>; /** How loud each bus is, and the gain into the clipper at the end of the chain: for most moods, and for the quiet one. */ faders: Record<Bus, number>; drive: number; tender: number }

/** Renders a whole piece as samples. Needs no audio context. */
export async function compose(song: Song, o: { id: string; duration: number; ring: number; bpm: number; seed: number; rate: number; cues?: readonly Cue[] }): Promise<Channels> {
  const { rate, duration } = o, beat = 60 / o.bpm, bar = beat * 4, step = beat / 4, length = Math.max(1, Math.round(duration * rate)), out: Channels = [new Float32Array(length), new Float32Array(length)];
  const made = new Map<string, Channels>(), hall = room(rate), parts = plan(duration, bar, o.ring, o.cues);
  let mark = performance.now(), ringing = false;
  const rest = async () => { if (performance.now() - mark > 12) { await breathe(); mark = performance.now(); } };

  for (const [index, part] of parts.entries()) {
    const start = Math.round(part.from * rate), n = Math.min(length, Math.round(part.to * rate)) - start;
    if (n <= 0) continue;
    const buses = Object.fromEntries(BUSES.map((name) => [name, [new Float32Array(n), new Float32Array(n)]])) as Record<Bus, Channels>, send: Channels = [new Float32Array(n), new Float32Array(n)], wash: Channels = [new Float32Array(n), new Float32Array(n)];
    const kicks: [number, number][] = [], cuts: { from: number; to: number; tape: boolean }[] = [];
    const band: Band = {
      rate, rand: random(seedFor(o.seed, `${o.id} ${index}`)), part, step, bar, first: index === 0,
      make(name, build) { let sound = made.get(name); if (!sound) made.set(name, sound = build()); return sound; },
      put(bus, sound, at, gain, { pan = 0, send: wetness = 0 } = {}) {
        const from = Math.round(at * rate), m = Math.min(sound[0].length, n - from), skip = Math.max(0, -from);
        for (let c = 0; c < 2; c++) {
          const g = gain * song.faders[bus] * Math.cos((c ? 1 - pan : 1 + pan) * Math.PI / 4) * Math.SQRT2, x = sound[c], to = buses[bus][c], wet = bus === 'fx' ? wash[c] : send[c];
          for (let i = skip; i < m; i++) to[from + i] += x[i] * g;
          if (wetness) for (let i = skip; i < m; i++) wet[from + i] += x[i] * g * wetness;
        }
      },
      echo(bus, sound, at, gain, e) { for (let i = 0; i <= e.times; i++) band.put(bus, sound, at + i * e.every, gain * 0.4 ** i, { send: e.send, pan: (e.pan ?? 0) * (i % 2 ? -1 : 1) }); },
      pump(at, loud = 1) { kicks.push([Math.round(at * rate), loud]); },
      cut(from, to, slow = false) { cuts.push({ from: Math.max(0, Math.round(from * rate)), to: Math.min(n, Math.round(to * rate)), tape: slow }); },
    };
    for (const _ of song.write(band)) await rest();
    if (part.next === 'hush' && part.mood !== 'hush') band.cut(part.to - part.from - BRAKE, part.to - part.from, true);

    const mood = shade(band);
    for (const name of BUSES) {
      const bus = buses[name], [depth, seconds] = PUMP[name], back = Math.round(seconds * rate);
      if (mood && name !== 'fx') { muffle(bus, rate, name === 'bass' ? mood.bass : name === 'lead' || name === 'pad' ? mood.lead : mood.drums); await rest(); }
      if (depth) {
        const gain = new Float32Array(n).fill(1);
        for (const [at, loud] of kicks) for (let i = Math.max(0, at - 90); i < Math.min(n, at + back); i++) { const u = (i - at) / back, g = 1 - depth * loud * (u < 0 ? 1 + (i - at) / 90 : 1 - u * u * (3 - 2 * u)); if (g < gain[i]) gain[i] = g; }
        for (const x of bus) for (let i = 0; i < n; i++) x[i] *= gain[i];
      }
      await rest();
    }
    if (mood) muffle(send, rate, mood.lead);

    const dry: Channels = [new Float32Array(n), new Float32Array(n)], soft = Math.round(0.004 * rate);
    for (let c = 0; c < 2; c++) {
      for (const name of BUSES) if (name !== 'fx') { const x = buses[name][c], to = dry[c]; for (let i = 0; i < n; i++) to[i] += x[i]; }
      for (const x of [dry[c], send[c]]) for (const cut of cuts) {
        if (cut.tape) tape(x, cut.from, cut.to, Math.min(cut.to - cut.from, Math.round(BRAKE * rate)));
        else for (let i = cut.from; i < cut.to; i++) x[i] *= Math.max(0, 1 - (i - cut.from) / soft);
      }
      // Whatever still sounds lets go just before the next part begins.
      if (part.end === null) for (const x of [dry[c], buses.fx[c]]) for (let i = Math.max(0, n - soft); i < n; i++) x[i] *= (n - 1 - i) / soft;
      const x = buses.fx[c], to = dry[c], a = send[c], b = wash[c];
      for (let i = 0; i < n; i++) { to[i] += x[i]; a[i] += b[i]; }
    }
    if (mood) for (let i = 0; i < n; i++) { const m = (dry[0][i] + dry[1][i]) / 2, s = (dry[0][i] - dry[1][i]) / 2 * mood.width(i / rate); dry[0][i] = m + s; dry[1][i] = m - s; }
    await rest();
    // Silence is silence: the room is choked within a few hundredths, and is empty when the music comes back.
    const choke = part.mood === 'hush', slice = Math.round(rate * 0.5);
    if (choke && index && ringing) { hall.add(dry, silence(rate, 0.5), 0, Math.min(n, slice), (i) => drop(i / rate, 0.03)); hall.clear(); ringing = false; }
    else if (!choke) { for (let i = 0; i < n; i += slice) { hall.add(dry, send, i, Math.min(n, i + slice), () => 1); await rest(); } ringing = true; }

    const push = part.mood === 'tender' ? song.tender : song.drive * (part.mood === 'tense' && !part.cued ? 0.84 : 1);
    for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) {
      // The clipper: untouched up to half, then ever harder, like a desk that is pushed.
      const x = dry[c][i] * push, a = Math.abs(x);
      out[c][start + i] += a < 0.5 ? x : Math.sign(x) * (0.5 + 0.5 * Math.tanh((a - 0.5) * 2));
    }
    await rest();
  }
  return out;
}

/* ---- what both pieces share ---- */

/** A bar of a tune: on which sixteenth, which note. Notes count semitones from the key note an octave below the tune. */
type Bar = readonly (readonly [step: number, note: number])[];

/** The bar of a four-bar tune to play now. A part that ends by itself always ends with the last one, which leads on. */
const verse = (b: Band, i: number, bars = b.part.bars) => (!b.part.cued || b.part.end !== null) && i === bars - 1 ? 3 : i % 4;
/** Steps from one note to the next, the last one up to `end`. */
const held = (bar: Bar, k: number, end: number) => (bar[k + 1]?.[0] ?? Math.max(end, bar[k][0] + 1)) - bar[k][0];

/** The breath before a drop: sound running backwards into the downbeat. */
function swell(b: Band, to: number, length: number, notes: readonly number[], gain: number) {
  const seconds = Math.min(length, to - 0.02);
  if (seconds < 0.25) return;
  const climb = (t: number) => clamp(t / seconds), noise = silence(b.rate, seconds), chord = unison(b.rate, b.rand, { notes, length: seconds, cutoff: (t) => 300 + 3800 * climb(t) ** 2, attack: seconds, spread: 12 });
  addBurst(noise, b.rate, { length: seconds, mode: 'band', q: 0.9, f: (t) => 700 * 7 ** climb(t), gain: (t) => climb(t) ** 3, width: 1 }, b.rand);
  level(noise, 0.55);
  for (let c = 0; c < 2; c++) for (let i = 0; i < noise[c].length; i++) { const u = i / noise[c].length; chord[c][i] = (chord[c][i] * 0.6 * u * u + noise[c][i]) * Math.min(1, (noise[c].length - 1 - i) / (0.012 * b.rate)); }
  b.put('fx', chord, to - seconds - 0.012, gain);
}

/* ---- melodic funk ---- */

/**
 * The tune: three notes that come back and land somewhere else each time. Down a fifth, down to the flat sixth, up to the
 * fourth, and the last time on the raised seventh, a semitone below where it starts, so it has to start again.
 */
const CALL: readonly Bar[] = [[[0, 12], [3, 15], [6, 14], [8, 7]], [[0, 12], [3, 15], [6, 14], [8, 8]], [[0, 12], [3, 15], [6, 14], [8, 17], [11, 15], [14, 14]], [[0, 12], [3, 14], [6, 11]]];
/** The flute answers where the tune holds its breath. */
const REPLY: readonly Bar[] = [[[10, 15], [12, 19], [14, 24]], [[10, 15], [12, 20], [14, 24]], [[0, 26], [8, 24]], [[10, 23], [12, 26], [14, 29]]];
const FUNK = 57, FUNK_BASS = [33, 29, 38, 40], FUNK_CHORDS = [[57, 60, 64, 69], [57, 60, 65, 69], [57, 62, 65, 69], [56, 62, 64, 71]];

function* funk(b: Band): Generator<void> {
  const { rate, rand, step, bar, part, make, put, echo } = b, feel = () => 0.9 + 0.1 * rand(), close = part.to - part.from;
  const skin = make('skin', () => knock(rate, rand, { from: 460, to: 58, bend: 0.012, decay: 0.055, snap: 2.4, drive: 2.5 })), tcha = make('tcha', () => slap(rate, rand, { tail: 0.07, body: 0.16, f: 2100 })), back = make('back', () => backwards(slap(rate, rand, { tail: 0.11, body: 0, f: 2100 })));
  const shaker = make('shaker', () => tick(rate, rand, 0.018, 6800)), open = make('open', () => tick(rate, rand, 0.06, 7400)), splash = make('splash', () => crash(rate, rand)), boom = make('boom', () => blast(rate, rand, 33));
  const hands = [233, 311, 415].map((f, i) => make(`conga${i}`, () => conga(rate, rand, f, 0.034 - 0.005 * i)));
  const bass = (note: number, steps: number, to = note) => make(`b${note} ${steps} ${to}`, () => growl(rate, { f: hertz(to), from: hertz(note), length: steps * step * 0.97, decay: 0.36, drive: 3, grit: 5, punch: 1.6, glide: note === to ? 0.01 : 0.09 }));
  const voice = (note: number, from: number, steps: number, kind: number) => make(`v${note} ${from} ${steps} ${kind}`, () => sung(rate, rand, { f: hertz(note), from: hertz(from), length: steps * step * 0.94, path: [[OO, AH, AH], [EH, EH, AH], [AH, OH, AH], [OO, OH, AH]][kind] as [Vowel, Vowel, Vowel] }));
  const chop = (note: number) => make(`c${note}`, () => wide(sung(rate, rand, { f: hertz(note), length: 0.15, path: [AH, EH, EH], size: 1.12, air: 0.09, sway: 0 }), rate));
  const glass = (note: number) => make(`g${note}`, () => bell(rate, rand, hertz(note), 0.2)), pipe = (note: number, from: number, steps: number) => make(`f${note} ${from} ${steps}`, () => flute(rate, rand, { f: hertz(note), from: hertz(from), length: steps * step * 0.96 }));
  const wash = (c: number) => make(`pad${c}`, () => unison(rate, rand, { notes: FUNK_CHORDS[c], length: bar * 1.01, cutoff: () => 1500, attack: 0.05, spread: 9 })), stab = (c: number) => make(`stab${c}`, () => unison(rate, rand, { notes: FUNK_CHORDS[c].map((v) => v + 12), length: 0.3, cutoff: (t) => 700 + 4800 * drop(t, 0.06), attack: 0.002, decay: 0.11, spread: 14 }));
  const tum = (at: number, note: number, steps: number, loud = 1, to = note) => { put('kick', skin, at, 0.85 * loud); put('bass', bass(note, steps, to), at, 0.62 * loud); b.pump(at, loud); };
  /** The tune as the voice sings it. */
  const sing = (at: number, line: Bar, gain: number, o: { up?: number; end?: number; shine?: number; send?: number } = {}) => line.forEach(([s, note], k) => {
    const up = FUNK + (o.up ?? 0), steps = held(line, k, o.end ?? 15), from = k ? line[k - 1][1] : note - 1, long = steps >= 4;
    echo('lead', voice(up + note, up + from, steps, long ? 3 : k % 3), at + s * step, gain * feel(), { send: o.send ?? 0.2, every: 3 * step, times: long ? 2 : 0, pan: long ? 0 : 0.08 });
    if (o.shine) put('lead', glass(up + note + 12), at + s * step, gain * o.shine * feel(), { send: 0.4, pan: 0.2 });
  });
  /** The three notes of the tune in double time, alone, straight into the downbeat. */
  const pickup = (to: number, gain: number) => [12, 15, 14].forEach((note, k) => put('fx', voice(FUNK + 12 + note, FUNK + 12 + [11, 12, 15][k], 1.4, k), to - (3 - k) * 1.34 * step, gain * (0.8 + 0.1 * k), { send: 0.5, pan: 0.5 * (k - 1) }));

  const finish = (at: number, gentle: boolean) => {
    if (gentle) {
      // The same key with the sun out, and the three notes once more, in major now and landing above.
      put('bass', make('home', () => growl(rate, { f: hertz(45), length: 2.4, decay: 0.8, drive: 1.2, grit: 0.35, ease: 0.03 })), at, 0.3);
      [45, 52, 57, 61, 64, 71, 76].forEach((note, k) => put('lead', make(`home${note}`, () => felt(rate, hertz(note), 1.1)), at + k * 0.06, 0.12, { pan: (k - 3) * 0.2, send: 0.5 }));
      [[4, 81], [7, 85], [10, 83], [12, 88]].forEach(([s, note]) => put('lead', make(`t${note}`, () => tine(rate, rand, hertz(note), 0.7)), at + s * step, 0.26, { pan: 0.15, send: 0.7 }));
      put('pad', make('homepad', () => unison(rate, rand, { notes: [45, 57, 61, 64, 69], length: 3, cutoff: (t) => 1000 * drop(t, 1.3) + 200, attack: 0.1, decay: 1.2, spread: 8 })), at, 0.3, { send: 0.3 });
      return;
    }
    tum(at, 33, 7); put('drums', tcha, at, 0.45, { send: 0.3 }); put('fx', splash, at, 0.3, { send: 0.2 }); put('fx', boom, at, 0.5, { send: 0.2 });
    put('lead', make('last', () => sung(rate, rand, { f: hertz(69), from: hertz(68), length: 1.1, path: [OH, AH, OH] })), at, 0.42, { send: 0.5 }); put('pad', make('laststab', () => unison(rate, rand, { notes: [57, 64, 69, 72, 76], length: 1.3, cutoff: (t) => 500 + 4500 * drop(t, 0.2), attack: 0.002, decay: 0.4, spread: 14 })), at, 0.4, { send: 0.3 });
    for (const note of [81, 88]) put('lead', glass(note), at, 0.15, { send: 0.6 });
  };

  if (part.mood === 'hush') { if (part.next === 'drop') swell(b, part.to - part.from, 0.95, [57, 64, 68, 74], 0.5); return; }

  for (let i = 0; i < part.bars; i++) {
    yield;
    const at = i * bar, v = verse(b, i), t = (s: number) => at + s * step, root = FUNK_BASS[v], chord = FUNK_CHORDS[v], line = CALL[v], final = i === part.bars - 1, leads = final && part.next === 'drop';

    if (part.mood === 'tender') {
      line.forEach(([s, note], k) => { const long = held(line, k, 15) >= 4; echo('lead', make(`m${FUNK + 12 + note}`, () => tine(rate, rand, hertz(FUNK + 12 + note), 0.42)), t(s) + 0.006 * rand(), (k ? 0.27 : 0.31) * feel(), { send: 0.55, pan: 0.12 * (k % 2 ? 1 : -1), every: 3 * step, times: long ? 2 : 0 }); });
      [0, 1, 2, 3].forEach((k) => put('lead', make(`k${chord[k]}`, () => felt(rate, hertz(chord[k]), 0.8)), t(k * 2) + 0.01 * rand(), (k ? 0.13 : 0.19) * feel(), { send: 0.4, pan: -0.3 + 0.2 * k }));
      for (const [k, s] of [[2, 10], [1, 12], [3, 14]]) put('lead', make(`k${chord[k]}`, () => felt(rate, hertz(chord[k]), 0.8)), t(s) + 0.01 * rand(), 0.11 * feel(), { send: 0.4, pan: 0.3 });
      put('bass', make(`s${root}`, () => growl(rate, { f: hertz(root < 32 ? root + 12 : root), length: bar * 0.98, decay: 0.9, drive: 1.1, grit: 0.35, ease: 0.03 })), at, 0.3);
      put('pad', make(`w${v}`, () => unison(rate, rand, { notes: [chord[0] - 12, ...chord], length: bar * 1.03, cutoff: () => 900, attack: 0.16, spread: 8 })), at, 0.26, { send: 0.35 });
      if (i && !part.cued) put('kick', make('heart', () => knock(rate, rand, { from: 120, to: 50, bend: 0.03, decay: 0.09, snap: 0.03, drive: 1.2 })), at, 0.4);
      if (leads) { swell(b, close - 4 * step, 12 * step, [57, 64, 68, 74], 0.4); b.cut(close - 4 * step, close); pickup(close, 0.95); }
      continue;
    }

    if (part.mood === 'tense') {
      const late = nearing(part, at), loud = 0.72 + 0.16 * late, quiet = part.cued && i % 8 >= 4 && !final;
      if (!i) { put('fx', splash, at, 0.26, { send: 0.2 }); put('fx', boom, at, 0.5, { send: 0.15 }); }
      tum(t(0), root, 3, loud); tum(t(8), root, 2, loud * 0.8); tum(t(10), root, 4, loud * 0.9);
      for (const s of [3, 6, 12]) put('drums', tcha, t(s), (s === 12 ? 0.42 : 0.3) * loud, { send: 0.08 });
      for (let s = 0; s < 16; s++) put('drums', shaker, t(s), (s % 4 ? 0.09 : 0.2) * loud * feel(), { pan: 0.3 });
      if (i >= 2) for (const [s, k] of [[2, 0], [5, 1], [9, 2], [13, 1], [14, 0]]) if (rand() < 0.85) put('drums', hands[k], t(s), 0.17 * loud * feel(), { pan: k * 0.5 - 0.5, send: 0.1 });
      // The tune steps aside for whoever is talking: whole at first, then only its first three notes.
      if (!quiet) sing(at, line, part.cued ? 0.4 : 0.46, { shine: i ? 0.3 : 0.5 }); else if (v % 2 === 0) for (const [s, note] of line.slice(0, 3)) put('lead', glass(FUNK + 12 + note), t(s), 0.24 * feel(), { send: 0.6, pan: 0.3 });
      put('pad', wash(v), at, 0.16 + 0.08 * late, { send: 0.2 });
      if (i % 4 === 3 && !leads) { put('drums', back, t(16) - back[0].length / rate, 0.3); for (const s of [13, 14, 15]) put('drums', hands[15 - s], t(s), 0.3 * loud, { send: 0.15 }); }
      if (leads) { for (let s = 12; s > 4; s--) put('drums', tcha, close - s * step, 0.34 - 0.03 * (s - 4), { send: 0.1 }); swell(b, close - 4 * step, 10 * step, [57, 64, 68, 74], 0.45); b.cut(close - 4 * step, close); pickup(close, 1.15); }
      continue;
    }

    const gear = part.gear + (i >= part.lift ? 1 : 0), turn = i % 4 === 3 || leads, moment = (i % 8 === 7 && !(final && part.end !== null)) || (part.gear > 0 && i === 3 && !final), bare = i % 16 === 11, stop = moment ? 8 : turn && !final ? 12 : 16;
    if (i === 0 || i === part.lift || i % 8 === 0) { put('fx', splash, at, i ? 0.24 : 0.34, { send: 0.2 }); put('fx', boom, at, i ? 0.35 : 0.7, { send: 0.2 }); }
    // tum, tcha-tcha, tum-tum, tcha.
    if (!bare) {
      tum(t(0), root, 3); if (stop > 8) { tum(t(8), root, 2, 0.9); if (v === 3) { tum(t(10), root - 12, 3, 0.95); if (stop > 14) tum(t(14), 32, 2, 0.9); } else tum(t(10), root, v === 1 ? 3 : 5); if (v === 1 && stop > 14) tum(t(14), 33, 2, 0.85, 38); }
      if (gear > 1) for (const s of [5, 15]) if (s < stop) put('kick', skin, t(s), 0.45);
      for (const s of [3, 6, 12]) if (s < stop) put('drums', tcha, t(s), (s === 12 ? 0.62 : 0.52) * feel(), { send: 0.12 });
      if (gear && v % 2) for (const s of [14, 15]) if (s < stop) put('drums', tcha, t(s), 0.17 + 0.06 * (s - 14), { send: 0.1 });
      for (let s = 0; s < stop; s++) { put('drums', shaker, t(s), (s % 4 ? 0.11 : 0.26) * feel(), { pan: 0.35 }); if (gear) put('drums', shaker, t(s + 0.5), 0.07 * feel(), { pan: -0.4 }); if (s % 4 === 2) put('drums', open, t(s), (gear ? 0.17 : 0.1) * feel(), { pan: -0.25 }); }
      for (const [s, k] of [[2, 0], [5, 1], [7, 2], [9, 1], [11, 2], [13, 0], [14, 1], [15, 2]]) if (s < stop && rand() < (gear ? 0.85 : 0.6)) put('drums', hands[k], t(s), 0.16 * feel(), { pan: k * 0.5 - 0.5, send: 0.1 });
    } else put('bass', bass(root, 15), at, 0.5);
    sing(at, moment ? line.slice(0, 3) : line, 0.5, { shine: 0.35, end: stop === 12 ? 12 : 15 });
    if (gear) { sing(at, moment ? line.slice(0, 3) : line, 0.17, { up: 12, end: stop === 12 ? 12 : 15, send: 0.3 }); REPLY[v].forEach(([s, note], k) => { if (s < stop) put('lead', pipe(FUNK + note, FUNK + (k ? REPLY[v][k - 1][1] : note - 1), held(REPLY[v], k, 16)), t(s), 0.24 * feel(), { send: 0.45, pan: -0.3 }); }); }
    // Somebody in the crowd shouts back.
    if (!gear || v === 1) for (const [s, note] of [[[10, 7], [11, 7], [14, 12]], [[10, 8], [13, 12], [14, 12]], [], [[9, 11], [11, 11], [12, 14], [14, 11]]][v]) if (s < stop) put('lead', chop(FUNK + 12 + note), t(s), 0.4 * feel(), { send: 0.3 });
    put('pad', wash(v), at, 0.2, { send: 0.2 });
    if (gear > 1 && !bare) for (const s of [3, 6, 12]) if (s < stop) put('pad', stab(v), t(s), 0.34, { send: 0.2 });

    // Every fourth bar hands over, every eighth one stops the tape and lets the voice bring everything back in.
    if (moment) { b.cut(t(8), t(16), true); pickup(t(16), 1.15); put('fx', back, t(16) - back[0].length / rate, 0.45); }
    else if (turn && !final) { b.cut(t(12), t(16)); [12, 13, 14, 15].forEach((s, k) => put('fx', chop(FUNK + [19, 19, 23, 26][k]), t(s), 0.75 + 0.1 * k, { send: 0.35, pan: k % 2 ? 0.5 : -0.5 })); put('fx', back, t(16) - back[0].length / rate, 0.4); }
  }
  if (part.end !== null) finish(part.end, part.mood === 'tender');
}

/* ---- phonk ---- */

/** The riff: three knocks on one note, then a fall onto the fifth. The raised seventh in the last bar pulls it round again. */
const RIFF: readonly Bar[] = [[[0, 12], [2, 12], [3, 12], [6, 8], [8, 7], [11, 12], [14, 11]], [[0, 12], [2, 12], [3, 12], [6, 15], [8, 14], [11, 12], [14, 8]], [[0, 8], [2, 8], [3, 8], [6, 12], [8, 15], [11, 14], [14, 12]], [[0, 11], [2, 11], [3, 11], [6, 8], [8, 7], [14, 11]]];
/** A long line over it that slides from note to note. */
const LINE: readonly Bar[] = [[[0, 19], [8, 20], [11, 19]], [[0, 15], [6, 19]], [[0, 24], [8, 22]], [[0, 23], [8, 19]]];
/** Step, note, length and the note it slides to. */
const SLIDES: readonly (readonly (readonly [number, number, number, number])[])[] = [[[0, 0, 5, 0], [6, 0, 2, 0], [8, 0, 3, 0], [11, 0, 3, 0], [14, 3, 2, 3]], [[0, 0, 5, 0], [6, 0, 2, 0], [8, 0, 3, 0], [11, 5, 3, 5], [14, 3, 2, 3]], [[0, 8, 5, 8], [6, 8, 2, 8], [8, 8, 3, 8], [11, 8, 3, 8], [14, 12, 2, 8]], [[0, 7, 5, 7], [6, 7, 2, 7], [8, 7, 3, 7], [11, 11, 3, 11], [14, 7, 2, -1]]];
const PHONK = 66, WIRE = 54, PHONK_BASS = 30, PHONK_CHORDS = [[54, 57, 61], [54, 57, 61], [50, 57, 62], [53, 56, 61]];

function* phonk(b: Band): Generator<void> {
  const { rate, rand, step, bar, part, make, put, echo } = b, feel = () => 0.9 + 0.1 * rand(), close = part.to - part.from;
  const kick = make('kick', () => knock(rate, rand, { from: 420, to: 47, bend: 0.016, decay: 0.085, snap: 2.2, drive: 3.2 })), clap = make('clap', () => slap(rate, rand, { tail: 0.085, body: 0.14, f: 1900 })), back = make('back', () => backwards(slap(rate, rand, { tail: 0.12, body: 0, f: 1900 })));
  const shut = make('shut', () => tick(rate, rand, 0.014, 7800)), open = make('open', () => tick(rate, rand, 0.055, 7200)), splash = make('splash', () => crash(rate, rand)), boom = make('boom', () => blast(rate, rand, 30));
  const metal = (note: number, short: boolean) => make(`m${note}${short}`, () => cowbell(rate, { f: hertz(note), ring: short ? 0.07 : 0.17, drive: 1.7 }));
  const bass = (note: number, steps: number, to: number, from: number) => make(`b${note} ${steps} ${to} ${from}`, () => growl(rate, { f: hertz(to), from: hertz(to === note ? from : note), length: steps * step * 0.98, decay: 0.45, drive: 3.4, grit: 5, punch: 0.5, glide: to === note ? 0.03 : 0.07 }));
  const wire = (note: number, from: number, steps: number) => make(`l${note} ${from} ${steps}`, () => unison(rate, rand, { notes: [note], from, length: steps * step * 0.99, cutoff: (t) => 2600 + 900 * Math.sin(2 * Math.PI * t / (4 * step)), attack: 0.008, spread: 11, drive: 3, floor: 320 }));
  const crowd = (v: number) => make(`pad${v}`, () => unison(rate, rand, { notes: PHONK_CHORDS[v], length: bar * 1.01, cutoff: () => 1100, attack: 0.03, spread: 12 })), shout = (note: number) => make(`h${note}`, () => wide(sung(rate, rand, { f: hertz(note), from: hertz(note + 2), length: 0.2, path: [EH, EH, AH], size: 0.84, air: 0.12, sway: 0 }), rate, 0.017));
  const ring = (at: number, line: Bar, gain: number, o: { up?: number; send?: number } = {}) => line.forEach(([s, note], k) => { const loud = gain * (s % 8 === 0 ? 1 : 0.86) * feel(), sound = metal(PHONK + (o.up ?? 0) + note, held(line, k, 16) < 3); put('lead', sound, at + s * step, loud, { send: o.send ?? 0.14 }); put('lead', sound, at + (s + 1) * step, loud * 0.2, { pan: k % 2 ? 0.7 : -0.7 }); });
  /** Four knocks on the raised seventh, alone, each louder than the last. */
  const knocks = (to: number, note: number) => [0, 1, 2, 3].forEach((k) => put('fx', metal(PHONK + note, true), to - (4 - k) * step, 0.45 + 0.16 * k, { send: 0.35, pan: k % 2 ? 0.4 : -0.4 }));
  const thud = (at: number, loud = 1) => { put('kick', kick, at, 0.95 * loud); b.pump(at, loud); };

  const finish = (at: number, gentle: boolean) => {
    if (gentle) {
      // Major at last, and the riff says so.
      put('bass', make('home', () => growl(rate, { f: hertz(42), length: 2.6, decay: 0.8, drive: 1.1, grit: 0.35, ease: 0.03 })), at, 0.28);
      [42, 54, 58, 61, 66, 68, 73].forEach((note, k) => put('lead', make(`home${note}`, () => felt(rate, hertz(note), 1.2)), at + k * 0.09, 0.12, { pan: (k - 3) * 0.2, send: 0.5 }));
      [[6, 78], [9, 78], [12, 75], [16, 73]].forEach(([s, note]) => put('lead', make(`t${note}`, () => tine(rate, rand, hertz(note), 0.5)), at + s * step, 0.24, { pan: 0.15, send: 0.7 }));
      put('pad', make('homepad', () => unison(rate, rand, { notes: [42, 54, 58, 61, 66], length: 3, cutoff: (t) => 900 * drop(t, 1.3) + 200, attack: 0.1, decay: 1.2, spread: 8 })), at, 0.3, { send: 0.3 });
      return;
    }
    thud(at); put('bass', bass(30, 12, 30, 30), at, 0.66); put('drums', clap, at, 0.5, { send: 0.35 }); put('fx', splash, at, 0.3, { send: 0.2 }); put('fx', boom, at, 0.55, { send: 0.2 });
    for (const note of [66, 73, 78]) put('lead', make(`z${note}`, () => cowbell(rate, { f: hertz(note), ring: 0.3, drive: 2.2 })), at, 0.3, { send: 0.5 });
    put('pad', make('laststab', () => unison(rate, rand, { notes: [54, 57, 61, 66], length: 1.3, cutoff: (t) => 400 + 4200 * drop(t, 0.2), attack: 0.002, decay: 0.4, spread: 14 })), at, 0.4, { send: 0.3 });
  };

  if (part.mood === 'hush') { if (part.next === 'drop') swell(b, part.to - part.from, 0.95, [54, 61, 65, 71], 0.5); return; }
  if (part.mood !== 'tender') put('drums', dust(rate, rand, part.to - part.from), 0, 0.1);

  for (let i = 0; i < part.bars; i++) {
    yield;
    const at = i * bar, v = verse(b, i), t = (s: number) => at + s * step, line = RIFF[v], final = i === part.bars - 1, leads = final && part.next === 'drop', roots = SLIDES[v];

    if (part.mood === 'tender') {
      // Half as fast: two bars for every bar of the riff.
      if (i % 2 === 0) {
        const half = i / 2, w = verse(b, half, Math.ceil(part.bars / 2)), chord = PHONK_CHORDS[w], slow = RIFF[w].filter(([s]) => s !== 2), last = i + 2 >= part.bars, span = Math.min(2, part.bars - i);
        slow.forEach(([s, note], k) => { if (s * 2 < span * 16) echo('lead', make(`t${PHONK + note}`, () => tine(rate, rand, hertz(PHONK + note), 0.5)), t(s * 2) + 0.008 * rand(), (k ? 0.26 : 0.31) * feel(), { send: 0.6, pan: 0.14 * (k % 2 ? 1 : -1), every: 6 * step, times: last ? 0 : 1 }); });
        for (let s = 0; s < 8 * span; s++) { const note = [...chord, chord[0] + 12][[0, 1, 2, 3, 2, 1, 2, 3][s % 8]]; put('lead', make(`k${note}`, () => felt(rate, hertz(note), 0.8)), t(s * 2) + 0.008 * rand(), (s % 8 ? 0.1 : 0.17) * feel(), { send: 0.4, pan: -0.3 + 0.15 * (s % 4) }); }
        put('bass', make(`s${w}`, () => growl(rate, { f: hertz([42, 42, 38, 37][w]), length: bar * span * 0.98, decay: 1.3, drive: 1.1, grit: 0.35, ease: 0.03 })), at, 0.28);
        put('pad', make(`w${w}${span}`, () => unison(rate, rand, { notes: [chord[0] - 12, ...chord, chord[0] + 12], length: bar * span * 1.02, cutoff: () => 850, attack: 0.2, spread: 8 })), at, 0.27, { send: 0.35 });
      }
      if (leads) { swell(b, close - 4 * step, 12 * step, [54, 61, 65, 71], 0.4); b.cut(close - 4 * step, close); knocks(close, 11); }
      continue;
    }

    if (part.mood === 'tense') {
      const late = nearing(part, at), loud = 0.74 + 0.16 * late, quiet = part.cued && i % 8 >= 4 && !final;
      if (!i) { put('fx', splash, at, 0.26, { send: 0.2 }); put('fx', boom, at, 0.5, { send: 0.15 }); }
      thud(t(0), loud); thud(t(8), loud * 0.9); if (v % 2) thud(t(6), loud * 0.6);
      roots.forEach(([s, note, steps, to], k) => put('bass', bass(PHONK_BASS + note, steps, PHONK_BASS + to, PHONK_BASS + (k ? roots[k - 1][3] : note)), t(s), 0.55 * loud));
      for (const s of [4, 12]) put('drums', clap, t(s), 0.36 * loud, { send: 0.08 });
      for (let s = 0; s < 16; s += i >= 4 ? 1 : 2) put('drums', shut, t(s), (s % 4 ? 0.13 : 0.22) * loud * feel(), { pan: 0.3 });
      // The riff steps aside for whoever is talking: whole at first, then only its three knocks.
      if (!quiet) ring(at, line, part.cued ? 0.36 : 0.42); else if (v % 2 === 0) ring(at, line.slice(0, 3), 0.26, { send: 0.4 });
      put('pad', crowd(v), at, 0.18 + 0.08 * late, { send: 0.2 });
      if (i % 4 === 3 && !leads) { put('drums', back, t(16) - back[0].length / rate, 0.3); for (const s of [13, 14, 15]) put('drums', clap, t(s), 0.14 * loud, { send: 0.1 }); }
      if (leads) { for (let s = 16; s > 4; s--) put('drums', clap, close - s * step, 0.36 - 0.025 * (s - 4), { send: 0.1 }); swell(b, close - 4 * step, 10 * step, [54, 61, 65, 71], 0.45); b.cut(close - 4 * step, close); knocks(close, 11); }
      continue;
    }

    const gear = part.gear + (i >= part.lift ? 1 : 0), turn = i % 4 === 3 || leads, moment = (i % 8 === 7 && !(final && part.end !== null)) || (part.gear > 0 && i === 3 && !final), bare = i % 16 === 11, stop = moment ? 8 : turn && !final ? 12 : 16;
    if (i === 0 || i === part.lift || i % 8 === 0) { put('fx', splash, at, i ? 0.24 : 0.34, { send: 0.2 }); put('fx', boom, at, i ? 0.35 : 0.7, { send: 0.2 }); }
    if (!bare) {
      for (const [s, loud] of [[0, 1], [8, 1], ...(v % 2 ? [[6, 0.7]] : []), ...(gear ? [[14, 0.7]] : []), ...(gear > 1 ? [[3, 0.6]] : [])]) if (s < stop) thud(t(s), loud);
      for (const s of [4, 12]) if (s < stop) put('drums', clap, t(s), 0.62 * feel(), { send: 0.13 });
      if (gear && v % 2) for (const s of [7, 10, 15]) if (s < stop) put('drums', clap, t(s), 0.15, { send: 0.1 });
      for (let s = 0; s < stop; s++) { if (s % 2 === 0 || gear || rand() < 0.3) put('drums', shut, t(s), (s % 4 ? 0.17 : 0.28) * (s % 2 ? 0.6 : 1) * feel(), { pan: 0.3 }); if (s % 4 === 2) put('drums', open, t(s), (gear ? 0.24 : 0.15) * feel(), { pan: -0.25 }); }
      // Hats that roll in threes, somewhere else every time.
      if (stop === 16 && rand() < 0.6) { const from = rand() < 0.5 ? 6 : 13; for (let k = 0; k < 6; k++) put('drums', shut, t(from + k / 2), 0.1 + 0.02 * k, { pan: -0.4 + 0.15 * k }); }
    }
    roots.forEach(([s, note, steps, to], k) => { if (s < stop) put('bass', bass(PHONK_BASS + note, Math.min(steps, stop - s), PHONK_BASS + to, PHONK_BASS + (k ? roots[k - 1][3] : note)), t(s), 0.68 * (bare ? 0.9 : 1)); });
    const now = line.filter(([s]) => s < stop);
    ring(at, now, 0.46); if (gear) ring(at, now, 0.24, { up: -12 });
    if (gear) LINE[v].forEach(([s, note], k) => { if (s < stop) put('lead', wire(WIRE + note, WIRE + (k ? LINE[v][k - 1][1] : LINE[(v + 3) % 4][LINE[(v + 3) % 4].length - 1][1]), Math.min(held(LINE[v], k, 16), stop - s)), t(s), 0.3, { send: 0.25 }); });
    if (v % 2) for (const s of [10, 13]) if (s < stop) put('lead', shout(WIRE - 5), t(s), 0.22, { send: 0.25 });
    put('pad', crowd(v), at, 0.2, { send: 0.2 });

    if (moment) { b.cut(t(8), t(16), true); knocks(t(16), 11); put('fx', back, t(16) - back[0].length / rate, 0.45); }
    else if (turn && !final) { b.cut(t(12), t(16)); for (const [s, note] of [[12, 7], [13, 8], [14, 11], [15, 11]]) put('fx', metal(PHONK + note, true), t(s), 0.7, { send: 0.35, pan: 0.4 * (s - 13) }); put('fx', shout(WIRE - 5), t(12), 0.6, { send: 0.4 }); put('fx', back, t(16) - back[0].length / rate, 0.4); }
  }
  if (part.end !== null) finish(part.end, part.mood === 'tender');
}

export const SONGS: Record<'phonk' | 'funk', Song> = {
  phonk: { write: phonk, faders: { kick: 0.62, drums: 1.5, bass: 1.35, lead: 1.75, pad: 2.1, fx: 0.8 }, drive: 0.76, tender: 0.6 },
  funk: { write: funk, faders: { kick: 0.68, drums: 1.6, bass: 1.4, lead: 1.65, pad: 2.3, fx: 0.8 }, drive: 0.84, tender: 0.52 },
};
