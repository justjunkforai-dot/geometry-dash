import type { Film, Join, JoinKind, Shot } from './types.ts';
import { newId } from './shot.ts';

export const JOINS: { id: JoinKind; label: string; hint: string; duration: number }[] = [
  { id: 'cut', label: 'Cut', hint: 'Straight to the next shot', duration: 0 },
  { id: 'dissolve', label: 'Dissolve', hint: 'One picture melts into the next', duration: 0.7 },
  { id: 'depth', label: 'Depth wipe', hint: 'The distance changes first, the subject last', duration: 1 },
  { id: 'whip', label: 'Whip', hint: 'A fast pan that lands somewhere else', duration: 0.5 },
  { id: 'through', label: 'Fly through', hint: 'Into one frame, out of the other', duration: 0.6 },
  { id: 'flash', label: 'Flash', hint: 'A camera goes off', duration: 0.35 },
  { id: 'black', label: 'Dip to black', hint: 'A breath between scenes', duration: 0.9 },
  { id: 'leak', label: 'Light leak', hint: 'Someone opened the camera back', duration: 0.9 },
];
export const joinById = new Map(JOINS.map((j) => [j.id, j]));
const CUT: Join = { kind: 'cut', duration: 0 };

export interface Placed { shot: Shot; index: number; start: number; end: number; join: Join; /** Overlap with the next shot, after clamping. */ overlap: number }

/** Lays the shots out in time. A transition never eats more than 45% of either neighbour, so two can never collide. */
export function layout(film: Pick<Film, 'shots' | 'joins'>): { placed: Placed[]; total: number } {
  const placed: Placed[] = [];
  let at = 0;
  film.shots.forEach((shot, index) => {
    const next = film.shots[index + 1], join = (next && film.joins[shot.id]) || CUT;
    const overlap = next && join.kind !== 'cut' ? Math.min(join.duration, shot.duration * 0.45, next.duration * 0.45) : 0;
    placed.push({ shot, index, start: at, end: at + shot.duration, join, overlap });
    at += shot.duration - overlap;
  });
  const last = placed[placed.length - 1];
  return { placed, total: last ? last.end : 0 };
}

export interface Moment { a: Placed; /** 0..1 through shot a. */ ta: number; b?: Placed; tb?: number; /** 0..1 through the transition. */ k?: number }

/** What is on screen at a given second of the film. */
export function momentAt({ placed, total }: ReturnType<typeof layout>, time: number): Moment | null {
  if (!placed.length) return null;
  const t = Math.min(Math.max(0, time), Math.max(0, total - 1e-6));
  let i = placed.length - 1;
  while (i > 0 && t < placed[i].start) i--;
  const cur = placed[i], prev = placed[i - 1], share = (p: Placed) => Math.min(1, Math.max(0, (t - p.start) / p.shot.duration));
  if (prev && prev.overlap > 0 && t < prev.end) return { a: prev, ta: share(prev), b: cur, tb: share(cur), k: (t - cur.start) / prev.overlap };
  return { a: cur, ta: share(cur) };
}

export function newFilm(name = 'Untitled film'): Film {
  return { id: newId(), name, shape: 'source', fps: 24, shots: [], joins: {}, music: null, updatedAt: Date.now() };
}

/**
 * Retimes shots so every cut lands on a beat. Each shot gets the nearest whole number of beats to the length it has now,
 * at least one, and never less than `least`. Returns new durations in order.
 */
export function onBeat(film: Film, beats: number[], offset: number, least: number[] = []): number[] {
  const grid = beats.map((b) => b - offset).filter((b) => b > 0.02), { placed } = layout(film), out: number[] = [];
  if (grid.length < 2) return film.shots.map((s) => s.duration);
  const step = (grid[grid.length - 1] - grid[0]) / (grid.length - 1);
  // Past the end of the music, keep counting at its tempo.
  const beat = (i: number) => (i < grid.length ? grid[i] : grid[grid.length - 1] + (i - grid.length + 1) * step);
  let start = 0, from = 0;
  for (const p of placed) {
    // The cut is heard in the middle of a transition, so that is what lands on the beat.
    const want = start + p.shot.duration - p.overlap / 2;
    let i = from, best = from;
    for (; i < from + 400 && beat(i) < want + step * 2; i++) if (Math.abs(beat(i) - want) < Math.abs(beat(best) - want)) best = i;
    while (beat(best) + p.overlap / 2 - start < Math.max(0.4, p.overlap * 2.3, least[p.index] ?? 0) - 1e-3) best++;
    const d = Math.round((beat(best) + p.overlap / 2 - start) * 1000) / 1000;
    out.push(d); from = best + 1; start += d - p.overlap;
  }
  return out;
}
