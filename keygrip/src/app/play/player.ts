import { create } from 'zustand';
import { layout, type Placed } from '../../engine/film.ts';
import { clamp } from '../../engine/math.ts';
import type { Quality } from '../../engine/gl/renderer.ts';
import { currentShot, settleFocus, useFilm } from '../state/film.ts';
import { ensure, keepInMemory, peek, useScenes } from '../state/scenes.ts';
import { prefs } from '../state/db.ts';
import { problem, useUi, ui } from '../state/ui.ts';
import { drawFilm, filmAspect, QUALITY, shotAspect } from './frame.ts';
import { clipsSettling, liveClips, restClips } from './clips.ts';
import { joinLate, LEAD, silence, startSound, wake } from './sound.ts';
import { stepTiles } from './tiles.ts';
import { startVoice, stateOf, useVoice } from './voice.ts';

/** Play state the interface reacts to. Time changes every frame, so it is delivered by `onTime` instead. */
export const usePlayer = create<{ playing: boolean; waiting: boolean; /** The first frame has been shown. */ shown: boolean; scrubbing: boolean; /** The film that starts by itself once all of its lines are spoken. */ cued: string | null }>(() => ({ playing: false, waiting: false, shown: false, scrubbing: false, cued: null }));

const LITE: Quality = { grid: 224, msaa: 0, taps: 14, moments: 1, bloom: true, density: 0.6 };
let time = 0, dirty = true, refined = false, changedAt = 0, last = 0, busy = false;
let stage: { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } | null = null, box = { w: 0, h: 0 };
/** Share of full resolution the live picture is drawn at; finds the level this GPU can hold. */
let scale = 1, pace = 16, steady = 0;
const listeners = new Set<(t: number) => void>();
const clips = liveClips(() => usePlayer.getState().playing);

export const now = () => time;
export const onTime = (f: (t: number) => void) => { listeners.add(f); f(time); return () => { listeners.delete(f); }; };
export const redraw = () => { dirty = true; refined = false; changedAt = performance.now(); };

const range = (): { from: number; to: number; only?: Placed } => {
  const { film } = useFilm.getState(), l = layout(film), shot = currentShot(useFilm.getState());
  const p = useUi.getState().loop === 'shot' && !useUi.getState().join && film.shots.length > 1 ? l.placed.find((x) => x.shot.id === shot?.id) : undefined;
  if (p) return { from: p.start, to: p.end, only: p };
  const j = useUi.getState().join, before = j ? l.placed.find((x) => x.shot.id === j) : undefined;
  // While a transition is being chosen, only the moment around it repeats.
  if (before) return { from: Math.max(0, before.end - before.overlap - 1.1), to: Math.min(l.total, before.end + 1.1) };
  return { from: 0, to: l.total };
};
/** What the stage shows: one shot on its own, or the film with its transitions. */
export const playRange = range;

export function seek(t: number) {
  const { total } = layout(useFilm.getState().film);
  time = clamp(t, 0, Math.max(0, total - 1e-4)); redraw();
  for (const f of listeners) f(time);
  if (usePlayer.getState().playing) resound();
}
/** Moves the playhead and selects the shot under it, for clicks on the timeline. */
export function seekFilm(t: number) {
  const { placed } = layout(useFilm.getState().film), hit = [...placed].reverse().find((p) => t >= p.start);
  if (hit && useFilm.getState().shotId !== hit.shot.id) useFilm.setState({ shotId: hit.shot.id });
  seek(t);
}
export function play() {
  const { from, to } = range();
  if (time < from || time >= to - 0.02) seek(from);
  usePlayer.setState({ playing: true, cued: null }); last = performance.now(); resound();
}
export function pause() { if (!usePlayer.getState().playing) return; usePlayer.setState({ playing: false }); silence(); restClips(); redraw(); }
export const toggle = () => (usePlayer.getState().playing ? pause() : play());
/** Starts the film from the top as soon as every line has its voice. Pressing play sooner works too. */
export function playWhenSpoken() { pause(); seek(0); usePlayer.setState({ cued: useFilm.getState().film.id }); cue(); }
function cue() {
  const { cued } = usePlayer.getState(), { film } = useFilm.getState(); if (!cued) return;
  if (cued !== film.id || useUi.getState().view !== 'studio') { usePlayer.setState({ cued: null }); return; }
  if (film.shots.every((s) => !['waiting', 'working'].includes(stateOf(film, s)))) { seek(0); play(); }
}
export function step(frames: number) { pause(); seek(time + frames / useFilm.getState().film.fps); }

let soundTimer = 0, hold = 0;
function resound(after = 0) {
  clearTimeout(soundTimer); silence();
  if (!useUi.getState().sound) return;
  hold = LEAD;
  soundTimer = window.setTimeout(() => { if (usePlayer.getState().playing) void startSound(useFilm.getState().film, time, range().only); }, after);
}
export async function setSound(on: boolean, start = true) {
  prefs.set('sound', on); ui({ sound: on });
  if (on) { await wake(); if (usePlayer.getState().playing) resound(); else if (start) play(); } else silence();
}
/** The export needs the whole GPU. */
export function suspend(on: boolean) { busy = on; if (on) pause(); else redraw(); }

/* ---- Drawing ---- */

export function attach(canvas: HTMLCanvasElement) {
  stage = { canvas, g: canvas.getContext('2d', { alpha: false })! }; redraw();
  return () => { stage = null; };
}
export function resize(w: number, h: number) { box = { w, h }; redraw(); }

function draw(at: number, sharp: boolean): boolean {
  if (!stage || !box.w || !box.h) return true;
  const { film } = useFilm.getState(), { only } = range(), dpr = Math.min(window.devicePixelRatio || 1, 2), playing = usePlayer.getState().playing;
  const full = Math.min(1, 1920 / (Math.max(box.w, box.h) * dpr)) * dpr, k = playing ? full * scale : full;
  const w = Math.max(2, Math.round(box.w * k)), h = Math.max(2, Math.round(box.h * k));
  const cw = Math.round(box.w * full), ch = Math.round(box.h * full), slow = scale < 0.55;
  if (stage.canvas.width !== cw || stage.canvas.height !== ch) { stage.canvas.width = cw; stage.canvas.height = ch; }
  const quality: Quality = sharp ? { ...QUALITY.live, moments: 6, taps: 40 } : slow ? LITE : QUALITY.live;
  try { return drawFilm(stage.g, { lay: layout(film), time: at, width: w, height: h, quality, frameTime: 1 / film.fps, clip: clips, only, captions: film }, cw, ch); } catch (e) { busy = true; problem(e); return false; }
}

function tick(t: number) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.5, (t - last) / 1000); last = t;
  if (busy || document.hidden) return;
  if (shotAt() !== around) load();
  const { playing, shown, waiting } = usePlayer.getState();
  let drew = false;
  if (playing) {
    const { from, to } = range(), next = time + dt;
    if (hold > 0) hold -= dt;
    else if (!waiting) {
      if (next >= to || time < from - 0.05) { time = from + (next >= to ? Math.min(dt, next - to) : 0); resound(); } else time = next;
      for (const f of listeners) f(time);
    }
    drew = true;
    const ok = draw(time, false);
    if (ok === waiting) { usePlayer.setState({ waiting: !ok }); if (ok) resound(); else silence(); }
    if (ok && !shown) usePlayer.setState({ shown: true });
    adapt(dt * 1000);
  } else if (dirty || clipsSettling()) {
    const ok = draw(time, false);
    dirty = !ok; drew = true;
    if (ok && !shown) usePlayer.setState({ shown: true });
    if (ok && waiting) usePlayer.setState({ waiting: false });
  } else if (!refined && t - changedAt > 220 && scale > 0.8) { refined = true; draw(time, true); drew = true; }
  stepTiles(t, dt * 1000, drew && playing);
}

function adapt(ms: number) {
  if (ms > 400) return;
  pace += (ms - pace) * 0.12;
  steady = pace < 19 ? steady + 1 : 0;
  if (pace > 25) { scale = Math.max(0.35, scale * clamp(Math.sqrt(18 / pace), 0.6, 0.94)); pace = 18; } else if (steady > 150 && scale < 1) { scale = Math.min(1, scale * 1.12); steady = 0; }
}

/* ---- Pictures in time for the playhead ---- */

/** An open picture takes about 30 MB, so a long film keeps only the ones around the playhead. Phones get a smaller window. */
const WINDOW = matchMedia('(pointer: coarse)').matches ? 6 : 14;
let around = -1, opening = 0;
const shotAt = () => { const { placed } = layout(useFilm.getState().film), i = placed.findIndex((p) => time < p.end); return i < 0 ? placed.length - 1 : i; };
/** What is on screen first, then what comes next, and around to the beginning again. */
function nearby(): string[] {
  const { shots } = useFilm.getState().film, i = Math.max(0, shotAt());
  return [...new Set([...shots.slice(i), ...shots.slice(0, i)].filter((s) => !s.clip).map((s) => s.source))].slice(0, WINDOW);
}
function load() {
  around = shotAt();
  for (const source of nearby()) { if (opening >= 2) return; if (useScenes.getState().scenes[source]) continue; opening++; void ensure(source).catch(() => {}).finally(() => { opening--; load(); }); }
}

/* ---- Keeping up with edits ---- */

export function startPlayer() {
  keepInMemory(() => new Set(nearby()));
  const aim = () => settleFocus(peek, shotAspect);
  useFilm.subscribe((s, old) => {
    if (s.film !== old.film) {
      aim();
      load(); redraw();
      const { total } = layout(s.film);
      if (time > total) { time = Math.max(0, total - 0.01); for (const f of listeners) f(time); }
      if (usePlayer.getState().playing) resound(260);
    }
    if (s.shotId !== old.shotId && s.shotId) {
      const { from, to } = range(), p = layout(s.film).placed.find((x) => x.shot.id === s.shotId);
      if (p && (time < p.start || time >= p.end || time < from || time > to)) seek(p.start);
      redraw();
    }
  });
  useUi.subscribe((s, old) => {
    if (s.loop !== old.loop || s.join !== old.join) { const { from, to } = range(); if (s.join && s.join !== old.join) { seek(from); if (!usePlayer.getState().playing) play(); } else if (time < from || time >= to) seek(from); else { redraw(); if (usePlayer.getState().playing) resound(); } }
    if (s.view !== old.view && s.view !== 'studio') pause();
  });
  useScenes.subscribe(() => { aim(); redraw(); joinLate(); });
  startVoice();
  // A line that has just been spoken joins in while the film plays.
  useVoice.subscribe((s, old) => { if (s.takes !== old.takes) { redraw(); cue(); if (usePlayer.getState().playing) resound(200); } });
  document.addEventListener('visibilitychange', () => { last = performance.now(); if (document.hidden) { silence(); restClips(); } else if (usePlayer.getState().playing) resound(); });
  // With sound left on from last time, the first click or key anywhere unlocks it.
  const unlock = () => { if (useUi.getState().sound) void wake().then(() => { if (usePlayer.getState().playing) resound(); }); };
  addEventListener('pointerdown', unlock, { once: true }); addEventListener('keydown', unlock, { once: true });
  load(); requestAnimationFrame(tick);
}
export const aspect = () => filmAspect(useFilm.getState().film);
