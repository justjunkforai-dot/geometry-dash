import { COVER_SHAPES, insideCrop } from '../../engine/cover.ts';
import { layout } from '../../engine/film.ts';
import { ASPECTS, type Aspect, type Cover, type Film, type Title } from '../../engine/types.ts';
import { aimed } from '../state/film.ts';
import { ensure, peek } from '../state/scenes.ts';
import { exactClips } from './clips.ts';
import { drawFilm, filmAspect, QUALITY } from './frame.ts';
import { fontReady } from './titles.ts';

const aspectOf = (f: Film, shape: Aspect) => (shape === 'source' ? filmAspect(f) : ASPECTS[shape]);
/** A film of one shot that shows nothing but the cover. */
function coverFilm(f: Film, c: Cover, shape: Aspect): Film {
  const s = f.shots.find((x) => x.id === c.shot) ?? f.shots[0], aspect = aspectOf(f, shape), titles = c.title.text.trim() ? [{ ...c.title, start: -9, end: s.duration + 99 }] : [];
  const g = aimed({ ...f, shape, shots: [{ ...s, titles }], joins: {}, split: undefined, overlay: undefined, edit: undefined, captions: undefined, openings: undefined }, peek, aspect), [t] = g.shots[0].titles;
  if (!t || !c.title.auto || shape !== '9:16') return g;
  return { ...g, shots: [{ ...g.shots[0], titles: [insideCrop(t, aspect)] }] };
}
/** Draws the cover and returns its words as they were placed. */
export async function drawCover(canvas: HTMLCanvasElement, f: Film, c: Cover, shape: Aspect, stale: () => boolean = () => false): Promise<Title | null> {
  const s = f.shots.find((x) => x.id === c.shot) ?? f.shots[0]; if (!s) return null;
  if (!s.clip) await ensure(s.source); await fontReady(c.title.text); if (stale()) return null;
  const clips = await exactClips([s]);
  try {
    await clips.load(s, c.t); if (!s.clip && !peek(s.source)) await ensure(s.source); if (stale()) return null;
    const g = coverFilm(f, c, shape), { width, height } = canvas;
    // A single moment, without motion blur: a cover has to be sharp.
    if (!drawFilm(canvas.getContext('2d', { alpha: false })!, { lay: layout(g), time: Math.min(0.999, c.t) * s.duration, width, height, quality: { ...QUALITY.final, moments: 1 }, frameTime: 1 / f.fps, clip: clips.frames })) throw new Error('The picture of this cover is missing.');
    return g.shots[0].titles[0] ?? null;
  } finally { clips.close(); }
}
/** JPEG, because YouTube takes no more than 2 MB. */
export async function coverFile(f: Film, c: Cover, shape: Aspect): Promise<Blob> {
  const size = COVER_SHAPES.find((x) => x.value === shape)!, canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height; await drawCover(canvas, f, c, shape);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The cover could not be saved.'))), 'image/jpeg', 0.92));
}
