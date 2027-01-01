import { describe, expect, it } from 'vitest';
import { detectBeats } from '../../src/engine/sound/beats.ts';
import type { Recording } from '../../src/engine/sound/beats.ts';
import { random } from '../../src/engine/sound/random.ts';

const RATE = 44100;
const recording = (x: Float32Array): Recording => ({ sampleRate: RATE, length: x.length, numberOfChannels: 1, getChannelData: () => x });

function clicks(bpm: number, seconds: number, start = 0.37) {
  const x = new Float32Array(seconds * RATE), times: number[] = [];
  for (let t = start; t < seconds - 0.05; t += 60 / bpm) {
    times.push(t);
    const at = Math.round(t * RATE);
    for (let i = 0; i < 1500 && at + i < x.length; i++) x[at + i] += 0.7 * Math.exp(-i / 220) * Math.sin(2 * Math.PI * 1200 * i / RATE);
  }
  return { x, times };
}

/** Four on the floor with bass drum, snare, hats and a sustained chord, in noise. */
function song(bpm: number, seconds: number) {
  const x = new Float32Array(seconds * RATE), rand = random(4), beat = 60 / bpm, start = 0.5, bars: number[] = [], times: number[] = [];
  const add = (t: number, length: number, f: (u: number) => number) => { const at = Math.round(t * RATE); for (let i = 0; i < length * RATE && at + i < x.length; i++) x[at + i] += f(i / RATE); };
  for (let b = 0; start + b * beat < seconds - 0.3; b++) {
    const t = start + b * beat; times.push(t);
    if (b % 4 === 0) { bars.push(t); add(t, beat * 4, (u) => 0.05 * [110, 138.6, 164.8].reduce((s, f) => s + Math.sin(2 * Math.PI * f * u), 0)); }
    if (b % 4 === 0 || b % 4 === 2) add(t, 0.25, (u) => (b % 4 ? 0.45 : 0.7) * Math.exp(-u / 0.07) * Math.sin(2 * Math.PI * (48 * u + 2.5 * (1 - Math.exp(-u / 0.03)))));
    else add(t, 0.15, (u) => 0.3 * Math.exp(-u / 0.04) * (rand() * 2 - 1));
    for (const h of [0, 0.5]) add(t + h * beat, 0.04, (u) => 0.09 * Math.exp(-u / 0.01) * (rand() * 2 - 1));
  }
  for (let i = 0; i < x.length; i++) x[i] += 0.004 * (rand() * 2 - 1);
  return { x, times, bars };
}

const errors = (found: number[], truth: number[]) => found.map((b) => Math.min(...truth.map((t) => Math.abs(t - b))));

describe('detectBeats', () => {
  for (const bpm of [90, 120, 128, 174]) it(`follows a ${bpm} BPM click track`, () => {
    const { x, times } = clicks(bpm, 16), got = detectBeats(recording(x));
    expect(Math.abs(got.bpm - bpm)).toBeLessThan(1);
    expect(got.beats.length).toBeGreaterThanOrEqual(times.length - 1);
    expect(got.beats.length).toBeLessThanOrEqual(times.length);
    expect(Math.max(...errors(got.beats, times))).toBeLessThan(0.02);
    expect(got.confidence).toBeGreaterThan(0.6);
  });

  for (const bpm of [84, 100, 126, 140]) it(`follows a ${bpm} BPM song with off-beat hats and finds its bars`, () => {
    const { x, times, bars } = song(bpm, 20), got = detectBeats(recording(x));
    expect(Math.abs(got.bpm - bpm)).toBeLessThan(1);
    expect(Math.max(...errors(got.beats, times))).toBeLessThan(0.02);
    expect(Math.max(...errors(got.bars, bars))).toBeLessThan(0.02);
  });

  it('says nothing about silence, near-silence and very short clips', () => {
    expect(detectBeats(recording(new Float32Array(RATE * 5)))).toEqual({ bpm: 0, beats: [], bars: [], confidence: 0 });
    expect(detectBeats(recording(new Float32Array(100))).beats).toEqual([]);
  });

  it('is unsure about noise', () => {
    const rand = random(9), { confidence } = detectBeats(recording(new Float32Array(RATE * 10).map(() => rand() * 0.5 - 0.25)));
    expect(confidence).toBeLessThan(0.45);
  });
});
