import { describe, expect, it } from 'vitest';
import { cardTitle, covered, inked, placeCard, loosened, sightOf, stackOf } from '../../src/engine/cards.ts';
import { layout, newFilm } from '../../src/engine/film.ts';
import { hitsOf, punchAt } from '../../src/engine/hits.ts';
import { defaultShot } from '../../src/engine/shot.ts';
import { renderHits } from '../../src/engine/sound/hits.ts';
import type { Film, Shot } from '../../src/engine/types.ts';

const shot = (id: string, line: string, more: Partial<Shot> = {}): Shot => ({ ...defaultShot('a', { subject: { x: 0.5, y: 0.5 } } as never), id, line, duration: 3, titles: [], ...more });
const film = (shots: Shot[], joins: Film['joins'] = {}): Film => ({ ...newFilm('t'), shots, joins });
const timing = (s: Shot) => ({ duration: 2, words: (s.line ?? '').split(' ').map((_, i) => ({ at: 0.1 + i * 0.4, end: 0.4 + i * 0.4 })) }) as never;

describe('hits', () => {
  it('opens with one, lands on hard cuts, and skips soft ones', () => {
    const f = film([shot('a', 'One two'), shot('b', 'three four'), shot('c', 'five six')], { b: { kind: 'dissolve', duration: 0.5 } }), h = hitsOf(f, timing, layout(f));
    expect(h.map((x) => x.kind)).toEqual(['open', 'cut']); expect(h[1].at).toBeCloseTo(3);
  });
  it('lands on the stressed word when it is spoken', () => { const f = film([shot('a', 'One two *three* four')]), h = hitsOf(f, timing, layout(f)).find((x) => x.kind === 'word')!; expect(h.at).toBeGreaterThan(0.8); expect(h.at).toBeLessThan(1.3); });
  it('lets a big word win over the cut it sits on', () => { const f = film([shot('a', 'One'), shot('b', 'two', { titles: [cardTitle('10 seconds')] })]); expect(hitsOf(f, timing, layout(f)).map((x) => x.kind)).toEqual(['open', 'card']); });
  it('never stacks two hits on top of each other', () => { const f = film([shot('a', '*One* *two* *three* *four* *five*'), shot('b', '*One* two')]), h = hitsOf(f, timing, layout(f)); for (let i = 1; i < h.length; i++) expect(h[i].at - h[i - 1].at).toBeGreaterThan(0.3); });
});
describe('the zoom', () => {
  const h = [{ at: 1, kind: 'word' as const, strength: 1 }];
  it('is still before, strongest on the word, and gone soon after', () => { expect(punchAt(h, 0.9, 1)).toBe(1); expect(punchAt(h, 1.02, 1)).toBeCloseTo(1.07, 2); expect(punchAt(h, 1.3, 1)).toBeLessThan(1.025); expect(punchAt(h, 2.5, 1)).toBeCloseTo(1, 3); });
  it('can be turned down and off', () => { expect(punchAt(h, 1.02, 0.5)).toBeCloseTo(1.035, 2); expect(punchAt(h, 1.02, 0)).toBe(1); });
  it('never zooms out', () => { for (let t = 0; t < 3; t += 0.01) expect(punchAt(h, t, 1)).toBeGreaterThanOrEqual(1); });
});
describe('their sound', () => {
  const rate = 48000, hits = [{ at: 0, kind: 'open' as const, strength: 0.8 }, { at: 1.5, kind: 'cut' as const, strength: 1 }, { at: 3, kind: 'word' as const, strength: 1 }, { at: 4.5, kind: 'card' as const, strength: 1 }], [l, r] = renderHits(hits, 7, rate);
  const peak = (from: number, to: number) => { let at = 0, top = 0; for (let i = Math.floor(from * rate); i < to * rate; i++) { const v = Math.abs(l[i]) + Math.abs(r[i]); if (v > top) { top = v; at = i / rate; } } return { at, top: top / 2 }; };
  it('fills exactly the film, without clipping or silence', () => { expect(l.length).toBe(7 * rate); for (const c of [l, r]) for (const v of c) if (!(Math.abs(v) < 1)) throw new Error(`clipped ${v}`); for (const h of hits) expect(peak(h.at, h.at + 0.5).top, h.kind).toBeGreaterThan(0.03); });
  it('peaks on the moment, not after it', () => { expect(Math.abs(peak(1.2, 1.9).at - 1.5)).toBeLessThan(0.09); expect(Math.abs(peak(2.8, 3.4).at - 3)).toBeLessThan(0.09); expect(Math.abs(peak(4.2, 5).at - 4.5)).toBeLessThan(0.1); });
  it('is the same every time', () => { expect(renderHits(hits, 7, rate)[0].slice(70000, 70050)).toEqual(l.slice(70000, 70050)); });
  it('copes with a hit that starts before the film', () => { expect(() => renderHits([{ at: 0.01, kind: 'card', strength: 1 }], 1, rate)).not.toThrow(); });
});
describe('big words', () => {
  const sight = (inside: (x: number, y: number) => boolean) => (x: number, y: number) => [inside(x, y)], t = cardTitle('10 seconds'), tall = 9 / 16;
  it('can be placed again until someone moves them', () => { const s = sight((x, y) => x > 0.42 && x < 0.58 && y > 0.2), p = placeCard(t, s, tall), [again] = loosened([p]); expect(again.auto).toBe(true); expect(placeCard(again, s, tall)).toEqual(p); const moved = { ...p, y: p.y + 0.1 }; expect(loosened([moved])).toEqual([moved]); });
  it('stand behind a subject that only touches them', () => { const p = placeCard(t, sight((x, y) => x > 0.42 && x < 0.58 && y > 0.2), tall); expect(p.behind).toBe(true); expect(p.auto).toBeUndefined(); });
  it('move out of the way of a wall, and stand in front if there is no way round', () => { const wall = sight((_, y) => y > 0.34), p = placeCard(t, wall, tall); expect(p.behind).toBe(true); expect(Math.max(...covered(p, p.y, wall, tall))).toBeLessThan(0.42); expect(placeCard(t, sight(() => true), tall)).toMatchObject({ behind: false }); });
  it('count the worst moment of the shot', () => { expect(covered(t, 0.3, sight(() => true), tall)).toEqual([1, 1]); expect(covered(t, 0.3, sight(() => false), tall)).toEqual([0, 0]); expect(covered(t, 0.3, () => [false, true], tall)).toEqual([1, 1]); });
  it('are set like a poster', () => { expect(cardTitle('10 seconds').text).toBe('10\nSECONDS'); expect(cardTitle(' 3:07 am ').text).toBe('3:07 AM'); expect(cardTitle('#1').text).toBe('#1'); const s = stackOf('10\nSECONDS', 1080, 1920, 1); expect(s.lines[0].px).toBeGreaterThan(s.lines[1].px * 1.8); expect(s.w).toBeLessThanOrEqual(1080 * 0.92); expect(s.h).toBeLessThan(1920 * 0.36); });
  it('follow the camera: what a push brings closer, covers more', () => {
    const w = 90, h = 160, n = w * h, subject = new Uint8Array(n), front = new Float32Array(n).fill(0.2); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot((x - 45) / 90, (y - 80) / 90) < 0.3) { subject[y * w + x] = 255; front[y * w + x] = 0.6; }
    const scene = { width: 900, height: 1600, maps: { w, h, padX: 0, padY: 0, subject, front, back: front, mid: front, midOn: new Uint8Array(n), cut: new Uint8Array(n).fill(255), hole: new Uint8Array(n), shiftX: new Int8Array(n), shiftY: new Int8Array(n) }, subject: { x: 0.5, y: 0.5, disparity: 0.6, found: true } } as never, still = { ...defaultShot('a', { subject: { x: 0.5, y: 0.5 } } as never), moves: [], effects: [] } as Shot;
    const held = sightOf(scene, still, tall), pushed = sightOf(scene, { ...still, moves: [{ id: 'super-push', amount: 1 }] }, tall); expect(held(0.5, 0.5)).toEqual([true, true, true, true]); expect(held(0.05, 0.05).some(Boolean)).toBe(false); expect(Math.max(...covered(t, 0.25, pushed, tall))).toBeGreaterThan(Math.max(...covered(t, 0.25, held, tall)));
    const sky = (top: number) => ({ w: 4, h: 4, at: [...Array(8).fill(top), ...Array(8).fill(0.1)] }); expect(inked(t, scene, still, tall, sky(0.9)).color).toBe('#161616'); expect(inked(t, scene, still, tall, sky(0.4)).color).toBe(t.color);
  });
});
