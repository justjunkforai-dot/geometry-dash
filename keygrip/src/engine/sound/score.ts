import { breathe } from '../export/breathe.ts';
import { clamp, smooth } from '../math.ts';
import { CEILING, limit } from './limiter.ts';
import { material } from './material.ts';
import type { Channels } from './material.ts';
import { arrange, montagem, MONTAGEM_BPM, SONGS as TAPES, type SongId } from './montagem.ts';
import { SONGS, compose } from './phonk.ts';
import type { Cue, Mood, Song } from './phonk.ts';
import { random, seedFor, wander } from './random.ts';
import type { Random } from './random.ts';
import { board } from './stage.ts';
import type { Stage } from './stage.ts';
import { BELL, addBurst, addDrop, addGrain, hertz, impact, saturate, saw, silence, taper } from './synth.ts';

export type { Cue, Mood };

/** Instrumental beds, arranged to the length of the film. The first beat is the first sample. */

export const SCORES: { id: string; label: string; hint: string; bpm: number }[] = [
  { id: 'pulse', label: 'Pulse', hint: 'Driving strings and deep drums', bpm: 120 },
  { id: 'drift', label: 'Drift', hint: 'Slow, warm and wide open', bpm: 70 },
  { id: 'swagger', label: 'Swagger', hint: 'A dusty half-time beat', bpm: 84 },
  { id: 'lift', label: 'Lift', hint: 'Bright plucks that keep building', bpm: 110 },
  { id: 'phonk', label: 'Phonk', hint: 'Cowbells over clipped bass, dark and fast', bpm: 168 },
  { id: 'funk', label: 'Melodic funk', hint: 'A sung hook over a hard Brazilian beat', bpm: 130 },
  { id: 'montagem', label: 'Montagem', hint: 'Brazilian phonk: cowbell, clipped bass, party drums', bpm: MONTAGEM_BPM },
  { id: 'melodic', label: 'Glass phonk', hint: 'Bells and chords over a hard beat', bpm: MONTAGEM_BPM },
  { id: 'turbo', label: 'Turbo', hint: 'A siren, four kicks to the bar, no mercy', bpm: MONTAGEM_BPM },
];

/* ---- instruments ---- */

const drop = (t: number, decay: number) => Math.exp(-t / decay);

const kick = (rate: number, rand: Random, o: { to: number; decay: number; snap: number }): Channels => {
  const out = silence(rate, o.decay * 5);
  addDrop(out, rate, { from: o.to * 3.6, to: o.to, bend: 0.028, attack: 0.001, decay: o.decay, amp: 0.95 });
  addBurst(out, rate, { length: 0.03, mode: 'band', f: () => 2600, gain: (t) => o.snap * drop(t, 0.004), width: 0.1 }, rand);
  return taper(saturate(out, 1.5), rate, 0.05);
};
const drum = (rate: number, rand: Random, note: number): Channels => {
  const out = silence(rate, 1.1);
  addDrop(out, rate, { from: note * 1.9, to: note, bend: 0.03, attack: 0.0015, decay: 0.2, amp: 0.9 });
  addBurst(out, rate, { length: 0.5, mode: 'low', f: (t) => 260 + 1800 * drop(t, 0.02), gain: (t) => 0.9 * Math.min(1, t / 0.001) * drop(t, 0.06), width: 0.7 }, rand);
  saturate(out, 1.4);
  addBurst(out, rate, { length: 0.06, mode: 'band', q: 0.8, f: () => 3200, gain: (t) => 0.45 * drop(t, 0.007), width: 0.4 }, rand);
  return taper(out, rate, 0.1);
};
const snare = (rate: number, rand: Random): Channels => {
  const out = silence(rate, 0.6);
  addDrop(out, rate, { from: 330, to: 182, bend: 0.012, attack: 0.001, decay: 0.06, amp: 0.55 });
  addBurst(out, rate, { length: 0.5, mode: 'band', q: 0.6, f: (t) => 1500 + 1800 * drop(t, 0.03), gain: (t) => 0.9 * Math.min(1, t / 0.0008) * drop(t, 0.07), width: 0.7 }, rand);
  return taper(saturate(out, 1.6), rate, 0.1);
};
const clap = (rate: number, rand: Random): Channels => {
  const out = silence(rate, 0.5);
  for (const [at, amp] of [[0, 0.6], [0.011, 0.5], [0.023, 0.9]]) addBurst(out, rate, { at, length: 0.35, mode: 'band', q: 1.1, f: () => 1350, gain: (t) => amp * Math.min(1, t / 0.0006) * drop(t, at > 0.02 ? 0.065 : 0.006), width: 0.9 }, rand);
  return taper(out, rate, 0.1);
};
const hat = (rate: number, rand: Random, decay: number): Channels => {
  const out = silence(rate, decay * 6);
  addBurst(out, rate, { length: decay * 6, mode: 'high', f: () => 7200, gain: (t) => 0.5 * Math.min(1, t / 0.0008) * drop(t, decay), width: 0.5 }, rand);
  return taper(out, rate, decay);
};

/** Several detuned saws through a filter that closes: a section of strings playing one short note, or a synth bass. */
function bowed(rate: number, rand: Random, o: { f: number; length: number; attack: number; decay: number; bright: number; players?: number; sub?: number }): Channels {
  const out = silence(rate, o.length), players = o.players ?? 5, n = out[0].length;
  const voices = Array.from({ length: players }, (_, i) => ({ phase: rand(), step: o.f * 2 ** ((i - (players - 1) / 2) * 5.5 / 1200) / rate, pan: players > 1 ? 0.15 + 0.7 * i / (players - 1) : 0.5 }));
  for (const v of voices) for (let i = 0; i < n; i++) {
    const x = saw(v.phase, v.step) / players * 1.6;
    out[0][i] += x * (1 - v.pan); out[1][i] += x * v.pan;
    v.phase += v.step; if (v.phase >= 1) v.phase--;
  }
  for (const c of out) {
    let a = 0, b = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      if (i % 16 === 0) k = 1 - Math.exp(-2 * Math.PI * Math.min(rate * 0.4, o.f * 1.5 + o.bright * drop(t, o.decay * 0.7)) / rate);
      a += (c[i] - a) * k; b += (a - b) * k;
      c[i] = (b + (o.sub ?? 0) * Math.sin(2 * Math.PI * o.f * t)) * Math.min(1, t / o.attack) * drop(Math.max(0, t - o.attack), o.decay);
    }
  }
  return taper(out, rate, Math.min(0.03, o.length * 0.3));
}

/** A plucked string: a burst of noise running round a loop as long as one wave (Karplus and Strong, 1983). */
function pluck(rate: number, rand: Random, o: { f: number; ring: number; bright: number }): Channels {
  const out = silence(rate, Math.min(3, o.ring * 5)), period = rate / o.f, size = Math.floor(period - 0.6), part = period - 0.5 - size, c = (1 - part) / (1 + part);
  const line = new Float32Array(size), keep = Math.exp(-period / (o.ring * rate));
  let low = 0, sum = 0;
  for (let i = 0; i < size; i++) { low += (rand() * 2 - 1 - low) * o.bright; line[i] = low; sum += low; }
  for (let i = 0; i < size; i++) line[i] -= sum / size;
  let last = 0, x1 = 0, y1 = 0;
  for (let i = 0, p = 0; i < out[0].length; i++, p = (p + 1) % size) {
    const x = line[p], mean = (x + last) * 0.5 * keep, y = c * mean + x1 - c * y1;
    last = x; x1 = mean; y1 = y; line[p] = y;
    out[0][i] = x; out[1][i] = x;
  }
  return taper(out, rate, 0.2);
}

/** An electric piano: a sine bent by another, with a short metallic tine on the attack. */
function keys(rate: number, o: { f: number; hard: number; ring: number }): Channels {
  const out = silence(rate, o.ring * 4), w = 2 * Math.PI * o.f / rate;
  for (let i = 0; i < out[0].length; i++) {
    const t = i / rate, body = Math.min(1, t / 0.003) * drop(t, o.ring);
    const bend = 1.5 * o.hard * drop(t, o.ring * 0.4) * Math.sin(w * i) + 0.35 * o.hard * drop(t, 0.045) * Math.sin(w * 14 * i);
    const v = body * 0.5 * Math.sin(w * i + bend), sway = 0.12 * Math.sin(2 * Math.PI * 4.6 * t);
    out[0][i] = v * (1 - sway); out[1][i] = v * (1 + sway);
  }
  return taper(out, rate, 0.3);
}

/* ---- the desk ---- */

interface Session {
  rate: number; rand: Random; duration: number;
  beat: number; bar: number;
  /** Bars before the last chord, which lands on a downbeat and rings out. */
  bars: number;
  end: number;
  /** 0..1 on the way to the last chord. */
  along: (t: number) => number;
  /** Sustained voices. */
  stage: Stage;
  /** Makes an instrument once per name. */
  make(name: string, build: () => Channels): Channels;
  hit(sound: Channels, at: number, gain: number, o?: { pan?: number; send?: number }): void;
  /** Same as hit, with fading repeats. */
  echo(sound: Channels, at: number, gain: number, o: { pan?: number; send?: number; every: number; times: number }): void;
}

/** Chords as MIDI notes, one after another for `hold` bars each. */
const chordAt = (s: Session, chords: readonly (readonly number[])[], hold: number, t: number) => chords[Math.floor(Math.min(t, s.end - 1e-6) / (s.bar * hold)) % chords.length];

/** Each voice of the chord is one long tone that steps to its next note while it dips. */
function pad(s: Session, chords: readonly (readonly number[])[], last: readonly number[], o: { hold: number; type: OscillatorType; cutoff: (t: number) => number; gain: (t: number) => number; send: number }) {
  last.forEach((_, lane) => {
    for (const side of [-1, 1]) {
      const k = s.rand() * 500, length = s.bar * o.hold, dip = (t: number) => { const u = t % length; return smooth(0, 0.14, u) * (1 - smooth(length - 0.06, length, u)); };
      s.stage.tone(o.type, (t) => hertz((t >= s.end ? last : chordAt(s, chords, o.hold, t))[lane]) * (1 + side * 0.0022), {
        from: 0, to: s.duration, pan: side * (0.3 + 0.12 * lane), send: o.send, filters: [['lowpass', o.cutoff]],
        gain: (t) => o.gain(t) * (0.8 + 0.2 * wander(t * 0.6, k)) * (t < s.end ? 0.35 + 0.65 * dip(t) : smooth(s.end, s.end + 0.05, t) * drop(t - s.end, (s.duration - s.end) * 0.45)),
      });
    }
  });
}

/** Noise that climbs into a downbeat. */
function rise(s: Session, to: number, length: number, gain: number) {
  const from = Math.max(0, to - length), x = (t: number) => clamp((t - from) / (to - from));
  if (to - from < 0.3) return;
  s.stage.bed('white', { from, to, send: 0.3, filters: [['bandpass', (t) => 500 * 12 ** x(t), 1.4]], gain: (t) => gain * x(t) ** 2.4 });
}

/* ---- the four pieces ---- */

/** Where in the piece a bar lies, and the one or two bars before the finale that take a breath. */
function plan(s: Session) {
  const rest = s.bars >= 8 ? { from: Math.floor(s.bars * 0.62), to: Math.floor(s.bars * 0.62) + (s.bars >= 16 ? 2 : 1) } : { from: -1, to: -1 };
  return { rest, x: (bar: number) => (s.bars <= 2 ? 1 : bar / (s.bars - 1)), resting: (bar: number) => bar >= rest.from && bar < rest.to };
}

function* pulse(s: Session): Generator<void> {
  const { rest, x, resting } = plan(s), hold = s.bars >= 16 ? 2 : 1, step = s.beat / 4;
  const roots = [50, 46, 53, 48], thirds = [3, 4, 4, 4], line = [69, 70, 72, 67];
  const violin = (note: number, accent: boolean) => s.make(`v${note}${accent}`, () => bowed(s.rate, s.rand, { f: hertz(note), length: 0.5, attack: 0.006, decay: accent ? 0.13 : 0.085, bright: accent ? 8500 : 4200 }));
  const bass = (note: number) => s.make(`b${note}`, () => bowed(s.rate, s.rand, { f: hertz(note), length: 0.45, attack: 0.004, decay: 0.16, bright: 1500, players: 3, sub: 0.25 }));
  const taiko = s.make('taiko', () => drum(s.rate, s.rand, 62)), tom = s.make('tom', () => drum(s.rate, s.rand, 98)), beat = s.make('kick', () => kick(s.rate, s.rand, { to: 55, decay: 0.09, snap: 0.5 })), tick = s.make('tick', () => hat(s.rate, s.rand, 0.016));
  const boom = s.make('boom', () => impact(s.rate, s.rand, { size: 0.9, bright: 2600 }));
  const figure = [0, 0, 1, 2, 0, 0, 3, 0, 2, 0, 0, 3, 0, 1, 2, 1], strong = [0, 3, 6, 8, 11, 14];

  for (let bar = 0; bar < s.bars; bar++) {
    yield;
    const chord = Math.floor(bar / hold) % 4, root = roots[chord], tones = [0, 7, 12, 12 + thirds[chord]], p = x(bar), low = resting(bar), at = bar * s.bar;
    for (let i = 0; i < 16; i++) {
      const t = at + i * step, accent = strong.includes(i), feel = 0.9 + 0.1 * s.rand();
      s.hit(violin(root + tones[figure[i]], accent), t, (accent ? 0.7 : 0.36) * feel * (low ? 0.6 : 0.75 + 0.25 * p), { pan: -0.25, send: 0.22 });
      if (p > 0.45 && !low) s.hit(violin(root + 12 + tones[figure[(i + 4) % 16]], accent), t, (accent ? 0.42 : 0.18) * feel, { pan: 0.35, send: 0.28 });
      if (p > 0.3 && !low) s.hit(tick, t, (i % 4 === 2 ? 0.34 : 0.15) * feel, { pan: 0.3 });
      if (p > 0.15 && !low && i % 2 === 0) s.hit(bass(root - 12), t, 0.34 * (i % 8 === 0 ? 1 : 0.75) * feel);
      if (p > 0.15 && !low && [0, 6, 11].includes(i)) s.hit(taiko, t, i ? 0.3 : 0.48, { send: 0.2 });
      if (p > 0.45 && !low && i % 4 === 0) s.hit(beat, t, 0.34);
      if (p > 0.45 && !low && [3, 8, 14].includes(i)) s.hit(tom, t, 0.34 * feel, { pan: i === 8 ? -0.35 : 0.35, send: 0.2 });
    }
    if (low) s.hit(taiko, at, 0.5, { send: 0.3 });
    if (bar === 0 || bar === rest.to) s.hit(boom, at, bar ? 0.45 : 0.32, { send: 0.3 });
    // A run of drums hands over to the next section.
    if (bar + 1 === rest.to || (bar + 1 === s.bars && s.bars > 2)) for (let i = 8; i < 16; i++) s.hit(i % 3 ? tom : taiko, at + i * step, 0.16 + 0.05 * (i - 8), { pan: (i % 2 ? 1 : -1) * 0.3, send: 0.2 });
  }
  for (const to of [rest.to, s.bars]) if (to > 1) rise(s, to * s.bar, 2 * s.bar, 0.3);

  const grow = (t: number) => 0.35 + 0.65 * s.along(t);
  pad(s, roots.map((r, i) => [r - 12, r, r + 7, r + 12 + thirds[i]]), [38, 50, 57, 65], { hold, type: 'sawtooth', cutoff: (t) => 400 + 2200 * grow(t) ** 1.5, gain: (t) => 0.06 * grow(t), send: 0.3 });
  const sing = (t: number) => smooth(0.45, 0.6, s.along(t));
  pad(s, line.map((n) => [n, n + 12]), [74, 86], { hold, type: 'sawtooth', cutoff: () => 3800, gain: (t) => 0.05 * sing(t), send: 0.5 });

  s.hit(boom, s.end, 0.75, { send: 0.35 }); s.hit(taiko, s.end, 0.5, { send: 0.3 });
  for (const n of [38, 50, 57, 62, 65, 69]) s.hit(s.make(`end${n}`, () => bowed(s.rate, s.rand, { f: hertz(n), length: 2.4, attack: 0.006, decay: 0.6, bright: 7000 })), s.end, 0.34, { send: 0.35 });
}

function* drift(s: Session): Generator<void> {
  const { x } = plan(s), eighth = s.beat / 2, scale = [65, 67, 69, 72, 74, 77, 79, 81, 84];
  const chords = [[41, 53, 57, 64, 67], [45, 52, 55, 60, 64], [38, 53, 57, 60, 64], [46, 53, 57, 62, 65]];
  const bell = (note: number) => s.make(`d${note}`, () => { const out = silence(s.rate, 3.2); addGrain(out, s.rate, 0, { f: hertz(note), partials: BELL, attack: 0.004, decay: 0.55, amp: 0.5 }, s.rand); return out; });
  const soft = (note: number) => s.make(`k${note}`, () => keys(s.rate, { f: hertz(note), hard: 0.7, ring: 1.1 }));
  const heart = s.make('heart', () => kick(s.rate, s.rand, { to: 48, decay: 0.15, snap: 0.05 })), brush = s.make('brush', () => hat(s.rate, s.rand, 0.05));

  let spot = 4;
  for (let bar = 0; bar < s.bars; bar++) {
    yield;
    const at = bar * s.bar, chord = chords[bar % 4], p = x(bar);
    // A slow broken chord keeps time; the melody wanders over it and always comes back to the middle.
    [1, 2, 3, 4, 3, 2].forEach((lane, i) => s.hit(soft(chord[lane] + (lane === 1 ? 0 : 12)), at + i * eighth, (i ? 0.2 : 0.34) * (0.85 + 0.15 * s.rand()), { pan: (lane - 2.5) * 0.25, send: 0.5 }));
    for (let i = bar ? 0 : 4; i < 8; i++) {
      if (s.rand() > (i % 2 ? 0.16 : 0.34) + 0.12 * p) continue;
      spot = clamp(spot + Math.round((s.rand() - 0.5) * 4 + (4 - spot) * 0.25), 0, scale.length - 1);
      s.echo(bell(scale[spot]), at + i * eighth, 0.2 + 0.07 * s.rand(), { pan: s.rand() * 1.2 - 0.6, send: 0.7, every: s.beat * 0.75, times: 3 });
    }
    if (p > 0.35) { s.hit(heart, at, 0.36, { send: 0.1 }); s.hit(heart, at + 2.5 * s.beat, 0.22, { send: 0.1 }); }
    if (p > 0.5) for (let i = 1; i < 8; i += 2) s.hit(brush, at + i * eighth, 0.13 + 0.05 * s.rand(), { pan: 0.35, send: 0.4 });
  }
  const swell = (t: number) => smooth(0, 3, t + 1.2) * (0.7 + 0.3 * Math.sin(Math.PI * s.along(t)));
  pad(s, chords.map((c) => c.slice(1)), [53, 57, 64, 67], { hold: 1, type: 'sawtooth', cutoff: (t) => 480 + 1900 * swell(t) * (0.5 + 0.5 * wander(t * 0.25, 5)), gain: (t) => 0.06 * swell(t), send: 0.6 });
  pad(s, chords.map((c) => [c[0]]), [41], { hold: 1, type: 'triangle', cutoff: () => 400, gain: (t) => 0.09 * swell(t), send: 0.05 });
  s.stage.bed('pink', { from: 0, to: s.duration, filters: [['bandpass', (t) => 900 + 700 * wander(t * 0.2, 9), 0.7]], gain: (t) => 0.02 * (1 - smooth(s.end, s.duration, t)), send: 0.5 });
  [53, 60, 64, 67, 72, 76].forEach((n, i) => s.hit(soft(n), s.end + i * 0.09, 0.26 - i * 0.02, { pan: (i - 2.5) * 0.2, send: 0.6 }));
}

function* swagger(s: Session): Generator<void> {
  const { rest, resting } = plan(s), step = s.beat / 4, swing = step * 0.3;
  const time = (bar: number, i: number) => bar * s.bar + i * step + (i % 2 ? swing : 0);
  const bases = [36, 32, 41, 43], chords = [[51, 55, 58, 62], [51, 55, 60, 63], [51, 56, 60, 67], [50, 53, 58, 62]], blues = [72, 75, 77, 79, 82, 84];
  const low = s.make('kick', () => kick(s.rate, s.rand, { to: 50, decay: 0.19, snap: 0.25 })), crackSnare = s.make('snare', () => snare(s.rate, s.rand));
  const shut = s.make('shut', () => hat(s.rate, s.rand, 0.02)), loose = s.make('loose', () => hat(s.rate, s.rand, 0.11));
  const piano = (note: number, ring: number) => s.make(`p${note}${ring}`, () => keys(s.rate, { f: hertz(note), hard: 1.25, ring }));
  const bass = (note: number, length: number) => s.make(`b${note}${length}`, () => bowed(s.rate, s.rand, { f: hertz(note), length, attack: 0.006, decay: length * 0.55, bright: 1100, players: 1, sub: 0.55 }));

  for (let bar = 0; bar < s.bars; bar++) {
    yield;
    const c = bar % 4, thin = resting(bar), opening = bar === 0 && s.bars > 4, feel = () => 0.88 + 0.12 * s.rand();
    if (!thin) {
      for (const [i, loud] of [[0, 1], [7, 0.62], [10, 0.85], ...(c === 3 ? [[13, 0.5]] : [])]) if (!opening || i === 0) s.hit(low, time(bar, i), 0.62 * loud);
      if (!opening) { s.hit(crackSnare, time(bar, 8), 0.62, { send: 0.13 }); if (c % 2) s.hit(crackSnare, time(bar, 15), 0.12); }
      for (let i = 0; i < 16; i++) if (i % 2 === 0 || s.rand() < 0.3) s.hit(shut, time(bar, i), (i % 4 === 0 ? 0.36 : i % 2 ? 0.12 : 0.24) * feel(), { pan: 0.25 });
      if (c === 1 || c === 3) s.hit(loose, time(bar, 14), 0.17, { pan: 0.25, send: 0.08 });
      for (const [i, shift, length] of [[0, 0, 0.75], [7, 0, 0.3], [10, 0, 0.45], [14, [-2, -1, 2, -2][c], 0.25]]) if (!opening || i === 0) s.hit(bass(bases[c] + shift, length), time(bar, i), 0.5 * feel());
    } else s.hit(bass(bases[c], 0.75), time(bar, 0), 0.5);
    // Laid-back chords: the hand rolls a little.
    chords[c].forEach((n, k) => { s.hit(piano(n, 0.8), time(bar, 0) + (bar ? k * 0.009 : 0), 0.4 * feel(), { pan: (k - 1.5) * 0.22, send: 0.16 }); if (!thin) s.hit(piano(n, 0.28), time(bar, 6) + k * 0.006, 0.26 * feel(), { pan: (k - 1.5) * 0.22, send: 0.16 }); });
    if (bar >= Math.min(4, s.bars >> 1) && c % 2) {
      let spot = 1 + Math.floor(s.rand() * 4);
      for (const i of [3, 6, 9, 11, 12]) if (s.rand() < 0.62) { s.echo(piano(blues[spot], 0.34), time(bar, i), 0.26 * feel(), { pan: -0.35, send: 0.3, every: s.beat * 0.75, times: 2 }); spot = clamp(spot + (s.rand() < 0.5 ? -1 : 1), 0, 5); }
    }
    if (bar + 1 === rest.to) for (const i of [12, 13, 14, 15]) s.hit(crackSnare, time(bar, i), 0.14 + 0.1 * (i - 12));
  }
  // The record it was taken from.
  s.stage.grains({ from: 0, to: s.duration - 0.3, max: 9, grain: (_, r) => ({ f: 1500 * 4 ** r(), q: 1.5, decay: 0.0006 + 0.0012 * r(), amp: 0.1 + 0.6 * r() ** 4, pan: r() - 0.5 }) }, { gain: 0.07 });
  s.stage.bed('pink', { from: 0, to: s.duration, filters: [['highpass', 700], ['lowpass', 5200]], gain: (t) => 0.011 * (1 - smooth(s.end, s.duration, t)) });
  s.hit(low, s.end, 0.62); s.hit(bass(36, 0.75), s.end, 0.6); s.hit(loose, s.end, 0.2, { pan: 0.25, send: 0.2 });
  [51, 55, 58, 62, 67].forEach((n, k) => s.hit(piano(n, 1.3), s.end + k * 0.014, 0.4, { pan: (k - 2) * 0.2, send: 0.25 }));
}

function* lift(s: Session): Generator<void> {
  const { rest, x, resting } = plan(s), step = s.beat / 4;
  const chords = [[50, 57, 62, 66, 69], [49, 57, 61, 64, 69], [47, 54, 62, 66, 71], [43, 55, 62, 67, 71]], bases = [38, 33, 35, 31], tune = [78, 76, 76, 73, 74, 78, 79, 74];
  const string = (note: number, bright: number) => s.make(`s${note}${bright}`, () => pluck(s.rate, s.rand, { f: hertz(note), ring: 0.5, bright }));
  const bass = (note: number) => s.make(`b${note}`, () => bowed(s.rate, s.rand, { f: hertz(note), length: 0.4, attack: 0.004, decay: 0.15, bright: 1200, players: 1, sub: 0.45 }));
  const bell = (note: number) => s.make(`g${note}`, () => { const out = silence(s.rate, 2); addGrain(out, s.rate, 0, { f: hertz(note), partials: BELL, attack: 0.002, decay: 0.34, amp: 0.5 }, s.rand); return out; });
  const thud = s.make('kick', () => kick(s.rate, s.rand, { to: 52, decay: 0.13, snap: 0.3 })), hands = s.make('clap', () => clap(s.rate, s.rand)), shut = s.make('shut', () => hat(s.rate, s.rand, 0.018)), loose = s.make('loose', () => hat(s.rate, s.rand, 0.07));
  const order = [0, 2, 3, 1, 4, 2, 3, 2, 1, 3, 4, 2, 3, 1, 4, 3];

  for (let bar = 0; bar < s.bars; bar++) {
    yield;
    const c = bar % 4, chord = chords[c], p = x(bar), low = resting(bar), at = bar * s.bar, last = bar >= rest.to && rest.to > 0;
    for (let i = 0; i < 16; i++) {
      const t = at + i * step, feel = 0.82 + 0.18 * s.rand(), lead = i % 4 === 0 || i % 16 === 6 || i % 16 === 14;
      if (p > 0.2 || i % 2 === 0) s.hit(string(chord[order[i]] + 12, p > 0.5 && !low ? 0.75 : 0.45), t, (lead ? 0.62 : 0.38) * feel, { pan: (i % 2 ? 1 : -1) * (0.2 + 0.25 * s.rand()), send: 0.24 });
      if (p > 0.28 && !low) { if (i % 4 === 0) s.hit(thud, t, 0.48); if (i % 2 === 0) s.hit(bass(bases[c]), t, (i % 4 ? 0.36 : 0.24) * feel); }
      if (p > 0.42 && !low) { if (i % 8 === 4) s.hit(hands, t, 0.36, { send: 0.18 }); if (i % 4 === 2) s.hit(loose, t, 0.2 * feel, { pan: 0.2 }); else s.hit(shut, t, 0.1 * feel, { pan: -0.2 }); }
      if (bar + 1 === rest.to && i >= 8) s.hit(hands, t, 0.05 + 0.03 * (i - 8), { send: 0.15 });
    }
    s.hit(string(chord[0], 0.5), at, 0.55, { send: 0.15 });
    if (last || (rest.to < 0 && p > 0.5)) for (const [i, k] of [[0, 0], [6, 1]]) s.echo(bell(tune[(c * 2 + k) % 8]), at + i * step, 0.2, { pan: 0.3 - 0.6 * k, send: 0.5, every: s.beat * 0.75, times: 3 });
  }
  for (const to of [rest.to, s.bars]) if (to > 1) rise(s, to * s.bar, 2 * s.bar, 0.2);
  // The pad ducks under every kick, which is what makes it move.
  const pump = (t: number) => { const bar = Math.floor(t / s.bar); return t < s.end && x(bar) > 0.28 && !resting(bar) ? 1 - 0.6 * drop(t % s.beat, 0.13) : 1; };
  const open = (t: number) => smooth(0.05, 0.9, s.along(t));
  pad(s, chords.map((c) => c.slice(1)), [57, 62, 66, 69], { hold: 1, type: 'sawtooth', cutoff: (t) => 450 + 2400 * open(t) ** 1.6, gain: (t) => (0.02 + 0.035 * open(t)) * pump(t), send: 0.35 });

  s.hit(thud, s.end, 0.75, { send: 0.15 }); s.hit(hands, s.end, 0.3, { send: 0.4 }); s.hit(bass(38), s.end, 0.5);
  [50, 57, 62, 66, 69, 74, 78].forEach((n, i) => s.hit(s.make(`e${n}`, () => pluck(s.rate, s.rand, { f: hertz(n), ring: 1, bright: 0.7 })), s.end + i * 0.016, 0.5, { pan: (i - 3) * 0.18, send: 0.35 }));
  s.hit(bell(86), s.end + 0.11, 0.2, { send: 0.7 });
}

interface Piece { /** Brings all pieces to the same loudness. */ level: number; /** The least time the last chord gets to ring. */ ring: number }
/** Pieces played on the desk above. */
interface Bed extends Piece { /** Yields at every bar. */ play: (s: Session) => Generator<void>; /** Lift of the top end in dB. */ air: number }
/** Pieces that follow a story by themselves. */
interface Tale extends Piece { song: Song }

const PIECES: Record<string, Bed | Tale> = {
  pulse: { play: pulse, air: 3, level: 0.79, ring: 1.8 }, drift: { play: drift, air: 4, level: 1.16, ring: 2.6 },
  swagger: { play: swagger, air: 3, level: 0.78, ring: 1.6 }, lift: { play: lift, air: 0, level: 0.84, ring: 1.8 },
  phonk: { song: SONGS.phonk, level: 0.38, ring: 1.8 }, funk: { song: SONGS.funk, level: 0.43, ring: 1.8 },
};

/** The simple way through a story, for pieces that were not written for one: silence in a hush, further away while it is tense. */
function follow(out: Channels, rate: number, cues: readonly Cue[]) {
  const marks = [{ at: -1, mood: 'tense' as Mood }, ...cues.filter((c) => Number.isFinite(c.at)).sort((a, b) => a.at - b.at)], glide = 1 - Math.exp(-1 / (0.018 * rate));
  const start = marks.filter((m) => m.at <= 0).at(-1)?.mood;
  for (const x of out) for (let i = 0, k = 0, gain = start === 'hush' ? 0 : start === 'tense' ? 0.7 : 1, open = start === 'tense' ? 0 : 1, a = 0, b = 0; i < x.length; i++) {
    while (k + 1 < marks.length && marks[k + 1].at * rate <= i) k++;
    const mood = marks[k].mood;
    gain += ((mood === 'hush' ? 0 : mood === 'tense' ? 0.7 : 1) - gain) * glide; open += ((mood === 'tense' ? 0 : 1) - open) * glide;
    a += (x[i] - a) * 0.14; b += (a - b) * 0.14;
    x[i] = (b + (x[i] - b) * open) * (gain < 1e-4 ? 0 : gain);
  }
}

/** These songs are pressed against the ceiling; this puts them next to the others. */
const TAPE = 0.4;
/**
 * Renders a score of exactly `duration` seconds. Beats fall on multiples of 60 / bpm from the first sample. Cues arrange
 * it to a story: every cue but 'hush' starts the beat of phonk and funk afresh, so a drop lands exactly where it is asked for.
 */
export async function renderScore(id: string, duration: number, seed: number, sampleRate = 48000, cues?: readonly Cue[]): Promise<AudioBuffer> {
  const about = SCORES.find((s) => s.id === id);
  if (!about) throw new RangeError(`There is no score called "${id}".`);
  if (id in TAPES) {
    const n = Math.max(1, Math.round(duration * sampleRate)), mix = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate }), made = montagem(duration, arrange(duration, cues), sampleRate, {}, seed, id as SongId), fade = Math.min(0.6, duration * 0.2);
    made.forEach((c, k) => { const to = mix.getChannelData(k); for (let i = 0; i < n; i++) to[i] = (c[i] ?? 0) * TAPE * smooth(0, 1, (duration - i / sampleRate) / fade); }); limit([mix.getChannelData(0), mix.getChannelData(1)], sampleRate, CEILING, 0.12); return mix;
  }
  const piece = PIECES[id], length = Math.max(1, Math.round(duration * sampleRate)), beat = 60 / about.bpm, bar = beat * 4;
  const finish = (mix: AudioBuffer, out: Channels) => {
    const fade = Math.min(1.2, duration * 0.2);
    for (const c of out) for (let i = 0; i < length; i++) c[i] *= piece.level * smooth(0, 1, (duration - i / sampleRate) / fade);
    limit(out, sampleRate, CEILING, 0.12);
    return mix;
  };
  if ('song' in piece) {
    const mix = new AudioBuffer({ numberOfChannels: 2, length, sampleRate }), made = await compose(piece.song, { id, duration, ring: piece.ring, bpm: about.bpm, seed, rate: sampleRate, cues });
    made.forEach((c, i) => mix.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    return finish(mix, [mix.getChannelData(0), mix.getChannelData(1)]);
  }
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  // Too short for a bar and an ending: just the last chord.
  const bars = duration < bar + 1 ? 0 : Math.max(1, Math.floor((duration - piece.ring) / bar + 1e-6)), end = bars * bar;

  const main = ctx.createGain(), send = ctx.createGain(), hall = ctx.createConvolver(), back = ctx.createGain(), floor = ctx.createBiquadFilter(), air = ctx.createBiquadFilter();
  hall.buffer = material(ctx).reverb;
  floor.type = 'highpass'; floor.frequency.value = 28; floor.Q.value = -3;
  air.type = 'highshelf'; air.frequency.value = 2400; air.gain.value = piece.air;
  back.gain.value = 0.8;
  send.connect(hall).connect(back).connect(floor);
  main.connect(floor).connect(air).connect(ctx.destination);

  const dry = silence(sampleRate, duration), wet = silence(sampleRate, duration), made = new Map<string, Channels>();
  const desk = board(ctx, main, send, { when: 0, offset: 0, duration, tail: 0, seed });
  const session: Session = {
    rate: sampleRate, rand: random(seedFor(seed, id)), duration, beat, bar, bars, end, along: (t) => (end ? clamp(t / end) : 1),
    stage: desk.stage(id, 1, 1),
    make(name, build) { let sound = made.get(name); if (!sound) made.set(name, sound = build()); return sound; },
    hit(sound, at, gain, { pan = 0, send: wetness = 0 } = {}) {
      const start = Math.round(at * sampleRate), n = Math.min(sound[0].length, dry[0].length - start);
      for (let c = 0; c < 2; c++) {
        const g = gain * Math.cos((c ? 1 - pan : 1 + pan) * Math.PI / 4) * Math.SQRT2, from = sound[c], to = dry[c], room = wet[c];
        for (let i = 0; i < n; i++) to[start + i] += from[i] * g;
        if (wetness) for (let i = 0; i < n; i++) room[start + i] += from[i] * g * wetness;
      }
    },
    echo(sound, at, gain, o) { for (let i = 0; i <= o.times; i++) if (at + i * o.every < duration) session.hit(sound, at + i * o.every, gain * 0.42 ** i, { send: o.send, pan: (o.pan ?? 0) * (i % 2 ? -1 : 1) }); },
  };
  // Writing notes is plain arithmetic on the main thread, so the page gets a turn between bars.
  let mark = performance.now();
  for (const _ of piece.play(session)) if (performance.now() - mark > 12) { await breathe(); mark = performance.now(); }

  for (const [channels, to] of [[dry, main], [wet, send]] as const) {
    const source = ctx.createBufferSource(), buffer = ctx.createBuffer(2, channels[0].length, sampleRate);
    channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    source.buffer = buffer; source.connect(to); source.start(0);
  }
  const mix = await ctx.startRendering(), out: Channels = [mix.getChannelData(0), mix.getChannelData(1)];
  if (cues?.length) follow(out, sampleRate, cues);
  return finish(mix, out);
}
