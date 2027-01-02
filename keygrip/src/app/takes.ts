import type { Asset, Film, Job, Shot } from '../engine/types.ts';
import { UNAIMED } from './state/film.ts';

/** Which clips belong to which shots, and how a finished one takes its place. */
const LIVE: Job['status'][] = ['queued', 'running', 'saving'];
export const isLive = (j: Job) => LIVE.includes(j.status);
export const takesOf = (jobs: Job[], film: string) => jobs.filter((j) => j.request.for?.film === film);
/** The clip being made for a shot right now. */
export const takeOfShot = (jobs: Job[], film: string, shot: string) => jobs.find((j) => j.request.for?.film === film && j.request.for.shot === shot && isLive(j));
/** The picture a shot can be filmed from: its own, or the one its clip was made from. */
export const stillOf = (s: Shot): string | undefined => (s.clip ? s.brief?.still : s.source);
/** The shot with a clip in place of its picture. Words, look and timing stay; the camera move and the effects are in the clip now. */
export function withTake(s: Shot, a: Asset, still: string | undefined): Shot {
  const all = Math.max(0.3, Math.min(a.duration || 5, 30));
  return { ...s, source: `asset:${a.id}`, clip: { start: 0, length: Math.min(all, s.duration), width: a.width, height: a.height }, moves: [], effects: [], speed: 'linear', focus: { ...UNAIMED }, standIn: undefined, sound: { on: s.sound.on, volume: s.line ? 0.45 : 0.8 }, brief: { picture: '', search: '', ...s.brief, still } };
}
/** Puts finished clips into a film. Returns the same film when none fits. */
export function place(film: Film, done: Job[], all: Job[]): Film {
  let out = film;
  for (const j of done) {
    const to = j.request.for!, made = new Set(takesOf(all, film.id).filter((x) => x.request.for!.shot === to.shot).flatMap((x) => x.assets.map((a) => `asset:${a.id}`)));
    const fits = (s: Shot) => s.id === to.shot && (s.source === to.source || made.has(s.source)), put = (s: Shot): Shot => withTake(s, j.assets[0], j.request.task === 'image-to-video' ? (s.clip ? s.brief?.still : s.source) : undefined);
    const hit = out.shots.find(fits) ?? out.openings?.find((s) => s && fits(s)); if (!hit) continue;
    // All openings of a film show the same picture, so they also share the clip.
    const first = out.shots[0]?.id === to.shot || !!out.openings?.some((s) => s?.id === to.shot), old = hit.source, change = (s: Shot, opening: boolean) => (s.id === to.shot || (first && opening && s.source === old) ? put(s) : s);
    out = { ...out, shots: out.shots.map((s, i) => change(s, i === 0)), ...(out.openings ? { openings: out.openings.map((s) => s && change(s, true)) } : null) };
  }
  return out;
}
