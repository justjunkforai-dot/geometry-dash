import { CAPTIONS } from '../../engine/captions.ts';
import { leastLengths, splitScript } from '../../engine/narration.ts';
import { newId } from '../../engine/shot.ts';
import { cardTitle, loosened } from '../../engine/cards.ts';
import { cardFor, SPOKEN_MOVES, stress } from '../../engine/story.ts';
import { captionRest, SPLIT } from '../../engine/split.ts';
import type { Captions, Edit, Film, Narration, Overlay, Shot, Split, Title } from '../../engine/types.ts';
import { filmAspect } from '../play/frame.ts';
import { isOwn, NARRATION, timingFor, voiceOf } from '../play/voice.ts';
import { voiceFor } from '../../engine/voice/voices.ts';
import { prefs } from './db.ts';
import { edit, patchShot, select, UNAIMED, useFilm, withMove } from './film.ts';
import { ui } from './ui.ts';

export const restOf = (f: Film) => captionRest(f.split, filmAspect(f));
/** The first spoken line gives the film a voice and captions, as they were used last time. */
export function voiced(f: Film): Film {
  if (f.narration && f.captions) return f;
  return { ...f, narration: f.narration ?? prefs.get<Narration>('narration', NARRATION), captions: f.captions ?? { ...prefs.get<Captions>('captions', CAPTIONS), y: restOf(f) } };
}
export const setNarration = (p: Partial<Narration>, tag = '') => edit((f) => { const narration = { ...voiceOf(f), ...p }; if (!isOwn(narration)) prefs.set('narration', narration); return { ...f, narration }; }, tag && `narration.${tag}`);
export const setCaptions = (p: Partial<Captions>, tag = '') => edit((f) => { const captions = { ...CAPTIONS, y: restOf(f), ...f.captions, ...p }; prefs.set('captions', captions); return { ...f, captions }; }, tag && `captions.${tag}`);
export const setEdit = (p: Partial<Edit>) => edit((f) => ({ ...f, edit: { punch: 0, hits: 0, ...f.edit, ...p } }), `edit.${Object.keys(p)[0]}`);
export const setOverlay = (p: Partial<Overlay>) => edit((f) => ({ ...f, overlay: { handle: '', bar: false, ...f.overlay, ...p } }), `overlay.${Object.keys(p)[0]}`);
/** Puts something beside the film, or takes it away. Captions that stood at rest move along to their new place. */
export const setSplit = (p: Partial<Split> | null, tag = '') => edit((f) => { const g: Film = { ...f, split: p ? { ...SPLIT, ...f.split, ...p } : undefined, shots: !p === !f.split ? f.shots : f.shots.map((s) => (s.titles.some((t) => t.placed) ? { ...s, titles: loosened(s.titles) } : s)) }; return f.captions && Math.abs(f.captions.y - restOf(f)) < 0.015 ? { ...g, captions: { ...f.captions, y: restOf(g) } } : g; }, tag && `split.${tag}`);
/** A big word that opens a shot, as opposed to a title someone placed later on. */
export const isCard = (t: Title) => t.style === 'stack' && t.start < 0.4;
const withCard = (s: Shot, text: string): Shot => ({ ...s, titles: [...(text.trim() ? [cardTitle(text)] : []), ...s.titles.filter((t) => !isCard(t))] });
export const setCard = (id: string, text: string) => edit((f) => ({ ...f, shots: f.shots.map((s) => (s.id === id ? withCard(s, text) : s)) }));
/** Marks stressed words and shows the numbers of a script, wherever a line has none yet. Returns how many it marked. */
export function findMoments(): number {
  const { film } = useFilm.getState(); let n = 0, since = 9, last = '', quiet = 1;
  const shots = film.shots.map((s) => {
    if (!s.line) return s; let out = s; const has = s.titles.some(isCard), c = cardFor(s.line); since++; quiet++;
    if (has) since = 0; else if (c && c !== last && since > 1) { out = withCard(out, c); last = c; since = 0; n++; }
    if (s.line.includes('*')) quiet = 0; else if (quiet > 1) { const line = stress(s.line); if (line !== s.line) { out = { ...out, line }; quiet = 0; n++; } }
    return out;
  });
  if (n) edit((f) => ({ ...f, shots, edit: f.edit ?? { punch: 0.7, hits: 0.8 } })); return n;
}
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
    // A script in another language gets a voice that speaks it, unless there were lines before.
    const next = voiced({ ...f, shots }), voice = f.shots.some((s) => s.line) ? voiceOf(next).voice : voiceFor(voiceOf(next).voice, text); return { ...next, narration: { ...voiceOf(next), voice } };
  });
  ui({ panel: 'script', script: 'lines', loop: 'film' });
}

/** Sets a shot's length by hand. A spoken shot can rest longer after its line, but never cuts it off. */
export function setLength(id: string, duration: number) {
  const { film } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id), least = leastLengths(film, timingFor(film))[i] ?? 0;
  patchShot(least ? { duration: Math.max(least, duration), pause: Math.max(0, Math.round((duration - least) * 100) / 100) || undefined } : { duration }, 'duration', id);
}
const pictured = (s: Shot, source: string): Partial<Shot> => ({ source, clip: undefined, standIn: undefined, focus: { ...UNAIMED }, moves: s.moves.length ? s.moves : [{ id: 'dolly-in', amount: 1 }], speed: s.clip ? 'ease' : s.speed });
export const putPicture = (id: string, source: string) => patchShot((s) => pictured(s, source), '', id);
/** Several at once, as one step to undo. */
export const putPictures = (found: Map<string, string>) => edit((f) => ({ ...f, shots: f.shots.map((s) => { const a = found.get(s.id); return a ? { ...s, ...pictured(s, a) } : s; }) }));
