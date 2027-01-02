import { plainLine } from '../../engine/narration.ts';
import { hushed } from '../../engine/sound/voice.ts';
import type { AlignReply, AlignRequest } from '../../engine/voice/align-worker.ts';
import { doubtful, type Found, type Reference } from '../../engine/voice/align.ts';
import { db } from '../state/db.ts';
import { useFilm } from '../state/film.ts';
import { setNarration } from '../state/script.ts';
import { isOwn, keepTake, NARRATION, sayOnce, voiceOf } from './voice.ts';

/** Somebody's own reading of the script. The app finds the lines and words in it, so that captions and cuts land as they do with the built-in voices. */
const RATE = 24000;
type Whole = { pcm: Int16Array<ArrayBuffer>; rate: number };
export type Progress = { at: 'learning'; done: number; total: number } | { at: 'finding' };

async function sounds(file: Blob): Promise<Float32Array<ArrayBuffer>> {
  let b: AudioBuffer; try { b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('This file has no sound that can be read. MP3, M4A, WAV and most videos work.'); }
  if (b.duration < 0.4) throw new Error('This recording is empty.'); if (b.duration > 900) throw new Error('This recording is longer than 15 minutes. Split it, and use one part for each film.');
  const out = new Float32Array(b.length); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / b.numberOfChannels; }
  let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v)); if (peak < 0.003) throw new Error('Nothing can be heard in this recording. Check which microphone is in use.');
  return out;
}
const small = (f: Float32Array) => Int16Array.from(f, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)), large = (i: Int16Array) => Float32Array.from(i, (v) => v / 32768);

function match(voice: Float32Array<ArrayBuffer>, lines: Reference[], signal?: AbortSignal): Promise<Found[]> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('../../engine/voice/align-worker.ts', import.meta.url), { type: 'module', name: 'align' }), quit = () => { w.terminate(); no(new DOMException('Stopped', 'AbortError')); }, done = (f: () => void) => { signal?.removeEventListener('abort', quit); w.terminate(); f(); };
    signal?.addEventListener('abort', quit);
    w.onmessage = (e: MessageEvent<AlignReply>) => { const r = e.data; done(() => ('found' in r ? ok(r.found) : no(new Error(r.error)))); };
    w.onerror = () => done(() => no(new Error('The recording could not be matched to the script.')));
    w.postMessage({ voice: { pcm: voice, rate: RATE }, lines } satisfies AlignRequest);
  });
}

export interface Matched { total: number; /** Lines worth listening to, because they may have been skipped or said differently. */ unsure: string[] }
/** Lays a recording over the script, or over one line of it, and makes it the voice of the film. */
export async function readIn(file: Blob | null, only: string | null, onStep: (p: Progress) => void, signal?: AbortSignal): Promise<Matched> {
  const film = useFilm.getState().film, now = voiceOf(film), shots = only ? film.shots.filter((s) => s.id === only) : film.shots, lines = shots.map((s) => plainLine(s.line ?? '')).filter(Boolean);
  if (!lines.length) throw new Error('Write the script first. Then the app knows what to listen for.');
  const before = isOwn(now) ? await db.get<Whole>('files', now.voice).catch(() => undefined) : undefined;
  if (!file && !before) throw new Error('The recording is no longer in this browser. Add it again.');
  const voice = file ? await sounds(file) : large(before!.pcm) as Float32Array<ArrayBuffer>, like = now.voice.startsWith('local:') ? { ...now, volume: 1 } : NARRATION, known: Reference[] = [];
  // The built-in voice reads every line once. Its word times are known, and the recording is compared with it.
  for (const [i, text] of lines.entries()) { signal?.throwIfAborted(); onStep({ at: 'learning', done: i, total: lines.length }); const t = await sayOnce(like, text); known.push({ text, words: t.words, pcm: t.buffer.getChannelData(0).slice(), rate: t.buffer.sampleRate }); }
  signal?.throwIfAborted(); onStep({ at: 'finding' });
  const found = await match(voice, known, signal), unsure = doubtful(found, known), calm = hushed(voice, RATE), id = only && isOwn(now) ? now.voice : `own:${crypto.randomUUID().slice(0, 8)}`, n = { ...now, voice: id, speed: 1 };
  if (useFilm.getState().film.id !== film.id) throw new Error('Another film was opened meanwhile.');
  for (const f of found) {
    const pcm = calm.slice(Math.round(f.from * RATE), Math.round(f.to * RATE)), soft = Math.min(pcm.length >> 1, Math.round(RATE * 0.012)); for (let i = 0; i < soft; i++) { pcm[i] *= i / soft; pcm[pcm.length - 1 - i] *= i / soft; }
    await keepTake(n, f.text, { pcm: small(pcm), rate: RATE, words: f.words });
  }
  if (!only || !isOwn(now)) { if (!only) await db.put('files', id, { pcm: small(voice), rate: RATE } satisfies Whole); setNarration({ voice: id, speed: 1 }); }
  return { total: lines.length, unsure: found.filter((_, i) => unsure[i]).map((f) => f.text) };
}

/* ---- The microphone ---- */

/** Some places, such as a page shown inside another, never let the microphone through. */
export const canRecord = () => { const d = document as { featurePolicy?: { allowsFeature(n: string): boolean } }; return !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && (d.featurePolicy?.allowsFeature('microphone') ?? true); };
export interface Recording { /** 0..1 */ level(): number; stop(): Promise<Blob>; cancel(): void }
export async function record(): Promise<Recording> {
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); } catch (e) { throw new Error(e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found.' : 'The browser did not allow the microphone. Allow it next to the address, then try again.'); }
  const ctx = new AudioContext(), ear = ctx.createAnalyser(), heard = new Float32Array(1024), parts: Blob[] = [], r = new MediaRecorder(stream, { audioBitsPerSecond: 192000 }), end = () => { stream.getTracks().forEach((t) => t.stop()); void ctx.close(); };
  ear.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(ear); r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; r.start(1000);
  return {
    level: () => { ear.getFloatTimeDomainData(heard); let s = 0; for (const v of heard) s += v * v; return Math.max(0, Math.min(1, (20 * Math.log10(Math.sqrt(s / heard.length) + 1e-6) + 54) / 48)); },
    stop: () => new Promise((ok) => { r.onstop = () => { end(); ok(new Blob(parts, { type: r.mimeType })); }; r.stop(); }),
    cancel: () => { r.ondataavailable = null; if (r.state !== 'inactive') r.stop(); end(); },
  };
}
