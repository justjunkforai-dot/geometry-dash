import { describe, expect, it, vi } from 'vitest';
import { arrange, montagem, MONTAGEM_BPM, SONGS, type Section, type SongId } from '../../src/engine/sound/montagem.ts';
import { renderScore } from '../../src/engine/sound/score.ts';
import { onBeat, starts, type Film } from '../../src/engine/stage/film.ts';
import { rain, RAIN } from '../../src/engine/stage/films/rook.ts';

/** All the songs need from a browser is the box the samples come in. */
class Box { readonly length: number; private readonly data: Float32Array[]; constructor(o: { length: number; numberOfChannels: number }) { this.length = o.length; this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); } getChannelData(c: number) { return this.data[c]; } }
vi.stubGlobal('AudioBuffer', Box);
const RATE = 24000, beat = 60 / MONTAGEM_BPM, loud = (x: Float32Array, a: number, b: number) => { let s = 0, n = 0; for (let i = Math.round(a * RATE); i < Math.round(b * RATE) && i < x.length; i++, n++) s += x[i] ** 2; return 10 * Math.log10(s / Math.max(1, n) + 1e-12); };
const whole = (p: Section[], beats: number) => { expect(p[0].at).toBe(0); expect(p.at(-1)!.to).toBeCloseTo(beats, 6); p.slice(1).forEach((s, i) => expect(s.at).toBeCloseTo(p[i].to, 6)); p.forEach((s) => expect(s.to).toBeGreaterThan(s.at)); };

describe.each(Object.keys(SONGS) as SongId[])('%s', (id) => {
  const plan: Section[] = [{ at: 0, to: 8, gear: 'hook' }, { at: 8, to: 12, gear: 'gap' }, { at: 12, to: 20, gear: 'max' }], x = montagem(20 * beat, plan, RATE, {}, 3, id);
  it('is as long as asked and never leaves the range', () => { expect(x[0].length).toBe(Math.round(20 * beat * RATE)); expect(x.every((c) => c.every((v) => Number.isFinite(v) && Math.abs(v) <= 1))).toBe(true); });
  it('is really silent in a gap and hits exactly on the beat after it', () => { expect(loud(x[0], 8 * beat + 0.08, 12 * beat - 0.01)).toBeLessThan(-70); const from = Math.round((12 * beat - 0.02) * RATE), hit = x[0].findIndex((v, i) => i >= from && Math.abs(v) > 0.05) / RATE; expect(Math.abs(hit - 12 * beat)).toBeLessThan(0.006); });
  it('plays the same again', () => { expect(montagem(4 * beat, plan, RATE, {}, 3, id)).toEqual(montagem(4 * beat, plan, RATE, {}, 3, id)); }, 30000);
});
describe('arranging', () => {
  it('covers every length without a hole', () => { for (const s of [0.3, 2, 9, 14, 30, 61.4, 176]) whole(arrange(s), (s * MONTAGEM_BPM) / 60); });
  it('follows the story', () => { const p = arrange(20, [{ at: 12, mood: 'drop' }, { at: 8, mood: 'hush' }, { at: 30, mood: 'drop' }, { at: -1, mood: 'hush' }]); whole(p, 48); expect(p.map((s) => s.gear)).toEqual(['hook', 'gap', 'max']); expect(p[2].at * beat).toBeCloseTo(12, 9); });
  it('is offered like every other score, as loud as they are, and ends in silence', async () => { for (const id of Object.keys(SONGS)) { const b = await renderScore(id, 16, 1, RATE), c = b.getChannelData(0); expect(c.length).toBe(16 * RATE); const v = loud(c, 0, 15); expect(v, id).toBeGreaterThan(-20); expect(v, id).toBeLessThan(-12); expect(loud(c, 15.99, 16)).toBeLessThan(-60); } }, 30000);
});
describe('a film on the beat', () => {
  it('cuts on whole pictures and keeps what happens inside a shot', () => { let seen: number[] = []; const s = onBeat({ id: 'a', d: 2.5, sound: [{ id: 'boots', at: 1.25 }], play: ((_: unknown, t: number, d: number) => { seen = [t, d]; }) as never }, 5); expect(s.d).toBeCloseTo(50 / 24, 9); s.play(null as never, s.d, s.d, 0, 0, {}); expect(seen[0]).toBeCloseTo(2.5, 9); expect(seen[1]).toBe(2.5); expect(s.sound![0].at).toBeCloseTo(s.d / 2, 9); });
  it('follows the beat of any other song', () => { const f = rain(130); expect(starts(f).at(-1)!.from + f.shots.at(-1)!.d).toBeCloseTo((160 * 60) / 130, 6); for (const { from } of starts(f)) expect(Math.abs((from * 130) / 60 - Math.round((from * 130) / 60))).toBeLessThan(1e-6); });
  it('sings the words of a chant and stays silent about voices it does not have', () => { const v = new Float32Array(RATE / 4).map((_, i) => Math.sin(i * 0.05) * Math.exp(-i / 2000)), p: Section[] = [{ at: 0, to: 8, gear: 'groove', chant: [[0, 'a'], [8, 'b']] }], a = montagem(8 * beat, p, RATE, { a: v }, 3), b = montagem(8 * beat, [{ ...p[0], chant: undefined }], RATE, {}, 3); expect(a[0].every(Number.isFinite)).toBe(true); expect(a[0].slice(0, 3000)).not.toEqual(b[0].slice(0, 3000)); });
  it('has every cut of Rook on a beat and a song that covers all of it', () => { const f: Film = RAIN; for (const { from } of starts(f)) expect(Math.abs(from / beat - Math.round(from / beat))).toBeLessThan(1e-6); whole(f.track!.plan, 160); });
});
