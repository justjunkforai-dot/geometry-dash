import { describe, expect, it } from 'vitest';
import { RECIPES } from '../../src/engine/sound/effects.ts';
import { limit, slidingMin, truePeakOf } from '../../src/engine/sound/limiter.ts';
import { blur, loudness, peaks, read, readMotion } from '../../src/engine/sound/motion.ts';
import { random, seedFor, wander } from '../../src/engine/sound/random.ts';
import { addGrain, silence } from '../../src/engine/sound/synth.ts';

const track = (seconds: number, speed: (t: number) => number) => {
  const n = seconds * 60, zero = new Float32Array(n);
  return { duration: seconds, speed: zero.map((_, i) => speed(i / 60)), pan: zero, shake: zero };
};
const ramp = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));

describe('camera curves', () => {
  it('smooths without moving or losing anything', () => {
    const x = new Float32Array(101); x[50] = 1;
    const y = blur(x, 3);
    expect(y.indexOf(Math.max(...y))).toBe(50);
    expect(y.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    expect(y[40]).toBeCloseTo(y[60], 6);
  });
  it('reads between samples and holds at the ends', () => {
    const x = Float32Array.from([0, 1, 2]);
    expect(read(x, 1.5 / 60)).toBeCloseTo(1.5);
    expect(read(x, -1)).toBe(0);
    expect(read(x, 9)).toBe(2);
    expect(read(new Float32Array(0), 1)).toBe(0);
  });
  it('keeps slow moves quiet and never passes 1', () => {
    expect(loudness(0.1)).toBeLessThan(0.06);
    expect(loudness(1)).toBeGreaterThan(0.5);
    expect(loudness(100)).toBeLessThanOrEqual(1);
  });
  it('picks the strongest of two close peaks', () => {
    const x = new Float32Array(120); x[30] = 1; x[35] = 2; x[90] = 1;
    expect(peaks(x, 0.5, 0.3)).toEqual([35, 90]);
  });
  it('hears a whip at the start and a stop at the end of a snap', () => {
    const { whips, stops } = readMotion(track(4, (t) => 2 * ramp(t, 1, 1.15) * (1 - ramp(t, 2.9, 3))));
    expect(whips).toHaveLength(1);
    expect(whips[0].time).toBeCloseTo(1.075, 1);
    expect(stops).toHaveLength(1);
    expect(Math.abs(stops[0].time - 3)).toBeLessThan(0.06);
  });
  it('hears neither in an eased move', () => {
    const { whips, stops } = readMotion(track(4, (t) => Math.sin(Math.PI * t / 4) ** 2));
    expect([...whips, ...stops]).toEqual([]);
  });
  it('settles when the speed stays the same', () => {
    const { energy } = readMotion(track(5, () => 1));
    expect(energy[290]).toBeLessThan(energy[3] * 0.6);
    expect(energy[290]).toBeGreaterThan(0.1);
  });
  it('survives broken input', () => {
    const { energy } = readMotion(track(1, (t) => (t > 0.5 ? NaN : 1)));
    expect(energy.every(Number.isFinite)).toBe(true);
  });
});

describe('random numbers', () => {
  it('repeat for a seed and differ between names', () => {
    const a = random(5), b = random(5);
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
    expect(seedFor(1, 'rain')).not.toBe(seedFor(1, 'snow'));
    expect(seedFor(1, 'rain')).not.toBe(seedFor(2, 'rain'));
    for (let i = 0; i < 200; i++) { const v = wander(i * 0.37, 3); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
});

describe('grains', () => {
  it('end at zero and ring at their pitch', () => {
    const out = silence(48000, 0.5);
    addGrain(out, 48000, 0, { f: 1000, decay: 0.02, amp: 1 }, random(1));
    const x = out[0];
    let crossings = 0;
    for (let i = 1; i < 2400; i++) if (x[i - 1] <= 0 && x[i] > 0) crossings++;
    expect(crossings).toBe(50);
    expect(Math.abs(x[Math.ceil(0.1208 * 48000) - 1])).toBeLessThan(1e-4);
    expect(x[10000]).toBe(0);
  });
});

describe('limiter', () => {
  it('finds the minimum around each sample', () => {
    expect([...slidingMin(Float32Array.from([5, 1, 4, 6, 7, 2]), 1)]).toEqual([1, 1, 1, 4, 2, 2]);
  });
  it('holds the ceiling between samples too, and leaves quiet sound alone', () => {
    const rate = 48000, tone = (amp: number) => Float32Array.from({ length: rate }, (_, i) => amp * Math.sin(2 * Math.PI * 11025 * i / rate + 0.6));
    const loud = [tone(3), tone(0.5)], before = loud[1].slice();
    limit(loud, rate, 0.891);
    expect(truePeakOf(loud)).toBeLessThanOrEqual(0.9);
    expect(truePeakOf(loud)).toBeGreaterThan(0.8);
    expect(loud[1][500] / before[500]).toBeCloseTo(loud[0][500] / tone(3)[500], 4);
    const quiet = [tone(0.3)], same = quiet[0].slice();
    limit(quiet, rate, 0.891);
    expect(quiet[0]).toEqual(same);
  });
});

it('every effect has a sound', () => {
  const ids = 'snow rain storm embers dust ash petals confetti fireflies bubbles fog rays relight lightning neon police nightfall freeze gold chrome marble thermal nightvision blueprint hologram scan disintegrate burn shatter voxel points reveal glitch melt explosion flood fire smoke shockwave portal pixelsort'.split(' ');
  expect(ids.filter((id) => !RECIPES[id])).toEqual([]);
});
