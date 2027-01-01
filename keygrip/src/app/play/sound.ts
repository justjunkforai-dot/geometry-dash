import { renderSound, scheduleShot, type Music as Bed } from '../../engine/sound/index.ts';
import type { MotionTrack, SoundSpec } from '../../engine/sound/types.ts';
import { layout, type Placed } from '../../engine/film.ts';
import type { Film, Shot } from '../../engine/types.ts';
import { ensure, peek } from '../state/scenes.ts';
import { db } from '../state/db.ts';
import { problem } from '../state/ui.ts';
import { clipSound, keepsItsSound } from './clips.ts';
import { filmAspect, rigFor, trackFor } from './frame.ts';

const DUCK = 0.55, FADE = 1.2;
/** Building the sound of a shot takes a moment; starting a little later keeps its first hit intact, and the picture waits as long. */
export const LEAD = 0.12;
let ctx: AudioContext | null = null, out: GainNode | null = null;

/** Must be called from a click: browsers only let a page make sound after one. */
export async function wake(): Promise<AudioContext> {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  if (!out) { out = ctx.createGain(); out.connect(ctx.destination); }
  if (ctx.state !== 'running') await ctx.resume();
  return ctx;
}

const still = (duration: number): MotionTrack => { const n = Math.max(2, Math.ceil(duration * 60)); return { duration, speed: new Float32Array(n), pan: new Float32Array(n), shake: new Float32Array(n) }; };
function spec(shot: Shot, shape: number): SoundSpec | null {
  if (!shot.sound.on || shot.sound.volume <= 0) return null;
  const scene = shot.clip ? null : peek(shot.source);
  if (!shot.clip && !scene) return null;
  return { motion: scene ? trackFor(rigFor(scene, shot, shape), shot) : still(shot.duration), effects: shot.clip ? [] : shot.effects, volume: shot.sound.volume, seed: shot.seed, tail: 0.6 };
}

/* ---- Music ---- */

const beds = new Map<string, Promise<AudioBuffer>>();
/** The built-in scores are composed for the length of the film; files are decoded once. */
export function musicBuffer(file: string, seconds: number): Promise<AudioBuffer> {
  const made = file.startsWith('score:'), length = Math.max(4, Math.round(seconds * 100) / 100), key = made ? `${file}@${length}` : file;
  let b = beds.get(key);
  if (!b) {
    b = (async () => {
      if (made) { const { renderScore } = await import('../../engine/sound/score.ts'); return renderScore(file.slice(6), length, 1); }
      const blob = await db.get<Blob>('files', file.slice(5));
      if (!blob) throw new Error('The music file is no longer stored in this browser. Add it again.');
      return new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    })();
    beds.set(key, b);
    b.catch(() => beds.delete(key));
    if (beds.size > 6) beds.delete(beds.keys().next().value!);
  }
  return b;
}

/** A built-in score ends by itself; cut music needs a fade. */
const fadeOf = (m: NonNullable<Film['music']>) => (m.file.startsWith('score:') && !m.offset ? 0.04 : FADE);

/* ---- Playback ---- */

let playing: { stop(): void }[] = [], take = 0;
export function silence() { take++; for (const p of playing) p.stop(); playing = []; }

/** Starts everything that is audible from `time` on. Safe to call again at any moment. */
export async function startSound(film: Film, time: number, only?: Placed) {
  silence();
  if (!ctx || !out || ctx.state !== 'running') return;
  const mine = take, c = ctx, began = c.currentTime, { placed, total } = layout(film), shape = filmAspect(film);
  const items = only ? [only] : placed;
  for (const p of items) {
    if (p.end <= time) continue;
    const s = spec(p.shot, shape), wait = Math.max(0, p.start - time), skip = Math.max(0, time - p.start);
    if (s) playing.push(scheduleShot(c, out, s, began + LEAD + wait, skip));
    if (keepsItsSound(p.shot)) void clipSound(p.shot.source).then((b) => { if (b && mine === take) playing.push(playBuffer(c, b, began + LEAD + wait, p.shot.clip!.start + skip, p.end - Math.max(time, p.start), p.shot.sound.volume)); });
  }
  if (film.music && film.music.volume > 0) {
    const m = film.music;
    try {
      const b = await musicBuffer(m.file, total);
      if (mine !== take) return;
      const from = Math.max(began + LEAD, c.currentTime + 0.01), at = time + from - began - LEAD;
      playing.push(playBuffer(c, b, from, m.offset + at, total - at, m.volume * 0.8, fadeOf(m)));
    } catch (e) { problem(e); }
  }
}
function playBuffer(c: AudioContext, buffer: AudioBuffer, when: number, offset: number, length: number, volume: number, fade = 0.04) {
  const src = c.createBufferSource(), g = c.createGain(), from = Math.max(when, c.currentTime), skip = from - when;
  src.buffer = buffer; src.connect(g).connect(out!);
  g.gain.setValueAtTime(0, from); g.gain.linearRampToValueAtTime(volume, from + 0.03);
  const end = when + length;
  if (end - fade > from + 0.04) { g.gain.setValueAtTime(volume, end - fade); g.gain.linearRampToValueAtTime(0, end); }
  if (length > skip && offset + skip < buffer.duration) src.start(from, offset + skip, length - skip);
  return { stop() { const now = c.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.012); try { src.stop(now + 0.08); } catch { /* never started */ } } };
}

/* ---- Export ---- */

export async function mixFilm(film: Film): Promise<AudioBuffer | null> {
  const { placed, total } = layout(film), shape = filmAspect(film), items: { spec: SoundSpec; at: number }[] = [];
  for (const p of placed) { if (!p.shot.clip) await ensure(p.shot.source); const s = spec(p.shot, shape); if (s) items.push({ spec: s, at: p.start }); }
  const bed: Bed | undefined = film.music && film.music.volume > 0 ? { buffer: await musicBuffer(film.music.file, total), volume: film.music.volume * 0.8, offset: film.music.offset, fadeOut: fadeOf(film.music), duck: DUCK } : undefined;
  const clips = placed.filter((p) => keepsItsSound(p.shot));
  if (!items.length && !bed && !clips.length) return null;
  const mix = await renderSound(items, total, bed);
  if (!clips.length) return mix;
  const desk = new OfflineAudioContext(2, mix.length, mix.sampleRate), base = desk.createBufferSource();
  base.buffer = mix; base.connect(desk.destination); base.start(0);
  for (const p of clips) {
    const b = await clipSound(p.shot.source);
    if (!b) continue;
    const src = desk.createBufferSource(), g = desk.createGain();
    src.buffer = b; g.gain.value = p.shot.sound.volume; src.connect(g).connect(desk.destination);
    src.start(p.start, p.shot.clip!.start, p.shot.duration);
  }
  return desk.startRendering();
}
