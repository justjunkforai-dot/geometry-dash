import { describe, expect, it } from 'vitest';
import { hushed } from '../../src/engine/sound/voice.ts';
import { align, doubtful, type Reference } from '../../src/engine/voice/align.ts';

const rate = 16000;
/** A made-up voice: every letter is a chord of its own, so words differ the way syllables do. `tune` shifts it to another speaker. */
function speak(words: string[], pace: number, tune: number, pause = 0.05) {
  const out: number[] = [], times: { text: string; at: number; end: number }[] = [];
  const hush = (s: number) => { for (let i = 0; i < s * rate; i++) out.push(0); }; hush(0.05);
  for (const w of words) { const at = out.length / rate; for (const c of w) { const k = c.charCodeAt(0) - 96, n = Math.round(0.09 * pace * rate); for (let i = 0; i < n; i++) { const t = i / rate; out.push(0.25 * Math.sin((i / n) * Math.PI) ** 0.3 * (Math.sin(2 * Math.PI * (250 + k * 60) * tune * t) + Math.sin(2 * Math.PI * (900 + ((k * 7) % 26) * 110) * tune * t) + 0.5 * Math.sin(2 * Math.PI * (2600 + ((k * 11) % 26) * 90) * t))); } } times.push({ text: w, at, end: out.length / rate }); hush(pause); }
  hush(0.05); return { pcm: Float32Array.from(out), words: times };
}
const script = [['a', 'quiet', 'harbor'], ['nobody', 'came', 'home'], ['only', 'the', 'fog']], lines: Reference[] = script.map((w) => ({ text: w.join(' '), rate, ...speak(w, 1, 1) }));
/** The same lines by somebody else: slower, with pauses wherever they like, and a little hiss. */
function recording(pauses: number[]) {
  const all: number[] = [], truth: number[][] = []; let seed = 3; const hiss = () => (((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5) * 0.004, hush = (s: number) => { for (let i = 0; i < s * rate; i++) all.push(0); };
  hush(pauses[0]); script.forEach((w, i) => { const s = speak(w, 1.35, 1.06), at = all.length / rate; truth.push(s.words.map((x) => x.at + at)); for (const v of s.pcm) all.push(v); hush(pauses[i + 1]); });
  return { pcm: Float32Array.from(all, (v) => v * 0.4 + hiss()), truth };
}

describe('finding a script in somebody\'s own recording', () => {
  const { pcm, truth } = recording([1.1, 0.9, 1.7, 0.6]), found = align({ pcm, rate }, lines);
  it('finds every word close to where it was said', () => found.forEach((f, i) => f.words.forEach((w, j) => expect(Math.abs(f.from + w.at - truth[i][j]), `${w.text}`).toBeLessThan(0.1))));
  it('keeps the lines apart, in order, without cutting into one', () => { for (let i = 1; i < found.length; i++) expect(found[i].from).toBeGreaterThanOrEqual(found[i - 1].to - 0.02); found.forEach((f, i) => { expect(f.from).toBeLessThanOrEqual(truth[i][0]); expect(f.to - f.from).toBeGreaterThan(0.5); }); });
  it('leaves the long pauses out', () => found.forEach((f, i) => { expect(truth[i][0] - f.from).toBeLessThan(0.2); }));
  it('gives words in order, each with some length', () => found.forEach((f) => f.words.forEach((w, j) => { expect(w.end).toBeGreaterThan(w.at); if (j) expect(w.at).toBeGreaterThanOrEqual(f.words[j - 1].at); })));
  it('trusts lines that were read, and doubts one that was skipped', () => {
    expect(doubtful(found, lines)).toEqual([false, false, false]);
    const more: Reference[] = [...lines.slice(0, 2), { text: 'zebra quiz jumping', rate, ...speak(['zebra', 'quiz', 'jumping'], 1, 1) }, lines[2]], got = align({ pcm, rate }, more); expect(doubtful(got, more)[2]).toBe(true);
  });
  it('works for a single line, and for none', () => { expect(align({ pcm, rate }, [])).toEqual([]); const one = align({ pcm: speak(script[1], 1.2, 1.05).pcm, rate }, [lines[1]]); expect(one).toHaveLength(1); expect(one[0].words.map((w) => w.text)).toEqual(script[1]); });
});

describe('a room with a hum', () => {
  const level = (d: Float32Array, a: number, b: number) => Math.sqrt(d.slice(a * rate, b * rate).reduce((s, v) => s + v * v, 0) / ((b - a) * rate));
  const sound = (hum: number) => Float32Array.from({ length: rate * 3 }, (_, i) => hum * Math.sin(i * 0.3) + (i > rate && i < rate * 2 ? 0.3 * Math.sin(i * 0.11) : 0));
  it('is turned down between words and left alone under them', () => { const was = sound(0.01), now = hushed(was, rate); expect(level(now, 0.2, 0.8)).toBeLessThan(level(was, 0.2, 0.8) * 0.3); expect(level(now, 1.2, 1.8)).toBeCloseTo(level(was, 1.2, 1.8), 3); });
  it('stays as it is when the room is as loud as the voice', () => { const was = sound(0.25); expect(hushed(was, rate)).toBe(was); });
});
