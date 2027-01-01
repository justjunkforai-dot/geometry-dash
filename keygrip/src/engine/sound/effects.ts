import { clamp, smooth } from '../math.ts';
import { wander } from './random.ts';
import type { Random } from './random.ts';
import type { Curve, Stage } from './stage.ts';
import { BELL, GLASS, addBurst, addDrop, addGrain, crack, impact, saturate, silence, taper, thunder } from './synth.ts';
import type { Grain } from './synth.ts';

type Recipe = (s: Stage) => void;

/* ---- shared gestures ---- */

/** Rises to 1 at `peak` and falls away, both exponential, which is how the ear likes it. */
const swell = (t: number, peak: number, rise: number, fall: number) => Math.exp(t < peak ? (t - peak) / rise : (peak - t) / fall);
const between = (rand: Random, a: number, b: number) => a + (b - a) * rand();
/** Evenly spread in octaves. */
const pitch = (rand: Random, low: number, high: number) => low * (high / low) ** rand();
const anywhere = (rand: Random, width = 0.9) => (rand() * 2 - 1) * width;
const PENTATONIC = [0, 2, 4, 7, 9];
const note = (base: number, degree: number) => base * 2 ** (Math.floor(degree / 5) + PENTATONIC[((degree % 5) + 5) % 5] / 12);

/** Two gusting layers, one on each side, that never move together. Wind is movement: without gusts it is just hiss. */
function wind(s: Stage, o: { low: number; high: number; gain: Curve; rate?: number; howl?: number; color?: 'pink' | 'brown'; from?: number }) {
  const { rate = 0.7, howl = 0, color = 'pink', from } = o, level = (t: number) => (typeof o.gain === 'number' ? o.gain : o.gain(t));
  for (const side of [-0.6, 0.6]) {
    const k = s.rand() * 500, gust = (t: number) => smooth(0.15, 0.85, wander(t * rate, k)), tone = (t: number) => o.low * (o.high / o.low) ** gust(t);
    s.bed(color, { from, pan: side, send: 0.12, filters: [['highpass', o.low * 0.7], ['bandpass', tone, 1.1], ['lowpass', (t) => 2.2 * tone(t)]], gain: (t) => level(t) * (0.22 + 1.1 * gust(t) ** 1.4) });
    if (howl) s.bed('pink', { from, pan: side * 0.7, send: 0.5, filters: [['bandpass', (t) => 1.35 * tone(t), 22], ['bandpass', (t) => 1.35 * tone(t), 8]], gain: (t) => 5 * level(t) * howl * gust(t) ** 2.2 });
  }
}

/** Fire snaps: mostly dry ticks, now and then a fat pop. They come in clusters. */
function crackle(s: Stage, o: { max: number; gain: number; from?: number; density?: (t: number) => number }) {
  const k = s.rand() * 500;
  s.grains({
    from: o.from, max: o.max,
    density: (t) => wander(t * 2.2, k) ** 2.4 * (o.density?.(t) ?? 1),
    grain: (_, r) => (r() < 0.1
      ? { f: pitch(r, 250, 900), q: 1.6, decay: between(r, 0.008, 0.022), amp: between(r, 0.25, 0.6), pan: anywhere(r, 0.6) }
      : { f: pitch(r, 1100, 6500), q: 1.8, decay: between(r, 0.0008, 0.004), amp: 0.6 * r() ** 2 + 0.1, pan: anywhere(r, 0.8) }),
  }, { gain: o.gain, send: 0.14 });
}

/** A bubble is a sine that chirps upwards as it shrinks. */
const bubble = (r: Random, low: number, high: number, amp = 1): Grain => {
  const f = pitch(r, low, high);
  return { f, glide: between(r, 2, 7), attack: 0.004, decay: 9 / f + 0.008, amp: amp * between(r, 0.25, 1), pan: anywhere(r, 0.7) };
};

/** Stretched tones of an inharmonic body, swelling together and beating slowly. */
function ring(s: Stage, o: { base: number; ratios: readonly number[]; gain: (t: number) => number; send: number; spread?: number; bend?: (t: number) => number }) {
  o.ratios.forEach((ratio, i) => {
    for (const side of [-1, 1]) {
      const k = s.rand() * 500, detune = 1 + side * 0.0016 * (1 + s.rand());
      s.tone('sine', o.bend ? (t) => o.base * ratio * detune * o.bend!(t) : o.base * ratio * detune, {
        pan: side * (o.spread ?? 0.6) * ((i + 1) / o.ratios.length), send: o.send,
        gain: (t) => o.gain(t) * (0.6 + 0.4 * wander(t * 1.1, k)) / (1 + i * 0.7),
      });
    }
  });
}

/** Rising tension that stops just before `at`, so the hit lands in a small hole. */
function riser(s: Stage, at: number, gain: number) {
  const to = at - Math.min(0.05, at * 0.12), x = (t: number) => clamp(t / to);
  if (to < 0.08) return;
  const climb = (t: number) => gain * (0.04 + 0.96 * x(t) ** 2.6);
  s.bed('white', { from: 0, to, send: 0.25, filters: [['bandpass', (t) => 250 * 18 ** x(t), 1.8]], gain: (t) => 0.8 * climb(t) });
  s.bed('pink', { from: 0, to, filters: [['bandpass', (t) => 120 * 9 ** x(t), 1.2]], phaser: (t) => 300 * 10 ** x(t), gain: (t) => 0.9 * climb(t) });
  for (const side of [-1, 1]) s.tone('sawtooth', (t) => (55 + side * 0.4) * 2 ** (1.6 * x(t) ** 1.5), { from: 0, to, pan: side * 0.5, send: 0.2, filters: [['lowpass', (t) => 180 * 9 ** x(t), 1]], gain: (t) => 0.16 * climb(t) });
}

function strike(s: Stage, at: number, o: { size: number; bright: number; gain: number; send?: number }) {
  s.play(at, impact(s.rate, s.rand, o), { gain: o.gain, send: o.send ?? 0.3 });
}

/** Loose pieces coming down after a hit, fewer and smaller as they go. */
function debris(s: Stage, at: number, o: { max: number; fall: number; gain: number; grain: (r: Random) => Grain }) {
  s.grains({ from: at, max: o.max, density: (t) => Math.exp(-(t - at) / o.fall), grain: (t, r) => {
    const g = o.grain(r);
    return { ...g, amp: g.amp * (0.15 + 0.85 * Math.exp((at - t) / o.fall)) };
  } }, { gain: o.gain, send: 0.3 });
}

const rubble = (r: Random): Grain => ({ f: pitch(r, 130, 1900), q: 2.2, decay: between(r, 0.006, 0.035), amp: r() ** 1.8 + 0.05, pan: anywhere(r) });
const glassPiece = (r: Random): Grain => ({ f: pitch(r, 1900, 7600), partials: GLASS, decay: between(r, 0.015, 0.16), amp: 0.8 * r() ** 2 + 0.05, pan: anywhere(r) });

/** Held digital tones that jump to a new value on a grid. */
function stepped(s: Stage, o: { every: number; chance: number; from?: number; to?: number; gain: number; send?: number; grain: (r: Random, t: number) => Grain }) {
  const from = o.from ?? 0, to = o.to ?? s.duration, out = silence(s.rate, Math.min(to + 0.5, s.end) - from);
  for (let t = from; t < to; t += o.every) {
    const hit = s.rand() < o.chance, g = o.grain(s.rand, t);
    if (hit) addGrain(out, s.rate, t - from, g, s.rand);
  }
  s.play(from, out, { gain: o.gain, send: o.send ?? 0.12 });
}

/* ---- one recipe per effect ---- */

const rain = (weight: number): Recipe => (s) => {
  for (const side of [-0.5, 0.5]) {
    const k = s.rand() * 500, sheet = (t: number) => 0.6 + 0.8 * wander(t * 0.9, k);
    s.bed('white', { pan: side, filters: [['highpass', 1100], ['lowpass', (t) => 4200 + 4200 * wander(t * 0.9, k)]], gain: (t) => 0.2 * weight * sheet(t), send: 0.05 });
  }
  s.bed('pink', { filters: [['highpass', 180], ['bandpass', 520, 0.6]], gain: 0.24 * weight, send: 0.05 });
  s.grains({ max: 240 * weight, grain: (_, r) => ({ f: pitch(r, 2200, 8000), q: 2, decay: between(r, 0.0006, 0.003), amp: 0.5 * r() ** 2.5 + 0.02, pan: anywhere(r, 1) }) }, { gain: 0.55, send: 0.1 });
  s.grains({ max: 22 * weight, grain: (_, r) => ({ f: pitch(r, 700, 2600), glide: between(r, 3, 12), attack: 0.001, decay: between(r, 0.006, 0.018), amp: 0.5 * r() ** 2 + 0.05, pan: anywhere(r, 0.9) }) }, { gain: 0.3, send: 0.25 });
};

const fireBed = (s: Stage, level: (t: number) => number) => {
  const a = s.rand() * 500, b = s.rand() * 500;
  // Turbulence: flames flap several times a second, the whole fire breathes much slower.
  const flap = (t: number, k: number) => (0.45 + 0.75 * wander(t * 7, k)) * (0.6 + 0.5 * wander(t * 0.7, k + 50));
  s.bed('brown', { pan: -0.25, filters: [['lowpass', (t) => 130 + 260 * wander(t * 5, a)]], gain: (t) => 0.55 * level(t) * flap(t, a), send: 0.05 });
  s.bed('pink', { pan: 0.25, filters: [['bandpass', (t) => 350 + 500 * wander(t * 6, b), 0.7]], gain: (t) => 0.75 * level(t) * flap(t, b), send: 0.08 });
  s.bed('white', { filters: [['bandpass', 2600, 0.6]], gain: (t) => 0.1 * level(t) * flap(t, a + 90) });
};

const flat = () => 1;

export const RECIPES: Record<string, { level: number; play: Recipe }> = {
  snow: { level: 0.31, play: (s) => {
    wind(s, { low: 260, high: 900, gain: 0.6, howl: 0.35, rate: 0.55 });
    s.bed('white', { filters: [['highpass', 5200]], gain: 0.018 });
  } },
  rain: { level: 0.34, play: rain(1) },
  storm: { level: 0.3, play: (s) => {
    rain(1.5)(s);
    wind(s, { low: 190, high: 1100, gain: 1.3, howl: 0.5, rate: 0.9 });
    s.bed('brown', { filters: [['lowpass', 110]], gain: 0.3 });
  } },
  embers: { level: 0.7, play: (s) => {
    s.bed('pink', { filters: [['bandpass', 300, 0.6]], gain: 0.06 });
    crackle(s, { max: 26, gain: 0.5 });
  } },
  dust: { level: 0.28, play: (s) => wind(s, { low: 420, high: 1700, gain: 0.4, rate: 0.5 }) },
  ash: { level: 0.34, play: (s) => wind(s, { low: 120, high: 460, gain: 0.7, rate: 0.5, color: 'brown' }) },
  petals: { level: 0.39, play: (s) => {
    wind(s, { low: 480, high: 1700, gain: 0.22, rate: 0.6 });
    s.grains({ from: Math.min(0.25, s.duration * 0.1), max: 1.7, grain: (_, r) => ({ f: note(523.25, Math.floor(r() * 10)), partials: BELL, attack: 0.003, decay: between(r, 0.35, 0.8), amp: between(r, 0.25, 0.7), pan: anywhere(r, 0.7) }) }, { gain: 0.09, send: 0.9 });
  } },
  confetti: { level: 0.51, play: (s) => {
    const at = 0.08 * s.duration, pop = silence(s.rate, 0.5);
    addBurst(pop, s.rate, { length: 0.3, mode: 'low', f: (t) => 500 + 6500 * Math.exp(-t / 0.02), gain: (t) => 1.3 * Math.min(1, t / 0.0008) * Math.exp(-t / 0.026), width: 0.4 }, s.rand);
    addDrop(pop, s.rate, { from: 420, to: 95, bend: 0.016, attack: 0.001, decay: 0.05, amp: 0.9 });
    s.play(at, taper(saturate(pop, 1.6), s.rate, 0.1), { gain: 0.75, send: 0.25 });
    s.bed('white', { from: at, filters: [['bandpass', (t) => 2600 + 1800 * Math.exp(-(t - at) / 0.25), 0.8]], gain: (t) => 0.3 * Math.exp(-(t - at) / 0.2) });
    const settle = Math.max(1.2, s.duration * 0.45);
    s.grains({ from: at + 0.03, max: 170, density: (t) => (0.12 + 0.88 * Math.exp(-(t - at) / settle)), grain: (_, r) => ({ f: pitch(r, 1500, 6500), q: 1.3, attack: 0.002, decay: between(r, 0.002, 0.012), amp: 0.6 * r() ** 2 + 0.05, pan: anywhere(r, 1) }) }, { gain: 0.17, send: 0.1 });
  } },
  fireflies: { level: 0.49, play: (s) => {
    s.bed('pink', { filters: [['highpass', 150], ['bandpass', 420, 0.5]], gain: 0.045 });
    for (const [f, pan, every, pulses] of [[4150, -0.65, 0.62, 3], [4620, 0.5, 0.79, 4], [3780, 0.1, 1.13, 3]]) {
      const out = silence(s.rate, s.duration);
      for (let t = 0.1 + s.rand() * every; t < s.duration - 0.15; t += every * between(s.rand, 0.94, 1.06)) {
        const loud = between(s.rand, 0.5, 1);
        for (let i = 0; i < pulses; i++) addGrain(out, s.rate, t + i * 0.036, { f, attack: 0.008, decay: 0.0065, amp: loud, pan, glide: -0.6 }, s.rand);
      }
      s.play(0, out, { gain: 0.1, send: 0.35 });
    }
  } },
  bubbles: { level: 0.39, play: (s) => {
    const k = s.rand() * 500;
    s.bed('brown', { filters: [['lowpass', (t) => 240 + 180 * wander(t * 0.8, k), 1.4]], gain: 0.3 });
    s.bed('pink', { filters: [['bandpass', (t) => 420 + 260 * wander(t * 1.1, k + 7), 3]], gain: 0.16, send: 0.3 });
    s.grains({ max: 34, density: (t) => 0.1 + 0.9 * wander(t * 1.2, k + 20) ** 2, grain: (_, r) => bubble(r, 260, 1500) }, { gain: 0.2, send: 0.35, filters: [['lowpass', 2200]] });
  } },
  fog: { level: 0.28, play: (s) => {
    wind(s, { low: 85, high: 300, gain: 0.8, rate: 0.35, color: 'brown', howl: 0.3 });
  } },
  rays: { level: 0.18, play: (s) => {
    for (const [i, f] of [220, 329.63, 440, 554.37, 659.26].entries()) {
      const k = s.rand() * 500;
      s.tone('triangle', f * (1 + (i % 2 ? 1 : -1) * 0.0012), { pan: (i - 2) * 0.3, send: 0.7, filters: [['lowpass', 1500]], gain: (t) => 0.09 * smooth(0, Math.min(1.2, s.duration * 0.3), t) * (0.35 + 0.65 * wander(t * 0.5, k)) });
    }
    s.grains({ max: 7, grain: (_, r) => ({ f: note(1760, Math.floor(r() * 8)), attack: 0.06, decay: 0.22, amp: between(r, 0.2, 0.6), pan: anywhere(r) }) }, { gain: 0.035, send: 1 });
  } },
  relight: { level: 0.27, play: (s) => {
    const x = (t: number) => Math.sin(Math.PI * clamp(t / s.duration)) ** 1.5, side = (t: number) => -0.8 + 1.6 * clamp(t / s.duration);
    s.bed('pink', { filters: [['bandpass', (t) => 700 * 8 ** x(t), 5]], gain: (t) => 0.1 + 0.4 * x(t), pan: side, send: 0.5 });
    ring(s, { base: 880, ratios: [1, 1.5, 2, 3.01], gain: (t) => 0.05 * x(t), send: 0.8, bend: (t) => 2 ** (0.12 * x(t)) });
    s.grains({ max: 16, density: x, grain: (_, r) => ({ f: note(1760, Math.floor(r() * 9)), attack: 0.01, decay: 0.16, amp: between(r, 0.2, 0.7), pan: anywhere(r) }) }, { gain: 0.05, send: 0.9 });
  } },
  lightning: { level: 0.67, play: (s) => {
    s.bed('brown', { filters: [['lowpass', 100]], gain: 0.25 });
    for (const [i, p] of [0.22, 0.55, 0.62].entries()) {
      const at = p * s.duration, size = [1, 0.85, 0.7][i];
      s.play(at, crack(s.rate, s.rand), { gain: 0.85 * size, pan: [-0.25, 0.3, 0.1][i], send: 0.35 });
      s.play(at + 0.25, thunder(s.rate, s.rand, 2.6 + 1.4 * size), { gain: 0.75 * size, pan: [-0.2, 0.25, 0][i], send: 0.3 });
    }
  } },
  neon: { level: 0.41, play: (s) => {
    const k = s.rand() * 500;
    // A tube that never burns quite evenly.
    const flicker = (t: number) => (wander(t * 11, k) > 0.24 ? 1 : 0.35) * (0.85 + 0.15 * wander(t * 3, k + 4));
    s.tone('sawtooth', 120, { filters: [['lowpass', 900]], gain: (t) => 0.1 * flicker(t) });
    s.tone('sawtooth', 120.4, { pan: 0.4, filters: [['bandpass', 1900, 1.5]], gain: (t) => 0.12 * flicker(t), send: 0.1 });
    s.tone('sine', 240, { pan: -0.3, gain: (t) => 0.03 * flicker(t) });
    s.grains({ max: 30, density: (t) => (flicker(t) < 0.5 ? 1 : 0.04), grain: (_, r) => ({ f: pitch(r, 2500, 7000), q: 2, decay: 0.002, amp: between(r, 0.3, 1), pan: anywhere(r, 0.4) }) }, { gain: 0.3, send: 0.1 });
  } },
  police: { level: 0.34, play: (s) => {
    const mid = s.duration * 0.5, near = (t: number) => 1 / (1 + ((t - mid) / Math.max(1, s.duration * 0.28)) ** 2);
    const doppler = (t: number) => 1 - 0.045 * Math.tanh((t - mid) / Math.max(0.5, s.duration * 0.16));
    const wail = (t: number) => (620 + 520 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (t / 3.1 + 0.12))) ** 0.8) * doppler(t);
    const pan = (t: number) => 0.8 * Math.tanh((t - mid) / Math.max(0.6, s.duration * 0.25));
    // Mostly echo between buildings: the source itself stays far away.
    s.tone('sawtooth', wail, { pan, send: 0.9, filters: [['bandpass', 950, 0.9], ['lowpass', (t) => 1100 + 1100 * near(t)]], gain: (t) => 0.05 + 0.16 * near(t) });
    s.tone('triangle', (t) => wail(t) * 1.006, { pan: (t) => -pan(t) * 0.5, send: 1, filters: [['lowpass', 1100]], gain: (t) => 0.02 + 0.05 * near(t) });
    s.bed('brown', { filters: [['lowpass', 240]], gain: 0.13 });
  } },
  nightfall: { level: 0.28, play: (s) => {
    const x = (t: number) => clamp(t / s.duration), dark = (t: number) => 700 * 0.2 ** x(t);
    for (const [f, side] of [[55, -0.5], [55.35, 0.5], [82.4, 0.25], [110.5, -0.3]]) s.tone('sawtooth', (t) => f * 2 ** (-0.16 * x(t)), { pan: side, send: 0.3, filters: [['lowpass', dark, 1]], gain: (t) => 0.13 * smooth(0, 0.5, x(t) + 0.1) * 55 / f ** 0.9 });
    wind(s, { low: 120, high: 320, gain: 0.35, color: 'brown', rate: 0.4 });
  } },
  freeze: { level: 0.36, play: (s) => {
    const peak = 0.7 * s.duration, rise = (t: number) => clamp(t / peak), after = (t: number) => (t < peak ? 1 : Math.exp(-(t - peak) / 0.35));
    s.grains({ max: 110, density: (t) => (0.06 + 0.94 * rise(t) ** 2) * after(t), grain: (t, r) => ({ f: pitch(r, 1400 + 900 * rise(t), 8500), q: 7, decay: between(r, 0.001, 0.009), amp: r() ** 2 + 0.06, pan: anywhere(r) }) }, { gain: 0.3, send: 0.3 });
    s.grains({ max: 5, density: (t) => rise(t) * after(t), grain: (_, r) => ({ f: pitch(r, 180, 520), glide: between(r, -5, 3), attack: 0.002, decay: between(r, 0.02, 0.06), amp: between(r, 0.3, 0.8), pan: anywhere(r, 0.6) }) }, { gain: 0.16, send: 0.5 });
    s.bed('white', { filters: [['bandpass', (t) => 3800 + 3600 * rise(t), 1.4]], gain: (t) => 0.13 * swell(t, peak, s.duration * 0.2, 0.3), send: 0.25 });
    ring(s, { base: 1318.5, ratios: [1, 1.502, 2.26, 3.37], gain: (t) => 0.1 * swell(t, peak, s.duration * 0.13, 0.45), send: 0.7 });
    const lock = silence(s.rate, 1.4);
    for (const f of [1318.5, 1980, 2979]) addGrain(lock, s.rate, 0, { f, partials: GLASS, decay: 0.28, amp: 0.3, pan: anywhere(s.rand, 0.5) }, s.rand);
    s.play(peak, lock, { gain: 0.22, send: 0.7 });
  } },
  gold: { level: 0.35, play: (s) => {
    const x = (t: number) => clamp(t / s.duration);
    s.grains({ max: 26, density: (t) => 0.25 + 0.75 * x(t), grain: (t, r) => ({ f: note(440, Math.floor(x(t) * 12 + r() * 6)), partials: BELL, attack: 0.004, decay: between(r, 0.12, 0.4), amp: between(r, 0.2, 0.7), pan: anywhere(r) }) }, { gain: 0.09, send: 0.7 });
    ring(s, { base: 220, ratios: [1, 1.5, 2, 2.52, 4], gain: (t) => 0.06 * x(t) ** 1.4, send: 0.5 });
    s.bed('white', { filters: [['bandpass', (t) => 1800 * 4 ** x(t), 2]], gain: (t) => 0.1 * x(t) ** 1.5, send: 0.4 });
  } },
  chrome: { level: 0.56, play: (s) => {
    const peak = 0.6 * s.duration, body = (t: number) => swell(t, peak, s.duration * 0.2, s.duration * 0.25);
    // Noise through narrow resonances is a bow on sheet metal.
    for (const [i, ratio] of [1, 2.76, 5.4, 8.93].entries()) s.bed('pink', { pan: [0, -0.6, 0.6, -0.3][i], send: 0.6, filters: [['bandpass', (t) => 196 * ratio * (1 + 0.012 * body(t)), 60]], gain: (t) => (3.2 / (1 + i * 0.35)) * body(t) });
    ring(s, { base: 196, ratios: [1, 2.76, 5.4], gain: (t) => 0.07 * body(t), send: 0.6 });
    s.bed('pink', { filters: [['bandpass', (t) => 300 * 12 ** clamp(t / peak), 3]], phaser: (t) => 400 + 2600 * body(t), gain: (t) => 0.3 * body(t), send: 0.3, pan: (t) => 1.2 * (t / s.duration - 0.5) });
  } },
  marble: { level: 0.27, play: (s) => {
    const k = s.rand() * 500, push = (t: number) => 0.35 + 0.65 * wander(t * 1.6, k);
    s.bed('brown', { filters: [['bandpass', (t) => 95 + 60 * push(t), 1]], gain: (t) => 1.3 * push(t) * (0.55 + 0.6 * wander(t * 17, k + 5)), send: 0.08 });
    s.bed('pink', { filters: [['bandpass', (t) => 330 + 200 * push(t), 1.6]], gain: (t) => 0.55 * push(t) * wander(t * 26, k + 9) ** 1.5, send: 0.12 });
    s.grains({ max: 90, density: push, grain: (_, r) => ({ f: pitch(r, 180, 1400), q: 2.4, decay: between(r, 0.003, 0.014), amp: r() ** 2, pan: anywhere(r, 0.6) }) }, { gain: 0.3, send: 0.15 });
  } },
  thermal: { level: 0.96, play: (s) => {
    s.tone('triangle', 98, { gain: 0.016 });
    s.bed('white', { filters: [['bandpass', 3100, 2.5]], gain: 0.025 });
    stepped(s, { every: 0.125, chance: 0.3, gain: 0.1, send: 0.25, grain: (r) => ({ f: [1046.5, 1174.7, 1568, 2093][Math.floor(r() * 4)], attack: 0.002, decay: 0.02, amp: between(r, 0.4, 1), pan: anywhere(r, 0.5), steps: 3 }) });
    s.tone('sine', (t) => 640 + 220 * Math.sin(t * 1.9), { gain: (t) => 0.02 * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 2)) ** 3, send: 0.4 });
  } },
  nightvision: { level: 0.52, play: (s) => {
    const spool = (t: number) => 1 - Math.exp(-t / 0.35);
    s.tone('sine', (t) => 1400 + 5200 * spool(t), { pan: 0.15, gain: (t) => 0.014 + 0.05 * Math.exp(-t / 0.5), send: 0.15 });
    s.tone('triangle', (t) => 350 + 1290 * spool(t), { pan: -0.2, gain: (t) => 0.018 + 0.06 * Math.exp(-t / 0.4), send: 0.2 });
    s.tone('sawtooth', 100, { filters: [['lowpass', 600]], gain: 0.022 });
    s.bed('white', { filters: [['bandpass', 2300, 0.7]], gain: (t) => 0.05 + 0.02 * wander(t * 15, 8) });
  } },
  blueprint: { level: 0.52, play: (s) => {
    for (let t = 0.05 + 0.1 * s.rand(); t < s.duration - 0.1;) {
      const length = between(s.rand, 0.1, 0.42), out = silence(s.rate, length + 0.01), tone = between(s.rand, 1900, 3400), press = between(s.rand, 0.45, 1), k = s.rand() * 500;
      // Graphite catches on the paper's tooth, faster in the middle of the stroke.
      addBurst(out, s.rate, { length, mode: 'band', q: 1.1, width: 0.25, f: (u) => tone * (0.7 + 0.6 * Math.sin(Math.PI * u / length)), gain: (u) => press * Math.sin(Math.PI * clamp(u / length)) ** 0.7 * (0.35 + 0.9 * wander(u * 260, k) ** 2) }, s.rand);
      addBurst(out, s.rate, { length, mode: 'band', q: 1.5, width: 0.1, f: () => 480, gain: (u) => 0.5 * press * Math.sin(Math.PI * clamp(u / length)) * wander(u * 120, k + 3) }, s.rand);
      s.play(t, out, { gain: 0.3, pan: anywhere(s.rand, 0.5), send: 0.08 });
      t += length + (s.rand() < 0.22 ? between(s.rand, 0.25, 0.6) : between(s.rand, 0.02, 0.11));
    }
    s.bed('pink', { filters: [['bandpass', 600, 0.6]], gain: 0.02 });
  } },
  hologram: { level: 0.57, play: (s) => {
    const k = s.rand() * 500, gate = (t: number) => (wander(t * 19, k) > 0.42 ? 1 : 0.12);
    for (const [f, pan] of [[184, -0.5], [276.6, 0.5], [369, 0]]) s.tone('square', (t) => f * (1 + 0.006 * Math.sin(t * 31)), { pan, filters: [['bandpass', (t) => 900 + 700 * wander(t * 4, k + f), 2.5]], gain: (t) => 0.13 * gate(t), send: 0.2 });
    s.bed('white', { filters: [['bandpass', 5200, 2]], gain: (t) => 0.1 * (1 - gate(t)) });
    stepped(s, { every: 1 / 16, chance: 0.2, gain: 0.07, grain: (r) => ({ f: pitch(r, 900, 3200), decay: 0.011, amp: between(r, 0.3, 1), pan: anywhere(r), steps: 2 }) });
  } },
  scan: { level: 0.52, play: (s) => {
    const from = 0.1 * s.duration, to = 0.8 * s.duration, x = (t: number) => clamp((t - from) / (to - from)), pan = (t: number) => -0.85 + 1.7 * x(t);
    const body = (t: number) => smooth(0, 0.12, x(t)) * (1 - smooth(0.9, 1, x(t)));
    s.bed('pink', { from, to, pan, send: 0.3, filters: [['bandpass', (t) => 380 * 8 ** x(t), 4]], gain: (t) => 0.7 * body(t) });
    for (const side of [0.997, 1.003]) s.tone('sawtooth', (t) => 110 * side * 2 ** (0.9 * x(t)), { from, to, pan, send: 0.25, filters: [['bandpass', (t) => 420 * 7 ** x(t), 5]], gain: (t) => 0.42 * body(t) * (0.72 + 0.28 * Math.sin(2 * Math.PI * 14 * t)) });
    const end = silence(s.rate, 0.9);
    for (const [i, f] of [1318.5, 1975.5].entries()) addGrain(end, s.rate, i * 0.075, { f, attack: 0.003, decay: 0.07, amp: 0.5 }, s.rand);
    s.play(to, end, { gain: 0.12, pan: 0.5, send: 0.6 });
  } },
  disintegrate: { level: 0.35, play: (s) => {
    const from = 0.15 * s.duration, x = (t: number) => clamp((t - from) / (s.duration - from)), k = s.rand() * 500;
    wind(s, { from, low: 320, high: 1700, gain: (t) => 0.8 * smooth(0, 0.7, x(t)), rate: 1.1, howl: 0.3 });
    s.grains({ from, max: 620, density: (t) => smooth(0, 0.65, x(t)) * (0.35 + 0.65 * wander(t * 3, k)), grain: (t, r) => ({ f: pitch(r, 2100, 8500), q: 1.4, attack: 0.0015, decay: between(r, 0.001, 0.007), amp: 0.5 * r() ** 2 + 0.03, pan: clamp(-0.6 + 1.1 * x(t) + anywhere(r, 0.5), -1, 1) }) }, { gain: 0.3, send: 0.12 });
    s.bed('white', { from, filters: [['bandpass', (t) => 2800 + 2600 * wander(t * 1.4, k + 9), 0.8]], gain: (t) => 0.16 * smooth(0, 0.7, x(t)) * (0.4 + 0.6 * wander(t * 2.4, k + 3)), pan: (t) => -0.5 + x(t), send: 0.1 });
  } },
  burn: { level: 0.51, play: (s) => {
    const light = Math.min(0.35, s.duration * 0.12), lit = (t: number) => smooth(light * 0.5, light * 2.2, t);
    s.bed('pink', { filters: [['bandpass', (t) => 160 + 1300 * swell(t, light, 0.09, 0.3), 0.7]], gain: (t) => 1.4 * swell(t, light, 0.07, 0.28), send: 0.25, pan: (t) => -0.3 + t / s.duration });
    s.bed('brown', { filters: [['lowpass', 180]], gain: (t) => 1.5 * swell(t, light, 0.06, 0.25) });
    fireBed(s, (t) => 0.6 * lit(t));
    crackle(s, { from: light, max: 70, gain: 0.5, density: lit });
  } },
  shatter: { level: 0.12, play: (s) => {
    const at = 0.3 * s.duration, out = silence(s.rate, 2.2);
    addBurst(out, s.rate, { length: 0.3, mode: 'high', f: (t) => 1500 + 1800 * t / 0.3, gain: (t) => 1.1 * Math.min(1, t / 0.0006) * Math.exp(-t / 0.028) }, s.rand);
    addBurst(out, s.rate, { length: 0.25, mode: 'low', f: () => 420, gain: (t) => 1.6 * Math.min(1, t / 0.001) * Math.exp(-t / 0.035) }, s.rand);
    addDrop(out, s.rate, { from: 190, to: 62, bend: 0.03, attack: 0.002, decay: 0.09, amp: 0.8 });
    for (let i = 0; i < 90; i++) addGrain(out, s.rate, i < 14 ? 0.001 * i : 0.34 * s.rand() ** 2, { ...glassPiece(s.rand), amp: between(s.rand, 0.05, 0.28), decay: between(s.rand, 0.03, 0.3) }, s.rand);
    s.play(at, taper(saturate(out, 1.2), s.rate, 0.3), { gain: 0.8, send: 0.35 });
    debris(s, at + 0.16, { max: 60, fall: Math.max(0.45, s.duration * 0.16), gain: 0.32, grain: glassPiece });
    debris(s, at + 0.1, { max: 30, fall: 0.5, gain: 0.35, grain: rubble });
  } },
  voxel: { level: 0.64, play: (s) => {
    const every = 1 / 20, x = (t: number) => clamp(t / s.duration), body = (t: number) => Math.sin(Math.PI * x(t)) ** 0.7;
    for (const [lane, pan] of [[0, -0.55], [1, 0.55]]) stepped(s, { from: lane * every / 2, every, chance: 0.75, gain: 0.13, send: 0.18, grain: (r, t) => {
      // Falls in steps through the scale, starts again higher, like blocks coming down.
      const fall = (t / every) % 12;
      return { f: note(196, 17 - Math.floor(fall) + lane * 2), decay: between(r, 0.012, 0.03), attack: 0.001, amp: body(t) * between(r, 0.35, 1), pan, steps: 2 };
    } });
    s.grains({ max: 46, density: body, grain: (_, r) => ({ f: pitch(r, 160, 560), q: 3, decay: between(r, 0.006, 0.02), amp: between(r, 0.2, 0.9), pan: anywhere(r) }) }, { gain: 0.16, send: 0.1 });
  } },
  points: { level: 0.54, play: (s) => {
    const k = s.rand() * 500;
    s.grains({ max: 85, density: (t) => 0.25 + 0.75 * wander(t * 0.9, k), grain: (_, r) => ({ f: note(1046.5, Math.floor(r() * 14)), attack: 0.001, decay: between(r, 0.008, 0.06), amp: 0.7 * r() ** 2 + 0.06, pan: anywhere(r, 1) }) }, { gain: 0.1, send: 0.5 });
    s.bed('pink', { filters: [['bandpass', 900, 0.7]], gain: 0.045, send: 0.2 });
  } },
  reveal: { level: 0.38, play: (s) => {
    const at = 0.5 * s.duration, rise = Math.max(0.18, at * 0.24), to = at;
    const back = (t: number) => Math.exp((t - at) / rise);
    s.bed('pink', { from: 0, to, send: 0.15, filters: [['bandpass', (t) => 260 + 2600 * back(t) ** 1.3, 0.8]], gain: (t) => 0.95 * back(t) });
    for (const [i, f] of [110, 164.8, 220, 329.6].entries()) s.tone('triangle', f, { from: 0, to, pan: (i - 1.5) * 0.4, send: 0.3, gain: (t) => 0.13 * back(t) });
    s.play(at, impact(s.rate, s.rand, { size: 0.5, bright: 1100 }), { gain: 0.55, send: 0.45 });
    const bloom = silence(s.rate, 2);
    for (const [i, f] of [440, 659.3, 880, 1318.5].entries()) addGrain(bloom, s.rate, 0.01 * i, { f, partials: BELL, attack: 0.012, decay: 0.5, amp: 0.2, pan: (i - 1.5) * 0.4 }, s.rand);
    s.play(at, taper(bloom, s.rate, 0.3), { gain: 0.16, send: 0.8 });
  } },
  glitch: { level: 0.43, play: (s) => {
    for (let t = 0.03 + 0.08 * s.rand(); t < s.duration - 0.12;) {
      const length = between(s.rand, 0.04, 0.2), out = silence(s.rate, length), kind = s.rand(), pan = anywhere(s.rand, 0.7);
      const slice = between(s.rand, 0.012, 0.04), f = pitch(s.rand, 110, 900), q = pitch(s.rand, 900, 5200);
      // One short cell repeated until the ear hears a stuck machine.
      const cell = silence(s.rate, slice);
      if (kind < 0.45) addGrain(cell, s.rate, 0, { f, decay: slice * 0.6, attack: 0.0006, amp: 0.8, steps: 1 }, s.rand);
      else if (kind < 0.8) addBurst(cell, s.rate, { length: slice, mode: 'band', q: 1.2, f: () => q, gain: (u) => 1.1 * Math.exp(-u / (slice * 0.4)), width: 0.5 }, s.rand);
      else for (let i = 0; i < 3; i++) addGrain(cell, s.rate, i * slice / 3, { f: f * (i + 2), decay: slice / 5, amp: 0.6, steps: 2 }, s.rand);
      taper(cell, s.rate, 0.0012);
      const n = cell[0].length;
      for (let c = 0; c < 2; c++) for (let i = 0; i < out[c].length; i++) out[c][i] = cell[c][i % n];
      s.play(t, taper(out, s.rate, 0.002), { gain: 0.34, pan, send: 0.08, filters: [['lowpass', 7000]] });
      t += length + (s.rand() < 0.4 ? between(s.rand, 0.02, 0.07) : between(s.rand, 0.15, 0.5));
    }
    s.tone('sawtooth', 60, { filters: [['bandpass', 240, 1]], gain: 0.02 });
  } },
  melt: { level: 0.23, play: (s) => {
    const k = s.rand() * 500;
    s.bed('brown', { filters: [['lowpass', (t) => 150 + 260 * wander(t * 1.7, k), 2.2]], gain: (t) => 0.2 + 0.3 * wander(t * 2.3, k + 5), send: 0.1 });
    s.grains({ max: 11, density: (t) => 0.2 + 0.8 * wander(t * 1.1, k + 9), grain: (_, r) => ({ f: pitch(r, 85, 290), glide: between(r, -2.5, 4), attack: 0.02, decay: between(r, 0.035, 0.09), amp: between(r, 0.35, 1), pan: anywhere(r, 0.5) }) }, { gain: 0.4, send: 0.2 });
    s.grains({ max: 9, grain: (_, r) => bubble(r, 260, 620, 0.6) }, { gain: 0.16, send: 0.25 });
  } },
  explosion: { level: 0.38, play: (s) => {
    const at = 0.28 * s.duration;
    riser(s, Math.min(0.25 * s.duration + 0.02, at), 0.6);
    strike(s, at, { size: 1, bright: 6500, gain: 1, send: 0.35 });
    const k = s.rand() * 500, age = (t: number) => Math.max(0, t - at);
    // The fireball rolls: the same noise, heaving a few times a second while it cools.
    for (const side of [-0.6, 0.6]) s.bed('pink', { from: at, pan: side, filters: [['lowpass', (t) => 320 + 2600 * Math.exp(-age(t) / 0.5)]], gain: (t) => 1.7 * Math.exp(-age(t) / 0.75) * (0.5 + 0.9 * wander(t * 6, k + side * 40)), send: 0.25 });
    debris(s, at + 0.12, { max: 130, fall: 0.75, gain: 0.5, grain: rubble });
  } },
  flood: { level: 0.46, play: (s) => {
    const x = (t: number) => clamp(t / s.duration), rise = (t: number) => 0.12 + 0.88 * smooth(0, 0.65, x(t)), k = s.rand() * 500;
    const under = (t: number) => smooth(0.72, 0.84, x(t)), open = (t: number) => 9000 * (320 / 9000) ** under(t);
    for (const side of [-0.6, 0.6]) s.bed('white', { pan: side, send: 0.1, filters: [['bandpass', (t) => 500 + 1100 * wander(t * 2.6, k + side), 0.6], ['lowpass', open]], gain: (t) => 0.55 * rise(t) * (0.55 + 0.55 * wander(t * 3.4, k + side + 9)) });
    s.bed('brown', { filters: [['lowpass', (t) => 160 + 260 * rise(t)]], gain: (t) => 0.5 * rise(t) });
    s.grains({ max: 90, density: (t) => rise(t) * (1 - under(t)), grain: (_, r) => ({ ...bubble(r, 500, 2400), amp: 0.5 * r() ** 2 }) }, { gain: 0.22, send: 0.15 });
    s.grains({ from: 0.74 * s.duration, max: 30, grain: (_, r) => bubble(r, 180, 800) }, { gain: 0.26, send: 0.35 });
  } },
  fire: { level: 0.4, play: (s) => { fireBed(s, flat); crackle(s, { max: 75, gain: 0.55 }); } },
  smoke: { level: 0.26, play: (s) => wind(s, { low: 130, high: 520, gain: 0.55, rate: 0.4 }) },
  shockwave: { level: 0.36, play: (s) => {
    const at = 0.3 * s.duration, out = (t: number) => Math.max(0, t - at);
    riser(s, at, 0.6);
    strike(s, at, { size: 0.8, bright: 3000, gain: 0.95 });
    for (const side of [-1, 1]) s.bed('pink', { from: at, pan: (t) => side * Math.min(0.95, out(t) * 2.5), send: 0.25, filters: [['bandpass', (t) => 180 + 3800 * Math.exp(-out(t) / 0.3), 1]], phaser: (t) => 300 + 3000 * Math.exp(-out(t) / 0.25), gain: (t) => 1.2 * Math.min(1, out(t) / 0.06) * Math.exp(-out(t) / 0.42) });
  } },
  portal: { level: 0.53, play: (s) => {
    const turn = (t: number) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (0.32 * t + 0.1));
    for (const [f, side] of [[55, -0.6], [55.45, 0.6], [82.6, 0.2], [110.2, -0.2]]) s.tone('sawtooth', f, { pan: side, send: 0.25, filters: [['lowpass', (t) => 240 + 620 * turn(t), 1.6]], phaser: (t) => 180 * 9 ** turn(t), gain: (t) => 0.15 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 1.15 * t)) * (55 / f) ** 0.5 });
    s.bed('pink', { pan: (t) => 0.9 * Math.sin(2 * Math.PI * 0.32 * t), send: 0.4, filters: [['bandpass', (t) => 300 + 1100 * turn(t), 3]], phaser: (t) => 400 + 2000 * (1 - turn(t)), gain: (t) => 0.22 + 0.3 * turn(t) });
  } },
  pixelsort: { level: 1.6, play: (s) => {
    const k = s.rand() * 500, flow = (t: number) => 0.3 + 0.7 * wander(t * 1.5, k);
    for (const [lane, pan] of [[0, -0.5], [1, 0.5]]) stepped(s, { from: lane / 56, every: 1 / 28, chance: 0.72, gain: 0.075, send: 0.12, grain: (r, t) => ({ f: note(523.25, Math.floor(((t * 2.3) % 1) * 11) + Math.floor(r() * 3) + lane * 2), decay: 0.011, attack: 0.0008, amp: flow(t) * between(r, 0.3, 1), pan, steps: 2 }) });
    s.bed('white', { filters: [['bandpass', (t) => 1400 * 3.2 ** ((t * 2.3) % 1), 4]], gain: (t) => 0.13 * flow(t), pan: (t) => 0.6 * Math.sin(t * 2), send: 0.1 });
  } },
};
