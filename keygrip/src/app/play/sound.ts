import { automate, CEILING, duckPoints, limit, master, renderSound, scheduleShot, UNDER_VOICE, type Music as Bed, type Span } from '../../engine/sound/index.ts';
import type { MotionTrack, SoundSpec } from '../../engine/sound/types.ts';
import { layout, type Placed } from '../../engine/film.ts';
import { cues } from '../../engine/narration.ts';
import type { Film, Shot } from '../../engine/types.ts';
import { ensure, peek } from '../state/scenes.ts';
import { db } from '../state/db.ts';
import { problem } from '../state/ui.ts';
import { clipSound, keepsItsSound } from './clips.ts';
import { rigFor, shotAspect, trackFor } from './frame.ts';
import { hitsBuffer } from './hits.ts';
import { takeOf, timingFor, voiceOf, type Take } from './voice.ts';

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

/* ---- Voice ---- */

interface Spoken { take: Take; at: number; placed: Placed }
/** The lines that have been spoken, where they start, and the stretches the rest has to make room for. */
function lines(film: Film): { spoken: Spoken[]; spans: Span[] } {
  const spoken: Spoken[] = [];
  if (voiceOf(film).volume > 0) for (const c of cues(film, timingFor(film))) { const take = takeOf(film, c.placed.shot); if (take) spoken.push({ take, at: c.at, placed: c.placed }); }
  return { spoken, spans: spoken.map(({ take, at }) => [at + (take.words[0]?.at ?? 0), at + take.duration]) };
}

/* ---- Playback ---- */

let playing: { stop(): void }[] = [], take = 0, late: { source: string; join(): void }[] = [];
export function silence() { take++; late = []; for (const p of playing) p.stop(); playing = []; }

/** Camera and weather sounds depend on the picture. Those of a picture that has just been opened join in here. */
export function joinLate() { if (!late.length) return; const ready = late.filter((l) => peek(l.source)); if (ready.length) { late = late.filter((l) => !ready.includes(l)); for (const l of ready) l.join(); } }
/** Starts everything that is audible from `time` on. Safe to call again at any moment. */
export async function startSound(film: Film, time: number, only?: Placed) {
  silence();
  if (!ctx || !out || ctx.state !== 'running') return;
  const mine = take, c = ctx, began = c.currentTime, { placed, total } = layout(film), shape = shotAspect(film);
  const items = only ? [only] : placed, { spoken, spans } = lines(film), says = only ? spoken.filter((x) => x.placed.shot.id === only.shot.id) : spoken, heard = only ? says.map((x): Span => [x.at, x.at + x.take.duration]) : spans;
  // Everything but the voice runs through a gain that steps back while someone speaks.
  const aside = (low: number) => { const g = c.createGain(); g.connect(out!); automate(g.gain, duckPoints(heard, low), time, began + LEAD); return g; };
  const fx = aside(UNDER_VOICE.effects);
  for (const { take, at } of says) if (at + take.duration > time) playing.push(playBuffer(c, take.buffer, began + LEAD + Math.max(0, at - time), Math.max(0, time - at), take.buffer.duration - Math.max(0, time - at), voiceOf(film).volume, 0.02, out, 0.004));
  for (const p of items) {
    if (p.end <= time) continue;
    const s = spec(p.shot, shape), wait = Math.max(0, p.start - time), skip = Math.max(0, time - p.start);
    if (s) playing.push(scheduleShot(c, fx, s, began + LEAD + wait, skip));
    else if (!p.shot.clip && p.shot.sound.on && !peek(p.shot.source)) late.push({ source: p.shot.source, join() { const now = time + c.currentTime + 0.03 - began - LEAD, x = spec(p.shot, shape); if (x && mine === take && now < p.end) playing.push(scheduleShot(c, fx, x, began + LEAD + Math.max(now, p.start) - time, Math.max(0, now - p.start))); } });
    if (keepsItsSound(p.shot)) void clipSound(p.shot.source).then((b) => { if (b && mine === take) playing.push(playBuffer(c, b, began + LEAD + wait, p.shot.clip!.start + skip, p.end - Math.max(time, p.start), p.shot.sound.volume, 0.04, fx)); });
  }
  const hits = hitsBuffer(film, layout(film)), until = only ? only.end : total;
  if (hits && until > time) playing.push(playBuffer(c, hits, began + LEAD, time, until - time, film.edit!.hits, 0.05, aside(0.85), 0.002));
  if (film.music && film.music.volume > 0) {
    const m = film.music;
    try {
      const b = await musicBuffer(m.file, total);
      if (mine !== take) return;
      const from = Math.max(began + LEAD, c.currentTime + 0.01), at = time + from - began - LEAD;
      playing.push(playBuffer(c, b, from, m.offset + at, total - at, m.volume * 0.8, fadeOf(m), aside(UNDER_VOICE.music)));
    } catch (e) { problem(e); }
  }
}
function playBuffer(c: AudioContext, buffer: AudioBuffer, when: number, offset: number, length: number, volume: number, fade = 0.04, to: AudioNode = out!, rise = 0.03) {
  const src = c.createBufferSource(), g = c.createGain(), from = Math.max(when, c.currentTime), skip = from - when;
  src.buffer = buffer; src.connect(g).connect(to);
  g.gain.setValueAtTime(0, from); g.gain.linearRampToValueAtTime(volume, from + rise);
  const end = when + length;
  if (end - fade > from + 0.04) { g.gain.setValueAtTime(volume, end - fade); g.gain.linearRampToValueAtTime(0, end); }
  if (length > skip && offset + skip < buffer.duration) src.start(from, offset + skip, length - skip);
  return { stop() { const now = c.currentTime; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.012); try { src.stop(now + 0.08); } catch { /* never started */ } } };
}

/* ---- Export ---- */

export async function mixFilm(film: Film): Promise<AudioBuffer | null> {
  const { placed, total } = layout(film), first = film.shots[0]; if (film.shape === 'source' && first && !first.clip) await ensure(first.source);
  const shape = shotAspect(film), items: { spec: SoundSpec; at: number }[] = [];
  for (const p of placed) { if (!p.shot.clip) await ensure(p.shot.source); const s = spec(p.shot, shape); if (s) items.push({ spec: s, at: p.start }); }
  const bed: Bed | undefined = film.music && film.music.volume > 0 ? { buffer: await musicBuffer(film.music.file, total), volume: film.music.volume * 0.8, offset: film.music.offset, fadeOut: fadeOf(film.music), duck: DUCK } : undefined;
  const clips = placed.filter((p) => keepsItsSound(p.shot)), { spoken, spans } = lines(film);
  const hits = hitsBuffer(film, layout(film));
  if (!items.length && !bed && !clips.length && !spoken.length && !hits) return null;
  // Without a voice, music steps back under loud effects. With one, everything steps back under the words.
  const mix = await renderSound(items, total, spoken.length ? undefined : bed);
  if (!clips.length && !spoken.length && !hits) return mix;
  const desk = new OfflineAudioContext(2, mix.length, mix.sampleRate);
  const lane = (low: number) => { const g = desk.createGain(); g.connect(desk.destination); if (spans.length) automate(g.gain, duckPoints(spans, low), 0, 0); return g; };
  const put = (buffer: AudioBuffer, at: number, offset: number, length: number, volume: number, to: AudioNode, fade = 0) => {
    const src = desk.createBufferSource(), g = desk.createGain(); src.buffer = buffer; g.gain.value = volume; src.connect(g).connect(to);
    if (fade) { g.gain.setValueAtTime(volume, Math.max(0, at + length - fade)); g.gain.linearRampToValueAtTime(0, at + length); }
    src.start(at, offset, length);
  };
  const fx = lane(UNDER_VOICE.effects);
  put(mix, 0, 0, total, 1, fx);
  for (const p of clips) { const b = await clipSound(p.shot.source); if (b) put(b, p.start, p.shot.clip!.start, p.shot.duration, p.shot.sound.volume, fx); }
  if (spoken.length && bed) put(bed.buffer, 0, bed.offset, total, bed.volume, lane(UNDER_VOICE.music), bed.fadeOut);
  if (hits) put(hits, 0, 0, Math.min(total, hits.duration), film.edit!.hits, lane(0.85));
  for (const { take, at } of spoken) put(take.buffer, at, 0, take.buffer.duration, voiceOf(film).volume, desk.destination);
  const done = await desk.startRendering(), channels = [done.getChannelData(0), done.getChannelData(1)], hold = () => limit(channels, done.sampleRate, CEILING);
  if (spoken.length) master(channels, done.sampleRate, hold); else hold();
  return done;
}
