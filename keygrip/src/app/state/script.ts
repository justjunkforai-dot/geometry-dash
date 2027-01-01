import { CAPTIONS, restingHeight } from '../../engine/captions.ts';
import { leastLengths, splitScript } from '../../engine/narration.ts';
import { newId } from '../../engine/shot.ts';
import type { Captions, Film, Narration, Shot } from '../../engine/types.ts';
import { filmAspect } from '../play/frame.ts';
import { NARRATION, timingFor, voiceOf } from '../play/voice.ts';
import { prefs } from './db.ts';
import { edit, patchShot, select, UNAIMED, useFilm, withMove } from './film.ts';
import { ui } from './ui.ts';

/** Camera moves that suit a voice: each goes somewhere, none fights the words, and neighbours differ. */
export const SPOKEN_MOVES = ['dolly-in', 'truck-right', 'arc-left', 'dolly-out', 'pedestal-up', 'arc-right', 'truck-left', 'slider-push', 'crane-up', 'creep'];

/** The first spoken line gives the film a voice and captions, as they were used last time. */
export function voiced(f: Film): Film {
  if (f.narration && f.captions) return f;
  return { ...f, narration: f.narration ?? prefs.get<Narration>('narration', NARRATION), captions: f.captions ?? { ...prefs.get<Captions>('captions', CAPTIONS), y: restingHeight(filmAspect(f)) } };
}
export const setNarration = (p: Partial<Narration>, tag = '') => edit((f) => { const narration = { ...voiceOf(f), ...p }; prefs.set('narration', narration); return { ...f, narration }; }, tag && `narration.${tag}`);
export const setCaptions = (p: Partial<Captions>, tag = '') => edit((f) => { const captions = { ...CAPTIONS, y: restingHeight(filmAspect(f)), ...f.captions, ...p }; prefs.set('captions', captions); return { ...f, captions }; }, tag && `captions.${tag}`);
export const setLine = (id: string, line: string) => edit((f) => voiced({ ...f, shots: f.shots.map((s) => (s.id === id ? { ...s, line: line || undefined } : s)) }), `line.${id}`);

/** Another shot of the same picture, filmed differently. */
function sibling(s: Shot, n: number): Shot {
  const next: Shot = { ...structuredClone(s), id: newId(), name: '', titles: [], line: undefined, pause: undefined, brief: undefined, effects: [], seed: 1 + Math.floor(Math.random() * 998) }, used = s.moves[0]?.id;
  if (s.clip) return next;
  const list = SPOKEN_MOVES.filter((m) => m !== used); return withMove(next, list[n % list.length], 'replace');
}
/** Cuts a line in two. The second half gets a shot of its own right after the first. */
export function splitLine(id: string, before: string, after: string): string {
  const { film } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id); if (i < 0) return id;
  const next = { ...sibling(film.shots[i], i), line: after.trim() || undefined };
  edit((f) => voiced({ ...f, shots: [...f.shots.slice(0, i), { ...f.shots[i], line: before.trim() || undefined }, next, ...f.shots.slice(i + 1)], joins: moved(f, id, next.id) }));
  select(next.id); return next.id;
}
/** A transition that followed the first half now follows the second. */
const moved = (f: Film, from: string, to: string) => { const { [from]: j, ...rest } = f.joins; return j ? { ...rest, [to]: j } : f.joins; };
/** Joins a line to the one before it and takes its shot out. Returns the shot that is left and where the two met. */
export function mergeLine(id: string): { id: string; at: number } | null {
  const { film } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id); if (i < 1) return null;
  const a = film.shots[i - 1], b = film.shots[i], first = a.line ?? '', line = [first, b.line ?? ''].filter(Boolean).join(' ');
  edit((f) => { const { [a.id]: _, ...rest } = f.joins; return { ...f, shots: f.shots.filter((s) => s.id !== id).map((s) => (s.id === a.id ? { ...s, line: line || undefined } : s)), joins: moved({ ...f, joins: rest }, id, a.id) }; });
  select(a.id); return { id: a.id, at: first ? first.length + 1 : 0 };
}

/** Lays a whole script over the film from one shot onwards: one line per shot, with new shots when there are more lines. */
export function layScript(text: string, from?: string) {
  const lines = splitScript(text); if (!lines.length) return;
  edit((f) => {
    const start = Math.max(0, f.shots.findIndex((s) => s.id === from)), shots = f.shots.slice(), base = f.shots.length;
    if (!base) return f;
    lines.forEach((line, n) => {
      const i = start + n;
      if (i < shots.length && (!shots[i].line || i === start)) shots[i] = { ...shots[i], line };
      else if (i < shots.length) shots.splice(i, 0, { ...sibling(shots[i - 1], n), line });
      else shots.push({ ...sibling(f.shots[i % base], n), line });
    });
    return voiced({ ...f, shots });
  });
  ui({ panel: 'script', script: 'lines', loop: 'film' });
}

/** Sets a shot's length by hand. A spoken shot can rest longer after its line, but never cuts it off. */
export function setLength(id: string, duration: number) {
  const { film } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id), least = leastLengths(film, timingFor(film))[i] ?? 0;
  patchShot(least ? { duration: Math.max(least, duration), pause: Math.max(0, Math.round((duration - least) * 100) / 100) || undefined } : { duration }, 'duration', id);
}
export const putPicture = (id: string, source: string) => patchShot((s) => ({ source, clip: undefined, focus: { ...UNAIMED }, moves: s.moves.length ? s.moves : [{ id: 'dolly-in', amount: 1 }], speed: s.clip ? 'ease' : s.speed }), '', id);
