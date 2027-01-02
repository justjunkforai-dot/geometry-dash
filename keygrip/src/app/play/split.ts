import { drawLoop } from '../../engine/loops/index.ts';
import type { Area } from '../../engine/split.ts';
import type { Film, Shot, Split } from '../../engine/types.ts';
import { blankShot } from '../state/film.ts';
import { assetOf } from '../state/library.ts';
import type { ClipFrames } from './frame.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const SPLIT_ID = 'split';
let made: { with: string; length: number; shot: Shot } | null = null;
/** A clip of the person's own in the other half behaves like a shot that starts again when it is over. */
export function splitShot(split: Split | undefined): Shot | null {
  const a = split?.with.startsWith('asset:') ? assetOf(split.with) : undefined; if (!split || a?.kind !== 'video' || !a.duration) return null;
  if (made?.with !== split.with || made.length !== a.duration) made = { with: split.with, length: a.duration, shot: { ...blankShot(split.with), id: SPLIT_ID, speed: 'linear', duration: a.duration, moves: [], clip: { start: 0, length: a.duration, width: a.width, height: a.height } } };
  return made.shot;
}
/** The moment of that clip, from 0 to 1, for a moment of the film. */
export const splitTime = (split: Split, shot: Shot, time: number) => ((time + split.from) % shot.duration) / shot.duration;

/** Draws the other half. Returns false while a clip is still loading. */
export function drawSplit(g: Ctx, film: Film, area: Area, time: number, w: number, h: number, fine: number, clip: ClipFrames): boolean {
  const split = film.split!, x = Math.round(area.x * w), y = Math.round(area.y * h), W = Math.round((area.x + area.w) * w) - x, H = Math.round((area.y + area.h) * h) - y, shot = splitShot(split);
  const picture = shot && clip(shot, splitTime(split, shot, time)); if (shot && !picture) return false;
  g.save(); g.translate(x, y);
  if (picture) { const k = Math.max(W / picture.width, H / picture.height), sw = W / k, sh = H / k; g.drawImage(picture.source as CanvasImageSource, (picture.width - sw) / 2, (picture.height - sh) / 2, sw, sh, 0, 0, W, H); }
  // A clip that is no longer in the library leaves a loop in its place.
  else drawLoop(g, split.with.startsWith('loop:') ? split.with.slice(5) : 'rhythm', time + split.from, W, H, film.captions?.accent ?? '#ffd60a', fine);
  g.restore(); return true;
}
