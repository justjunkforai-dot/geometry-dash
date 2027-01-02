import { restingHeight } from './captions.ts';
import { loopById, LOOPS } from './loops/list.ts';
import type { Split } from './types.ts';

/** A rectangle in fractions of the frame. */
export interface Area { x: number; y: number; w: number; h: number }
const WHOLE: Area = { x: 0, y: 0, w: 1, h: 1 };
/** Tall and square frames are divided across, wide ones down the middle. */
export const stacked = (aspect: number) => aspect < 1.2;
export function splitAreas(split: Split | undefined, aspect: number): { film: Area; other: Area | null } {
  if (!split) return { film: WHOLE, other: null };
  const a = split.share, b = 1 - a, first = split.side === 'after';
  return stacked(aspect)
    ? { film: { x: 0, y: first ? 0 : b, w: 1, h: a }, other: { x: 0, y: first ? a : 0, w: 1, h: b } }
    : { film: { x: first ? 0 : b, y: 0, w: a, h: 1 }, other: { x: first ? a : 0, y: 0, w: b, h: 1 } };
}
/** The shape of the part that shows the shots, which is what cameras and pictures have to fit. */
export const sharedAspect = (split: Split | undefined, aspect: number) => { const { w, h } = splitAreas(split, aspect).film; return (aspect * w) / h; };
/** Where captions stand when nobody moved them: on the seam of a divided frame. */
export const captionRest = (split: Split | undefined, aspect: number) => (split && stacked(aspect) ? (split.side === 'after' ? split.share : 1 - split.share) : restingHeight(aspect));
export const SPLIT: Split = { with: 'loop:runner', share: 0.5, side: 'after', from: 0 };
/** What a stored film says, or nothing if it makes no sense. */
export function readSplit(v: unknown): Split | undefined {
  const s = v as Partial<Split> | null | undefined; if (!s || typeof s.with !== 'string') return undefined;
  const loop = s.with.startsWith('loop:'); if (loop ? !loopById.has(s.with.slice(5)) : !s.with.startsWith('asset:')) return undefined;
  const num = (x: unknown, d: number, a: number, b: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d);
  return { with: s.with, share: num(s.share, 0.5, 0.3, 0.75), side: s.side === 'before' ? 'before' : 'after', from: num(s.from, 0, 0, 36000) };
}
/** A channel can ask for a different loop each time. */
export const pickLoop = (choice: string, roll: number) => (choice === 'loop:any' ? `loop:${LOOPS[Math.min(LOOPS.length - 1, Math.floor(roll * LOOPS.length))].id}` : choice);
