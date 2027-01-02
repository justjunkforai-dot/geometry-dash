import { describe, expect, it } from 'vitest';
import { captionTrack, chunkAt, toSrt } from '../../src/engine/captions.ts';
import { layout, newFilm, onBeat } from '../../src/engine/film.ts';
import { cues, estimate, LEAD, leastLengths, plainLine, REST, settleLengths, splitScript, strongWords, type Timing } from '../../src/engine/narration.ts';
import { duckPoints, levelAt, loudness, master, TARGET } from '../../src/engine/sound/voice.ts';
import { defaultShot } from '../../src/engine/shot.ts';
import type { Film, Shot } from '../../src/engine/types.ts';

const shot = (id: string, line?: string, extra: Partial<Shot> = {}): Shot => ({ ...defaultShot(`sample:${id}`, { subject: { x: 0.5, y: 0.5, disparity: 0.5 } as never }), id, line, ...extra });
const film = (shots: Shot[], extra: Partial<Film> = {}): Film => ({ ...newFilm('Test'), shots, captions: { on: true, style: 'punch', accent: '#ffd60a', y: 0.66, size: 1 }, ...extra });
const timing = (s: Shot): Timing | null => (s.line ? estimate(plainLine(s.line)) : null);

describe('splitting a script', () => {
  it('gives every sentence a line', () => expect(splitScript('It was dark. Nobody came!\n\nWhy not?')).toEqual(['It was dark.', 'Nobody came!', 'Why not?']));
  it('keeps titles, initials and decimals whole', () => expect(splitScript('Dr. Reyes measured 3.5 metres. J. Smith did not.')).toEqual(['Dr. Reyes measured 3.5 metres.', 'J. Smith did not.']));
  it('drops list marks', () => expect(splitScript('1. First thing here\n- Second thing here')).toEqual(['First thing here', 'Second thing here']));
  it('cuts long sentences at a comma, and never loses a word', () => {
    const text = 'When the divers finally reached the wreck after nine days of storms, they found the captain’s table still laid for a dinner nobody had eaten.', lines = splitScript(text);
    expect(lines).toHaveLength(2); expect(lines[0]).toMatch(/storms,$/); expect(lines.join(' ')).toBe(text);
  });
  it('returns nothing for nothing', () => expect(splitScript(' \n ')).toEqual([]));
});

describe('emphasis', () => {
  it('is never read aloud', () => expect(plainLine('It was *very  loud* then.')).toBe('It was very loud then.'));
  it('marks each word between the stars', () => expect(strongWords('It was *very loud* then.')).toEqual([false, false, true, true, false]));
  it('leaves sums alone', () => expect(plainLine('2 * 3 * 4')).toBe('2 * 3 * 4'));
});

describe('lengths that follow the voice', () => {
  const a = shot('a', 'The sea kept a secret.'), b = shot('b'), c = shot('c', 'It was loud.', { pause: 1 });
  it('fits each line with a breath and a rest', () => {
    const f = settleLengths(film([a, b, c]), timing);
    expect(f.shots[0].duration).toBeCloseTo(LEAD + timing(a)!.duration + REST, 2);
    expect(f.shots[1].duration).toBe(b.duration);
    expect(f.shots[2].duration).toBeCloseTo(LEAD + timing(c)!.duration + REST + 1, 2);
  });
  it('is stable once settled', () => { const f = settleLengths(film([a, b, c]), timing); expect(settleLengths(f, timing)).toBe(f); });
  it('never lets two lines overlap, whatever the transition', () => {
    for (const duration of [0.3, 0.8, 1.5]) {
      const f = settleLengths(film([a, c, shot('d', 'Then it stopped.')], { joins: { a: { kind: 'dissolve', duration }, c: { kind: 'whip', duration } } }), timing), q = cues(f, timing);
      for (let i = 1; i < q.length; i++) expect(q[i].at).toBeGreaterThanOrEqual(q[i - 1].at + q[i - 1].timing.duration);
      const last = q[q.length - 1]; expect(last.at + last.timing.duration).toBeLessThanOrEqual(layout(f).total + 1e-6);
    }
  });
  it('keeps the line whole when cuts move to the beat', () => {
    const f = settleLengths(film([a, c]), timing), least = leastLengths(f, timing), beats = Array.from({ length: 60 }, (_, i) => i * 0.5), on = onBeat(f, beats, 0, least);
    on.forEach((d, i) => expect(d).toBeGreaterThanOrEqual(least[i] - 1e-6));
  });
});

describe('captions', () => {
  const f = settleLengths(film([shot('a', 'The sea kept a *secret* nobody could explain.'), shot('b', 'It was loud.')]), timing), track = captionTrack(f, timing);
  it('shows every word once, in order', () => expect(track.flatMap((c) => c.words.map((w) => w.text)).join(' ')).toBe('The sea kept a secret nobody could explain. It was loud.'));
  it('never mixes two lines or overlaps', () => { expect(track.some((c) => c.words.some((w) => w.text === 'explain.') && c.words.some((w) => w.text === 'It'))).toBe(false); for (let i = 1; i < track.length; i++) expect(track[i].start).toBeGreaterThanOrEqual(track[i - 1].end - 1e-6); });
  it('clears a line when the picture changes', () => { const cut = layout(f).placed[0].end, last = track.findLast((c) => c.words.some((w) => w.text === 'explain.'))!; expect(last.end).toBeLessThanOrEqual(Math.max(cut, last.words.at(-1)!.end) + 1e-6); });
  it('finds the words being said', () => { const w = track[1].words[0]; expect(chunkAt(track, (w.at + w.end) / 2)).toBe(track[1]); expect(chunkAt(track, 999)).toBeNull(); });
  it('writes valid subtitles', () => { const srt = toSrt(f, timing); expect(srt).toMatch(/^1\r?\n00:00:00,\d{3} --> 00:00:0\d,\d{3}\r?\n/); expect(srt).not.toContain('*'); expect(srt).toContain('explain.'); });
  it('is empty when switched off or silent', () => expect(toSrt(film([shot('z')]), timing).trim()).toBe(''));
});

describe('sound under the voice', () => {
  it('dips before a line, comes back after it, and stays down across short gaps', () => {
    const p = duckPoints([[1, 2], [2.2, 3], [6, 7]], 0.3);
    expect(levelAt(p, 0)).toBe(1); expect(levelAt(p, 1)).toBeCloseTo(0.3); expect(levelAt(p, 2.1)).toBeLessThan(0.5); expect(levelAt(p, 4.5)).toBeCloseTo(1); expect(levelAt(p, 6.5)).toBeCloseTo(0.3); expect(levelAt(p, 9)).toBe(1);
  });
  const rate = 48000, sine = (amp: number, hz = 1000) => Float32Array.from({ length: rate * 4 }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
  it('measures loudness the broadcast way', () => { const s = sine(10 ** (-20 / 20)); expect(loudness([s, s], rate)).toBeCloseTo(-20, 0); expect(loudness([s], rate)).toBeCloseTo(-23, 0); });
  it('treats silence as silence', () => expect(loudness([new Float32Array(rate)], rate)).toBeLessThan(-60));
  it('brings a quiet mix up to the level apps expect', () => { const s = [sine(0.03), sine(0.03)]; master(s as never, rate, () => {}); expect(loudness(s, rate)).toBeCloseTo(TARGET, 0); });
});
