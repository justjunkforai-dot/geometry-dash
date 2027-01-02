import { QUALITY, Renderer, type FrameRequest, type Quality } from '../../engine/gl/renderer.ts';
import { createRig, motionTrack, type Rig } from '../../engine/moves/rig.ts';
import { momentAt, type layout, type Placed } from '../../engine/film.ts';
import { ASPECTS, type Film, type Shot } from '../../engine/types.ts';
import { clamp } from '../../engine/math.ts';
import type { Scene } from '../../engine/scene.ts';
import { onEvict, peek } from '../state/scenes.ts';
import { assetOf } from '../state/library.ts';
import { BackTitles, drawFront } from './titles.ts';
import { drawCaptions } from './captions.ts';
import { drawOverlay, zoomAt } from './hits.ts';
import { sharedAspect, splitAreas } from '../../engine/split.ts';
import { drawSplit } from './split.ts';

/** One WebGL context serves the stage, every tile and the export. Pictures are copied out of it into plain canvases. */
export const glCanvas = document.createElement('canvas');
let made: Renderer | null = null, failure: Error | null = null;
export function gpu(): Renderer {
  if (failure) throw failure;
  if (!made) { try { made = new Renderer(glCanvas); } catch (e) { failure = e as Error; throw e; } onEvict((s) => made!.release(s)); }
  return made;
}
/** Grows, never shrinks while in use: resizing a WebGL canvas is slow. */
export function room(w: number, h: number) {
  if (glCanvas.width < w) glCanvas.width = w;
  if (glCanvas.height < h) glCanvas.height = h;
}

/* Rigs cost a few milliseconds because they search for a crop that never shows an edge, so they are kept. */
const rigs = new Map<string, Rig>(), sceneIds = new WeakMap<Scene, number>();
let sceneCount = 0;
export function rigFor(scene: Scene, shot: Shot, shape?: number): Rig {
  let id = sceneIds.get(scene);
  if (!id) sceneIds.set(scene, (id = ++sceneCount));
  const key = JSON.stringify([id, shape, shot.moves, shot.speed, shot.speed === 'custom' ? shot.curve : 0, shot.duration, shot.focus, shot.relief, shot.lens, shot.effects, shot.seed, shape ? 0 : shot.aspect]);
  const hit = rigs.get(key);
  if (hit) { rigs.delete(key); rigs.set(key, hit); return hit; }
  const rig = createRig(scene, shot, shape);
  rigs.set(key, rig);
  if (rigs.size > 160) rigs.delete(rigs.keys().next().value!);
  return rig;
}
const tracks = new WeakMap<Rig, ReturnType<typeof motionTrack>>();
export function trackFor(rig: Rig, shot: Shot) { let t = tracks.get(rig); if (!t) tracks.set(rig, (t = motionTrack(rig, shot))); return t; }

export function filmAspect(film: Film): number {
  if (film.shape !== 'source') return ASPECTS[film.shape];
  const first = film.shots[0];
  if (!first) return 3 / 2;
  const scene = peek(first.source), asset = assetOf(first.source), size = first.clip ?? scene ?? asset;
  return size && size.height ? clamp(size.width / size.height, 0.4, 2.4) : 3 / 2;
}

/** The shape the shots are filmed in, which is only a part of the frame when the film is split. */
export const shotAspect = (film: Film) => sharedAspect(film.split, filmAspect(film));

export type Picture = { source: TexImageSource; width: number; height: number };
/** Supplies the frame of a video clip for a moment of the shot, or null while it is still loading. */
export type ClipFrames = (shot: Shot, t: number) => Picture | null;

const held = [new BackTitles(), new BackTitles()];
function request(p: Placed, t: number, o: FilmFrame, slot: number): FrameRequest | null {
  const { shot } = p, base = { shot, t, width: o.width, height: o.height, quality: o.quality, frameTime: o.frameTime };
  if (shot.clip) { const picture = o.clip(shot, t); return picture && { ...base, picture }; }
  const scene = peek(shot.source);
  return scene && { ...base, scene, rig: rigFor(scene, shot, o.width / o.height), title: held[slot].get(shot.titles, t * shot.duration, o.width, o.height) };
}

export interface FilmFrame {
  lay: ReturnType<typeof layout>; time: number; width: number; height: number; quality: Quality; frameTime: number; clip: ClipFrames;
  /** Restricts playback to one shot, without the transitions around it. */
  only?: Placed;
  /** The film whose captions, punches and overlay belong on top, when they should be drawn. */
  captions?: Film;
}

/** Renders one moment of the film into `target`. Returns false when a picture is not ready yet. */
export function drawFilm(target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, o: FilmFrame, tw = o.width, th = o.height): boolean {
  const film = o.captions, parts = film?.split && splitAreas(film.split, tw / th);
  if (!parts || !parts.other) { if (!drawShots(target, o, tw, th)) return false; }
  else {
    const { film: a, other } = parts, x = Math.round(a.x * tw), y = Math.round(a.y * th), w = Math.round((a.x + a.w) * tw) - x, h = Math.round((a.y + a.h) * th) - y, k = o.width / tw;
    target.save(); target.beginPath(); target.rect(x, y, w, h); target.clip(); target.translate(x, y);
    const ok = drawShots(target, { ...o, width: Math.max(2, Math.round(w * k)), height: Math.max(2, Math.round(h * k)) }, w, h); target.restore();
    if (!ok || !drawSplit(target, film, other, o.time, tw, th, Math.min(1, k), o.clip)) return false;
  }
  if (film) { drawCaptions(target, film, o.lay, o.time, tw, th); drawOverlay(target, film, o.lay, o.time, tw, th); }
  return true;
}
/** The shots themselves with their titles, filling whatever part of the frame they were given. */
function drawShots(target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, o: FilmFrame, tw: number, th: number): boolean {
  const m = o.only ? { a: o.only, ta: clamp((o.time - o.only.start) / o.only.shot.duration), b: undefined, tb: 0, k: 0 } : momentAt(o.lay, o.time);
  if (!m) return false;
  const a = request(m.a, m.ta, o, 0);
  if (!a) return false;
  const r = gpu(), { width: w, height: h } = o;
  room(w, h);
  const kind = m.a.join.kind;
  if (m.b && kind !== 'cut') {
    const b = request(m.b, m.tb!, o, 1);
    if (!b) return false;
    r.join(a, b, kind, m.k!);
  } else r.render(a);
  target.globalAlpha = 1;
  // When enlarging, stay half a pixel inside: the rest of the shared canvas must not bleed into the edge.
  const i = w === tw && h === th ? 0 : 0.5;
  const z = zoomAt(o.captions, o.lay, o.time), cw = (w - 2 * i) / z, ch = (h - 2 * i) / z;
  target.drawImage(glCanvas, (w - cw) / 2, glCanvas.height - h + (h - ch) / 2, cw, ch, 0, 0, tw, th);
  const front = (p: Placed, t: number, alpha: number) => {
    const list = p.shot.clip ? p.shot.titles.map((x) => ({ ...x, behind: false })) : p.shot.titles;
    if (!list.length || alpha <= 0) return;
    target.save(); target.globalAlpha = alpha; drawFront(target, list, t * p.shot.duration, tw, th); target.restore();
  };
  front(m.a, m.ta, m.b ? 1 - m.k! : 1);
  if (m.b) front(m.b, m.tb!, m.k!);
  return true;
}

export { QUALITY };
