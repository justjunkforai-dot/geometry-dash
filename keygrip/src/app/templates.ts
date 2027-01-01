import { newFilm, onBeat } from '../engine/film.ts';
import { effectById } from '../engine/effects/catalog.ts';
import { moveById } from '../engine/moves/catalog.ts';
import { SCORES } from '../engine/sound/score.ts';
import type { Aspect, Film, JoinKind, Lens, Plan, Shot, SpeedId, Title } from '../engine/types.ts';
import { withMove } from './state/film.ts';
import { shotFrom } from './ui/Pictures.tsx';

interface Beat { move: string | string[]; seconds: number; effect?: string; amount?: number; look?: string; speed?: SpeedId; lens?: Partial<Lens>; join?: JoinKind; joinFor?: number; title?: Partial<Title> & { slot: number } }
export interface Template { id: string; label: string; hint: string; shape: Aspect; score: string; look: string; bars?: number; beats: Beat[]; texts: { label: string; value: string }[] }

/** Each one is a way of telling a story with a handful of photos: what the camera does, in which order, and why it cuts. */
export const TEMPLATES: Template[] = [
  { id: 'launch', label: 'Product launch', hint: 'Out of the dark, around it, then the name', shape: '9:16', score: 'pulse', look: 'slide', texts: [{ label: 'Name', value: 'NEW' }, { label: 'Line', value: 'Available now' }], beats: [
    { move: 'focus-in', seconds: 2, effect: 'relight', join: 'cut' }, { move: 'arc-left', seconds: 2.5, lens: { aperture: 2 }, join: 'flash', joinFor: 0.3 }, { move: 'crash-zoom-in', seconds: 1, join: 'whip', joinFor: 0.4 },
    { move: 'arc-right', seconds: 2, effect: 'dust', lens: { aperture: 1.8 }, join: 'through', joinFor: 0.5 }, { move: 'pull-reveal', seconds: 3.5, title: { slot: 0, style: 'stamp', y: 0.3, behind: true, start: 0.5, end: 3.4 } }] },
  { id: 'trailer', label: 'Film trailer', hint: 'Wide, slow, then everything at once', shape: '21:9', score: 'pulse', look: 'teal', texts: [{ label: 'First card', value: 'This winter' }, { label: 'Title', value: 'THE LONG WAY' }], beats: [
    { move: 'creep', seconds: 4, effect: 'fog', join: 'black', joinFor: 0.8, title: { slot: 0, style: 'wide', size: 0.7, start: 1.2, end: 3.3 } }, { move: 'vertigo-in', seconds: 3, join: 'black', joinFor: 0.6 }, { move: 'handheld', seconds: 2, effect: 'storm', join: 'cut' }, { move: 'whip-pan', seconds: 1, join: 'flash', joinFor: 0.25 }, { move: 'run', seconds: 1, effect: 'embers', join: 'cut' },
    { move: 'super-push', seconds: 3, effect: 'rays', join: 'black', joinFor: 0.6 }, { move: 'drone-rise', seconds: 4, title: { slot: 1, style: 'wide', size: 1.25, start: 0.8, end: 3.9 } }] },
  { id: 'travel', label: 'Travel diary', hint: 'Unhurried, warm, one place after another', shape: '16:9', score: 'lift', look: 'print', texts: [{ label: 'Place', value: 'Somewhere north' }], beats: [
    { move: 'drone-rise', seconds: 4, join: 'dissolve', title: { slot: 0, style: 'wide', size: 0.9, start: 0.8, end: 3.2 } }, { move: 'truck-left', seconds: 3, join: 'depth' }, { move: 'crane-up', seconds: 3, effect: 'rays', join: 'leak' }, { move: 'slider-push', seconds: 3, join: 'dissolve' }, { move: 'dolly-out', seconds: 4 }] },
  { id: 'hype', label: 'Hype cut', hint: 'A cut on every other beat', shape: '9:16', score: 'swagger', look: 'neon', texts: [{ label: 'Shout', value: 'LET\u2019S GO' }], beats: [
    { move: 'punch-steps', seconds: 1.43, join: 'cut' }, { move: 'whip-pan', seconds: 0.72, join: 'cut' }, { move: 'beat-bump', seconds: 1.43, effect: 'glitch', join: 'whip', joinFor: 0.3 }, { move: 'crash-zoom-in', seconds: 0.72, join: 'cut' }, { move: 'fpv-weave', seconds: 1.43, join: 'through', joinFor: 0.35 }, { move: 'crash-zoom-out', seconds: 0.72, join: 'flash', joinFor: 0.25 }, { move: 'bullet-time', seconds: 2.15, title: { slot: 0, style: 'stamp', y: 0.5, behind: true, start: 0.2, end: 2.1 } }] },
  { id: 'portrait', label: 'Portrait', hint: 'Close, quiet, shallow focus', shape: '4:5', score: 'drift', look: 'silver', texts: [{ label: 'Name', value: '' }], beats: [
    { move: ['dolly-in', 'rack-in'], seconds: 4.3, lens: { aperture: 1.8 }, join: 'dissolve', joinFor: 1 }, { move: 'arc-left', seconds: 4.3, effect: 'dust', lens: { aperture: 1.8 }, join: 'dissolve', joinFor: 1 }, { move: 'creep', seconds: 4.3, lens: { aperture: 1.4 }, title: { slot: 0, style: 'plain', y: 0.86, start: 1, end: 4 } }] },
  { id: 'snow', label: 'First snow', hint: 'It starts falling, then time stops', shape: '16:9', score: 'drift', look: 'nordic', texts: [{ label: 'Line', value: 'It was the year it never stopped' }], beats: [
    { move: 'dolly-in', seconds: 4.3, effect: 'snow', amount: 0.6, join: 'dissolve', joinFor: 1, title: { slot: 0, style: 'caption', y: 0.88, start: 1, end: 3.8 } }, { move: 'truck-right', seconds: 4.3, effect: 'snow', amount: 1.2, join: 'dissolve', joinFor: 1 }, { move: 'bullet-time', seconds: 4.3, effect: 'freeze' }] },
  { id: 'machine', label: 'Machine vision', hint: 'Scanned, measured, taken apart', shape: '16:9', score: 'pulse', look: 'none', texts: [{ label: 'Readout', value: 'Subject found' }], beats: [
    { move: 'creep', seconds: 2.5, effect: 'scan', join: 'cut', title: { slot: 0, style: 'caption', x: 0.5, y: 0.9, start: 0.8, end: 2.3 } }, { move: 'arc-left', seconds: 2, effect: 'blueprint', join: 'flash', joinFor: 0.2 }, { move: 'arc-right', seconds: 2, effect: 'points', join: 'cut' }, { move: 'handheld', seconds: 1.5, effect: 'thermal', join: 'cut' }, { move: 'dolly-out', seconds: 3.5, effect: 'disintegrate' }] },
  { id: 'rooms', label: 'House tour', hint: 'Level, steady, room by room', shape: '16:9', score: 'lift', look: 'print', texts: [{ label: 'Address', value: '12 Harbour Street' }], beats: [
    { move: 'pedestal-up', seconds: 3.3, join: 'dissolve', title: { slot: 0, style: 'plain', y: 0.84, start: 0.6, end: 3 } }, { move: 'slider-push', seconds: 3.3, join: 'dissolve' }, { move: 'truck-right', seconds: 3.3, join: 'dissolve' }, { move: 'dolly-in', seconds: 3.3 }] },
  { id: 'loop', label: 'Album loop', hint: 'One square picture that never ends', shape: '1:1', score: 'drift', look: 'sixteen', texts: [], beats: [{ move: 'sway', seconds: 6.9, effect: 'dust', lens: { aperture: 2.8 } }] },
];
export const templateById = new Map(TEMPLATES.map((t) => [t.id, t]));

function titleOf(t: NonNullable<Beat['title']>, text: string, duration: number): Title {
  const { slot: _, ...rest } = t, start = rest.start ?? 0.3;
  return { text, style: 'plain', x: 0.5, y: 0.5, size: 1, color: '#f3f3f2', behind: false, ...rest, start: Math.min(start, duration * 0.4), end: Math.min(rest.end ?? duration - 0.2, duration) };
}

/** Fits the cuts to the score's own tempo. Lengths stay close to what the story asked for. */
export function onScore(film: Film): Film {
  const score = SCORES.find((s) => `score:${s.id}` === film.music?.file);
  if (!score) return film;
  const beat = 60 / score.bpm, lengths = onBeat(film, Array.from({ length: 400 }, (_, i) => i * beat), 0);
  return { ...film, shots: film.shots.map((s, i) => ({ ...s, duration: lengths[i] })) };
}

export async function fromTemplate(t: Template, pictures: string[], texts: string[]): Promise<Film> {
  const film = newFilm(t.label), last = t.beats.length - 1;
  // More pictures than the story has beats: the middle repeats, the ending stays the ending.
  const count = Math.min(24, Math.max(t.beats.length, pictures.length)), beatAt = (i: number) => (i === count - 1 ? t.beats[last] : t.beats[last ? i % last : 0]);
  const shots: Shot[] = [];
  for (let i = 0; i < count; i++) {
    const b = beatAt(i); let s = await shotFrom(pictures[i % pictures.length]);
    if (!s.clip) { const [first, ...more] = [b.move].flat(); s = withMove(s, first, 'replace'); for (const m of more) s = withMove(s, m, 'add'); if (b.speed) s.speed = b.speed; s.effects = b.effect && effectById.has(b.effect) ? [{ id: b.effect, amount: b.amount ?? 1 }] : []; s.lens = { ...s.lens, ...b.lens }; s.duration = b.seconds; } else s.duration = Math.min(s.duration, Math.max(b.seconds, 1.5)), s.clip = { ...s.clip, length: s.duration };
    s.look = { id: b.look ?? t.look, amount: 1 }; if (t.bars) s.adjust = { ...s.adjust, letterbox: t.bars };
    const text = b.title && (i < t.beats.length || i === count - 1) ? texts[b.title.slot]?.trim() : '';
    if (b.title && text) s.titles = [titleOf({ ...b.title, behind: !!b.title.behind && !s.clip }, text, s.duration)];
    shots.push(s);
    if (i < count - 1 && b.join && b.join !== 'cut') film.joins[s.id] = { kind: b.join, duration: b.joinFor ?? 0.7 };
  }
  const score = SCORES.find((s) => s.id === t.score);
  return onScore({ ...film, shape: t.shape, shots, music: score ? { file: `score:${score.id}`, name: score.label, offset: 0, volume: 0.7 } : null });
}

/** Turns a plan from the Director into shots. `pictures[i]` belongs to shot i. */
export async function fromPlan(plan: Plan, pictures: string[], shape: Aspect, score: string | null): Promise<Film> {
  const film = newFilm(plan.title), shots: Shot[] = [];
  for (const [i, p] of plan.shots.entries()) {
    let s = await shotFrom(pictures[i % pictures.length]);
    if (!s.clip) { if (moveById.get(p.move)?.pose) s = withMove(s, p.move, 'replace'); s.effects = p.effect && effectById.has(p.effect) ? [{ id: p.effect, amount: 1 }] : []; s.duration = Math.min(15, Math.max(0.8, p.duration)); }
    shots.push({ ...s, name: p.title, look: { id: p.look, amount: 1 } });
  }
  const made = SCORES.find((s) => s.id === score);
  return onScore({ ...film, shape, shots, music: made ? { file: `score:${made.id}`, name: made.label, offset: 0, volume: 0.65 } : null });
}
