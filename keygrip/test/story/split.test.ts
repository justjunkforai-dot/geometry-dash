import { describe, expect, it } from 'vitest';
import { captionRest, pickLoop, readSplit, sharedAspect, splitAreas, SPLIT } from '../../src/engine/split.ts';
import { LOOPS } from '../../src/engine/loops/list.ts';
import { toneOf, Walk } from '../../src/engine/loops/tone.ts';

describe('a split frame', () => {
  const tall = 9 / 16, wide = 16 / 9, split = { ...SPLIT, share: 0.6 };
  it('is the whole frame without a split', () => { expect(splitAreas(undefined, tall)).toEqual({ film: { x: 0, y: 0, w: 1, h: 1 }, other: null }); expect(sharedAspect(undefined, tall)).toBe(tall); });
  it('lies on top of each other in a tall frame and side by side in a wide one', () => {
    for (const aspect of [tall, 1, wide]) for (const side of ['after', 'before'] as const) { const { film, other } = splitAreas({ ...split, side }, aspect); expect(film.w * film.h + other!.w * other!.h).toBeCloseTo(1); expect(film.w * film.h).toBeCloseTo(0.6); expect(aspect < 1.2 ? film.w : film.h).toBe(1); }
    expect(splitAreas({ ...split, side: 'before' }, tall).film.y).toBeCloseTo(0.4);
    expect(sharedAspect(split, tall)).toBeCloseTo(tall / 0.6); expect(sharedAspect(split, wide)).toBeCloseTo(wide * 0.6);
  });
  it('carries the captions on its seam', () => { expect(captionRest(split, tall)).toBe(0.6); expect(captionRest({ ...split, side: 'before' }, tall)).toBeCloseTo(0.4); expect(captionRest(split, wide)).toBe(captionRest(undefined, wide)); });
  it('is read carefully from stored films', () => {
    expect(readSplit(undefined)).toBeUndefined(); expect(readSplit({ with: 'loop:nothing' })).toBeUndefined(); expect(readSplit({ with: 'https://example.com/a.mp4' })).toBeUndefined();
    expect(readSplit({ with: 'loop:rings', share: 9, side: 'left', from: -3 })).toEqual({ with: 'loop:rings', share: 0.75, side: 'after', from: 0 }); expect(readSplit({ with: 'asset:x', share: NaN })!.share).toBe(0.5);
  });
  it('can draw lots for a loop', () => { for (const r of [0, 0.5, 0.999, 1]) expect(LOOPS.some((l) => `loop:${l.id}` === pickLoop('loop:any', r))).toBe(true); expect(pickLoop('asset:a', 0.3)).toBe('asset:a'); });
});
describe('a loop with a memory', () => {
  it('gives the same moment whatever was asked before', () => {
    const make = () => new Walk<{ x: number; v: number }>(() => ({ x: 0, v: 1 }), (s, dt, n) => { s.v += Math.sin(n * 0.37) * dt; s.x += s.v * dt; }), straight = structuredClone(make().at(17.3)), walk = make();
    for (const t of [3, 40, 2, 17.3]) walk.at(t); expect(walk.at(17.3)).toEqual(straight); walk.at(0); expect(walk.at(17.3)).toEqual(straight); walk.at(60); walk.at(17.9); expect(walk.at(17.3)).toEqual(straight);
  });
  it('takes its colours from the captions', () => { expect(toneOf('#ff0000').h).toBe(0); expect(Math.round(toneOf('#39c6f0').h)).toBe(194); expect(toneOf('#f3f3f2').h).toBe(210); });
});
