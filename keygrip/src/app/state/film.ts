import { readSplit } from '../../engine/split.ts';
import { create } from 'zustand';
import { layout, newFilm } from '../../engine/film.ts';
import { LENS, NO_ADJUST, newId } from '../../engine/shot.ts';
import { moveById } from '../../engine/moves/catalog.ts';
import { effectById } from '../../engine/effects/catalog.ts';
import { CAPTIONS, captionStyle } from '../../engine/captions.ts';
import { cardTitle, inked, placeCard, sightOf, type Light, type Sight } from '../../engine/cards.ts';
import { tidyOpenings } from '../../engine/openings.ts';
import type { Scene } from '../../engine/scene.ts';
import type { Film, Join, Layer, Shot } from '../../engine/types.ts';

export const MOST_LAYERS = 3;
const DEPTH = 200;

interface FilmState {
  film: Film;
  shotId: string | null;
  past: Film[]; future: Film[];
  /** True until the person changes anything: the opening sample may then be replaced freely. */
  untouched: boolean;
}

export const useFilm = create<FilmState>(() => ({ film: newFilm(), shotId: null, past: [], future: [], untouched: true }));

let lastTag = '', lastAt = 0;
/** Every change goes through here. Edits with the same tag in quick succession (a slider being dragged) undo as one. */
export function edit(change: (f: Film) => Film, tag = '') {
  const { film, past } = useFilm.getState(), next = change(film), now = performance.now();
  if (next === film) return;
  const merge = tag !== '' && tag === lastTag && now - lastAt < 900;
  lastTag = tag; lastAt = now;
  useFilm.setState({ film: { ...next, updatedAt: Date.now() }, past: merge ? past : [...past.slice(-DEPTH), film], future: [], untouched: false });
}
const travel = (from: 'past' | 'future') => () => {
  const s = useFilm.getState(), stack = s[from], film = stack[stack.length - 1];
  if (!film) return;
  lastTag = '';
  const shotId = film.shots.some((x) => x.id === s.shotId) ? s.shotId : film.shots[0]?.id ?? null;
  if (from === 'past') useFilm.setState({ film, shotId, past: stack.slice(0, -1), future: [...s.future, s.film] });
  else useFilm.setState({ film, shotId, future: stack.slice(0, -1), past: [...s.past, s.film] });
};
export const undo = travel('past'), redo = travel('future');

export const select = (shotId: string | null) => { if (useFilm.getState().shotId !== shotId) useFilm.setState({ shotId }); };
export const currentShot = (s: FilmState): Shot | null => s.film.shots.find((x) => x.id === s.shotId) ?? s.film.shots[0] ?? null;
export const useShot = () => useFilm(currentShot);

/** Replaces the whole film, for opening and templates. Undoable unless `fresh`. */
export function openFilm(film: Film, fresh = true) {
  lastTag = '';
  const { film: old, past } = useFilm.getState();
  useFilm.setState({ film, shotId: film.shots[0]?.id ?? null, past: fresh ? [] : [...past, old], future: [], untouched: false });
}

export function patchShot(patch: Partial<Shot> | ((s: Shot) => Partial<Shot>), tag = '', id?: string) {
  const target = id ?? currentShot(useFilm.getState())?.id;
  if (!target) return;
  edit((f) => ({ ...f, shots: f.shots.map((s) => (s.id === target ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s)) }), tag && `${target}.${tag}`);
}

/** A new shot looks at the exact middle until its picture has been understood; then it looks at the subject. */
export const UNAIMED = { x: 0.5, y: 0.5 };
const LIGHT = new WeakMap<Scene, Light>();
function lightOf(scene: Scene): Light {
  const had = LIGHT.get(scene); if (had) return had;
  const w = 48, h = 48, g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(scene.front, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h), light = { w, h, at: Float32Array.from({ length: w * h }, (_, i) => (data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722) / 255) };
  LIGHT.set(scene, light); return light;
}
/** Points unaimed shots at their subject and finds the right spot for big words, as far as the pictures are known. */
export function aimed(film: Film, scene: (source: string) => Scene | null | undefined, aspect: number): Film {
  let changed = false;
  const shots = film.shots.map((s) => {
    const loose = s.focus.x === UNAIMED.x && s.focus.y === UNAIMED.y, cards = s.titles.some((t) => t.auto);
    if (s.clip ? !cards : !loose && !cards) return s;
    if (s.clip) { changed = true; return { ...s, titles: s.titles.map(({ auto, ...t }) => (auto ? { ...t, behind: false } : t)) }; }
    const at = scene(s.source); if (!at) return s;
    const focus = loose ? { x: at.subject.x, y: at.subject.y } : s.focus; if (!cards && focus.x === s.focus.x && focus.y === s.focus.y) return s;
    changed = true; let sight: Sight | undefined; return { ...s, focus, titles: cards ? s.titles.map((t) => (t.auto ? inked(placeCard(t, (sight ??= sightOf(at, { ...s, focus }, aspect)), aspect), at, { ...s, focus }, aspect, lightOf(at)) : t)) : s.titles };
  });
  return changed ? { ...film, shots } : film;
}
/** Not an edit, so it leaves the undo history alone. */
export function settleFocus(scene: (source: string) => Scene | null | undefined, aspect: (f: Film) => number) { const { film } = useFilm.getState(), next = aimed(film, scene, aspect(film)); if (next !== film) useFilm.setState({ film: next }); }
export function blankShot(source: string, focus = UNAIMED): Shot {
  return {
    id: newId(), name: '', source, moves: [{ id: 'dolly-in', amount: 1 }], speed: 'ease', curve: [[0, 0], [0.5, 0.5], [1, 1]], duration: 4, aspect: 'source',
    focus: { ...focus }, relief: 1, lens: { ...LENS }, effects: [], look: { id: 'none', amount: 1 }, adjust: { ...NO_ADJUST }, titles: [], sound: { on: true, volume: 0.8 }, seed: 1 + Math.floor(Math.random() * 998),
  };
}

/** Applies what a move needs beyond its path: its pace, and lens settings such as an open aperture for a focus pull. */
export function withMove(shot: Shot, id: string, mode: 'replace' | 'add'): Shot {
  const move = moveById.get(id);
  if (!move) return shot;
  const moves = mode === 'replace' ? [{ id, amount: 1 }] : [...shot.moves.filter((m) => m.id !== id), { id, amount: 1 }].slice(-MOST_LAYERS);
  const before = shot.moves.map((m) => moveById.get(m.id)?.lens).find(Boolean);
  // Lens settings that came with the previous move leave with it; settings the person chose stay.
  const lens = { ...shot.lens };
  if (mode === 'replace' && before) for (const k of ['aperture', 'mm', 'shutter'] as const) if (before[k] !== undefined && lens[k] === before[k]) lens[k] = LENS[k];
  Object.assign(lens, move.lens);
  return { ...shot, moves, lens, ...(mode === 'replace' ? { speed: move.speed, duration: shot.moves.length === 1 && moveById.get(shot.moves[0].id)?.duration === shot.duration ? move.duration : shot.duration } : null) };
}

export const toggleLayer = (list: Layer[], id: string, mode: 'replace' | 'add'): Layer[] => {
  const has = list.some((l) => l.id === id);
  if (mode === 'replace') return has && list.length === 1 ? [] : [{ id, amount: 1 }];
  return has ? list.filter((l) => l.id !== id) : [...list, { id, amount: 1 }].slice(-MOST_LAYERS);
};

export function addShots(shots: Shot[], at?: number) {
  if (!shots.length) return;
  edit((f) => { const i = at ?? f.shots.length; return { ...f, shots: [...f.shots.slice(0, i), ...shots, ...f.shots.slice(i)] }; });
  select(shots[0].id);
}
export function removeShot(id: string) {
  const { film, shotId } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id);
  if (i < 0) return;
  edit((f) => { const { [id]: _, ...joins } = f.joins; return { ...f, shots: f.shots.filter((s) => s.id !== id), joins }; });
  if (shotId === id) { const left = useFilm.getState().film.shots; select(left[Math.min(i, left.length - 1)]?.id ?? null); }
}
export function duplicateShot(id: string) {
  const { film } = useFilm.getState(), i = film.shots.findIndex((s) => s.id === id);
  if (i >= 0) addShots([{ ...structuredClone(film.shots[i]), id: newId() }], i + 1);
}
export function moveShot(id: string, to: number) {
  edit((f) => { const from = f.shots.findIndex((s) => s.id === id); if (from < 0 || from === to) return f; const shots = f.shots.slice(), [s] = shots.splice(from, 1); shots.splice(to, 0, s); return { ...f, shots }; });
}
export const setJoin = (id: string, join: Join, tag = '') => edit((f) => ({ ...f, joins: { ...f.joins, [id]: join } }), tag);

export const lay = () => layout(useFilm.getState().film);

/** Reads a stored or shared film defensively: unknown moves and effects are dropped instead of breaking the page. */
export function readFilm(raw: unknown): Film | null {
  const f = raw as Partial<Film> | null;
  if (!f || typeof f !== 'object' || !Array.isArray(f.shots)) return null;
  const base = newFilm(), num = (v: unknown, d: number, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  const read = (s: Shot): Shot => {
    const d = blankShot(s.source);
    return {
      ...d, ...s, id: typeof s.id === 'string' ? s.id : d.id, duration: num(s.duration, 4, 0.3, 60), relief: num(s.relief, 1, 0, 2),
      focus: { x: num(s.focus?.x, 0.5, 0, 1), y: num(s.focus?.y, 0.5, 0, 1) }, lens: { ...d.lens, ...s.lens }, adjust: { ...d.adjust, ...s.adjust }, look: { ...d.look, ...s.look }, sound: { ...d.sound, ...s.sound },
      line: typeof s.line === 'string' ? s.line.slice(0, 600) : undefined, pause: num(s.pause, 0, 0, 60) || undefined, brief: s.brief && typeof s.brief.picture === 'string' ? { picture: s.brief.picture, search: String(s.brief.search ?? ''), ...(typeof s.brief.action === 'string' && s.brief.action ? { action: s.brief.action.slice(0, 2000) } : null), ...(typeof s.brief.still === 'string' && /^(asset|sample):/.test(s.brief.still) ? { still: s.brief.still } : null) } : undefined, standIn: s.standIn === true || undefined,
      moves: (s.moves ?? []).filter((m) => moveById.get(m.id)?.pose), effects: (s.effects ?? []).filter((e) => effectById.has(e.id)), titles: Array.isArray(s.titles) ? s.titles : [],
    };
  }, shots = f.shots.filter((s): s is Shot => !!s && typeof s.source === 'string').map(read);
  return { ...base, ...f, id: typeof f.id === 'string' ? f.id : base.id, name: typeof f.name === 'string' ? f.name : base.name, shots, openings: tidyOpenings(f.openings, shots, read), cover: f.cover && typeof f.cover.shot === 'string' && typeof f.cover.title?.text === 'string' ? { shot: f.cover.shot, t: num(f.cover.t, 0.4, 0, 1), title: { ...cardTitle(''), ...f.cover.title }, last: f.cover.last === true || undefined } : undefined, joins: f.joins ?? {}, music: f.music ?? null, narration: f.narration && typeof f.narration.voice === 'string' ? { voice: f.narration.voice, speed: num(f.narration.speed, 1, 0.6, 1.6), volume: num(f.narration.volume, 1, 0, 1.5) } : undefined, captions: f.captions && captionStyle.has(f.captions.style) ? { ...CAPTIONS, ...f.captions, y: num(f.captions.y, 0.66, 0, 1), size: num(f.captions.size, 1, 0.4, 2) } : undefined, fps: f.fps === 30 || f.fps === 60 ? f.fps : 24, edit: f.edit ? { punch: num(f.edit.punch, 0, 0, 1), hits: num(f.edit.hits, 0, 0, 1) } : undefined, overlay: f.overlay ? { handle: typeof f.overlay.handle === 'string' ? f.overlay.handle.slice(0, 40) : '', bar: !!f.overlay.bar } : undefined, split: readSplit(f.split) };
}
