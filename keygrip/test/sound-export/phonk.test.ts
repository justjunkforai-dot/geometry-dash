import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CEILING, truePeakOf } from '../../src/engine/sound/limiter.ts';
import { plan } from '../../src/engine/sound/phonk.ts';
import type { Cue } from '../../src/engine/sound/phonk.ts';
import { renderScore } from '../../src/engine/sound/score.ts';
import { loudness } from '../../src/engine/sound/voice.ts';

/** These two pieces are plain arithmetic, so all they need from a browser is the box the samples come in. */
class Box {
  readonly length: number; readonly sampleRate: number; readonly numberOfChannels: number; private readonly data: Float32Array[];
  constructor(o: { length: number; sampleRate: number; numberOfChannels: number }) { this.length = o.length; this.sampleRate = o.sampleRate; this.numberOfChannels = o.numberOfChannels; this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); }
  getChannelData(c: number) { return this.data[c]; }
  copyToChannel(x: Float32Array, c: number) { this.data[c].set(x); }
}
vi.stubGlobal('AudioBuffer', Box);

const RATE = 48000, FILM = 30, STORY: Cue[] = [{ at: 0, mood: 'tense' }, { at: 8, mood: 'hush' }, { at: 12, mood: 'drop' }, { at: 20, mood: 'hush' }, { at: 23, mood: 'tender' }];
const render = async (id: string, seconds: number, seed: number, cues?: Cue[], rate = RATE) => { const b = await renderScore(id, seconds, seed, rate, cues); return [b.getChannelData(0), b.getChannelData(1)]; };
const part = (x: Float32Array[], from: number, to: number) => x.map((c) => c.subarray(Math.round(from * RATE), Math.round(to * RATE)));
const peak = (x: Float32Array[]) => { let top = 0; for (const c of x) for (const v of c) top = Math.max(top, Math.abs(v)); return 20 * Math.log10(top + 1e-9); };
const sound = (x: Float32Array[]) => x.every((c) => c.every(Number.isFinite)) && truePeakOf(x) <= CEILING + 1e-3;

describe('the plan', () => {
  const bar = 2, whole = (parts: ReturnType<typeof plan>, seconds: number) => { expect(parts[0].from).toBe(0); expect(parts[parts.length - 1].to).toBe(seconds); parts.slice(1).forEach((p, i) => expect(p.from).toBeCloseTo(parts[i].to, 9)); };
  it('fills any length by itself and gives the last chord time to ring', () => {
    for (const seconds of [0.5, 3, 7, 15, 24, 45, 90, 400]) {
      const parts = plan(seconds, bar, 1.8), last = parts[parts.length - 1];
      whole(parts, seconds); expect(last.end).not.toBeNull();
      if (seconds > 4) expect(seconds - last.from - last.end!).toBeGreaterThanOrEqual(1.8);
      for (const p of parts) expect(p.from / bar % 1).toBeCloseTo(0, 9);
    }
    expect(plan(45, bar, 1.8).map((p) => p.mood)).toEqual(['tense', 'drop', 'tender', 'drop']);
  });
  it('starts every mood exactly on its cue and lets the tape run out into a hush', () => {
    const parts = plan(FILM, bar, 1.8, [...STORY].reverse());
    whole(parts, FILM); expect(parts.map((p) => p.mood)).toEqual(['tense', 'hush', 'drop', 'hush', 'tender']);
    expect([parts[2].from, parts[4].from]).toEqual([12, 23]); expect(parts[1].from - 8).toBeGreaterThan(0.05); expect(parts[1].from - 8).toBeLessThan(0.12);
    expect(parts[2].lift).toBe(2); expect(parts.slice(0, 4).every((p) => p.end === null)).toBe(true);
  });
  it('is tense until the first cue and ignores what makes no sense', () => {
    expect(plan(20, bar, 1.8, [{ at: 5, mood: 'drop' }]).map((p) => [p.mood, p.from])).toEqual([['tense', 0], ['drop', 5]]);
    expect(plan(20, bar, 1.8, [{ at: -3, mood: 'drop' }, { at: NaN, mood: 'hush' }, { at: 25, mood: 'hush' }]).map((p) => [p.mood, p.from])).toEqual([['drop', 0]]);
    expect(plan(20, bar, 1.8, [{ at: 0, mood: 'tense' }, { at: 6, mood: 'hush' }, { at: 6, mood: 'drop' }]).map((p) => p.mood)).toEqual(['tense', 'drop']);
    expect(plan(20, bar, 1.8, [])).toEqual(plan(20, bar, 1.8));
  });
});

describe.each(['phonk', 'funk'])('%s', (id) => {
  let alone: Float32Array[], told: Float32Array[];
  beforeAll(async () => { alone = await render(id, 24, 3); told = await render(id, FILM, 1, STORY); }, 60000);

  it('is exactly as long as asked, finite and below the ceiling', () => {
    expect([alone[0].length, told[1].length]).toEqual([24 * RATE, FILM * RATE]);
    expect(sound(alone)).toBe(true); expect(sound(told)).toBe(true);
  });
  it('is as loud as the other pieces, which measure -15.0 to -16.1 LUFS', () => { expect(Math.abs(loudness(alone) + 15.5)).toBeLessThan(1.5); });
  it('grips from the first sample and ends in silence', () => {
    for (const x of [alone, told]) { expect(peak(part(x, 0, 0.005))).toBeGreaterThan(-20); expect(loudness(part(x, 0, 1))).toBeGreaterThan(-20); expect(peak(x.map((c) => c.subarray(-480)))).toBeLessThan(-60); }
  });
  it('is silent in a hush', () => {
    expect(peak(part(told, 8.35, 11))).toBeLessThan(-45); expect(peak(part(told, 20.35, 23))).toBeLessThan(-45);
    // A swell may lead into the drop, but not touch it.
    expect(peak(part(told, 11.992, 12))).toBeLessThan(-45);
  });
  it('drops on the cue', () => {
    const from = 11.99 * RATE, first = told[0].findIndex((v, i) => i >= from && Math.abs(v) > 0.05) / RATE;
    expect(Math.abs(first - 12)).toBeLessThan(0.005);
    const again = told[0].findIndex((v, i) => i >= 22.9 * RATE && Math.abs(v) > 0.005) / RATE;
    expect(Math.abs(again - 23)).toBeLessThan(0.005);
  });
  it('is bigger in the drop than before and after it', () => {
    const drop = loudness(part(told, 12, 20)), tense = loudness(part(told, 3, 7.8)), tender = loudness(part(told, 23, 28));
    expect(drop - tense).toBeGreaterThan(3.5); expect(drop - tense).toBeLessThan(7); expect(drop - tender).toBeGreaterThan(3);
  });
  it('repeats itself for a seed and varies with another', async () => {
    const cues: Cue[] = [{ at: 2, mood: 'hush' }, { at: 3, mood: 'drop' }], [a, b, c] = [await render(id, 7, 5, cues), await render(id, 7, 5, cues), await render(id, 7, 6, cues)];
    expect(a).toEqual(b); expect(a[0].some((v, i) => v !== c[0][i])).toBe(true);
  }, 30000);
  it('survives every length and order of moods', async () => {
    const moods = ['drop', 'tender', 'tense', 'drop', 'hush', 'tender', 'hush', 'tense', 'hush'] as const, cues = moods.map((mood, i) => ({ at: i * 1.7, mood }));
    for (const [seconds, story] of [[0.3], [1], [3], [5.2], [16, cues], [6, [{ at: 0, mood: 'hush' }, { at: 0.05, mood: 'drop' }]], [5, [{ at: 4.99, mood: 'hush' }]]] as [number, Cue[]?][]) {
      const x = await render(id, seconds, 2, story, 24000);
      expect(x[0].length).toBe(Math.round(seconds * 24000)); expect(sound(x)).toBe(true); expect(peak(x), `${seconds} s`).toBeGreaterThan(-20);
    }
  }, 30000);
});

it('refuses a piece that does not exist', async () => { await expect(renderScore('polka', 5, 1)).rejects.toThrow(RangeError); });
