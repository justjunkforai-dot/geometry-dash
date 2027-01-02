import { create } from 'zustand';
import { polish } from '../../engine/sound/index.ts';
import { estimate, plainLine, settleLengths, type Timing } from '../../engine/narration.ts';
import type { Film, Narration, Shot, SpokenWord } from '../../engine/types.ts';
import { voiceById, VOICES } from '../../engine/voice/voices.ts';
import { spokenBefore } from '../examples.ts';
import { db } from '../state/db.ts';
import { useFilm } from '../state/film.ts';
import { api, assetOf } from '../state/library.ts';

/** Spoken lines. Each is made once, kept in the browser, and found again by its words, voice and speed. */
export interface Take extends Timing { buffer: AudioBuffer }
type State = Take | 'working' | 'failed';
export const useVoice = create<{ takes: Record<string, State>; /** Share of the voice model that has arrived, or null once it is here. */ download: number | null; error: string | null }>(() => ({ takes: {}, download: null, error: null }));

export const NARRATION: Narration = { voice: `local:${VOICES[0].id}`, speed: 1, volume: 1 };
export const SILENT = 'none';
export const voiceOf = (f: Film): Narration => f.narration ?? NARRATION;
const keyOf = (n: Narration, text: string) => `${n.voice}|${n.speed.toFixed(2)}|${text}`;
export const isOwn = (n: Narration) => n.voice.startsWith('own:');
/** A line the person has not read yet. That is nothing to worry about, so it is not reported as a problem. */
class Unread extends Error { constructor(text: string) { super(`"${text.length > 60 ? `${text.slice(0, 58)}…` : text}" is not in your recording yet. Record it, or choose another voice.`); } }
const isTake = (s: State | undefined): s is Take => typeof s === 'object';

const guesses = new Map<string, Timing>();
function guessed(text: string, speed: number): Timing {
  const key = `${speed}|${text}`; let g = guesses.get(key);
  if (!g) { g = estimate(text, speed); guesses.set(key, g); if (guesses.size > 600) guesses.delete(guesses.keys().next().value!); }
  return g;
}
export function takeOf(film: Film, shot: Shot): Take | null {
  const text = plainLine(shot.line ?? ''), t = text ? useVoice.getState().takes[keyOf(voiceOf(film), text)] : undefined;
  return isTake(t) ? t : null;
}
export function stateOf(film: Film, shot: Shot, takes = useVoice.getState().takes): 'none' | 'ready' | 'working' | 'failed' | 'waiting' {
  const text = plainLine(shot.line ?? ''), n = voiceOf(film); if (!text) return 'none'; if (n.voice === SILENT) return 'ready';
  const t = takes[keyOf(n, text)]; return isTake(t) ? 'ready' : t ?? 'waiting';
}
/** The real timing once a line has been spoken; a close guess until then. */
export const timingFor = (film: Film) => (shot: Shot): Timing | null => { const text = plainLine(shot.line ?? ''); return text ? takeOf(film, shot) ?? guessed(text, voiceOf(film).speed) : null; };

const room = (s: Shot) => { const a = assetOf(s.source); return a?.duration ? a.duration : Infinity; };
export const settled = (film: Film) => settleLengths(film, timingFor(film), room);

/* ---- Making takes ---- */

export type Kept = { pcm: Int16Array<ArrayBuffer>; rate: number; words: SpokenWord[] };
const digest = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
async function make(n: Narration, text: string): Promise<Take> {
  const id = crypto.subtle ? `voice:${await digest(keyOf(n, text))}` : '', [where, name] = n.voice.split(':');
  let kept = id ? await db.get<Kept>('files', id).catch(() => undefined) : undefined;
  if (!kept && where === 'local') { const ready = await spokenBefore(n.voice, n.speed, text); if (ready) kept = ready; }
  if (!kept && where === 'own') throw new Unread(text);
  if (!kept) {
    if (where === 'local') {
      const { speak } = await import('../../engine/voice/client.ts');
      kept = await speak(text, voiceById.has(name) ? name : VOICES[0].id, n.speed, (v) => useVoice.setState({ download: v < 1 ? v : null }));
      useVoice.setState({ download: null });
    } else {
      const { audio, words } = await api<{ audio: string; words: SpokenWord[] }>('api/speech', { json: { voice: name, text, speed: n.speed } });
      const b = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)).buffer), d = b.getChannelData(0), pcm = new Int16Array(d.length);
      for (let i = 0; i < d.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, d[i])) * 32767);
      kept = { pcm, rate: b.sampleRate, words };
    }
    if (id) void db.put('files', id, kept).catch(() => {});
  }
  return finished(kept);
}
async function finished(kept: Kept): Promise<Take> {
  const mono = new Float32Array(kept.pcm.length); for (let i = 0; i < mono.length; i++) mono[i] = kept.pcm[i] / 32768;
  const buffer = await polish(mono, kept.rate), last = kept.words[kept.words.length - 1];
  return { buffer, words: kept.words, duration: Math.max(last?.end ?? 0, buffer.duration - 0.05) };
}

/** Puts a line somebody read themselves where a spoken one would be. */
export async function keepTake(n: Narration, text: string, kept: Kept) {
  const key = keyOf(n, text), t = await finished(kept); if (crypto.subtle) await db.put('files', `voice:${await digest(key)}`, kept);
  useVoice.setState((s) => ({ takes: trimmed({ ...s.takes, [key]: t }, key), error: null }));
}

const running = new Map<string, Promise<Take>>();
function take(n: Narration, text: string): Promise<Take> {
  const key = keyOf(n, text), had = useVoice.getState().takes[key];
  if (isTake(had)) return Promise.resolve(had);
  let p = running.get(key);
  if (!p) {
    useVoice.setState((s) => ({ takes: { ...s.takes, [key]: 'working' } }));
    p = make(n, text); running.set(key, p);
    p.then((t) => useVoice.setState((s) => ({ takes: trimmed({ ...s.takes, [key]: t }, key), error: null })), (e: unknown) => useVoice.setState((s) => ({ takes: { ...s.takes, [key]: 'failed' }, download: null, error: e instanceof Unread ? null : e instanceof Error ? e.message : 'The voice did not work.' }))).finally(() => running.delete(key));
  }
  return p;
}
/** Decoded audio is large, so only recent takes stay in memory. The rest come back from storage. */
function trimmed(takes: Record<string, State>, keep: string) {
  const ids = Object.keys(takes).filter((k) => isTake(takes[k])); if (ids.length < 160) return takes;
  const film = useFilm.getState().film, used = new Set([keep, ...film.shots.map((s) => keyOf(voiceOf(film), plainLine(s.line ?? '')))]), out = { ...takes };
  for (const k of ids.slice(0, 60)) if (!used.has(k)) delete out[k];
  return out;
}

/** Speaks every line of a film that has no take yet. Resolves with the film at its final lengths. */
export async function speakFilm(film: Film, onLine?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Film> {
  const n = voiceOf(film), lines = film.shots.map((s) => plainLine(s.line ?? '')).filter(Boolean);
  if (n.voice !== SILENT) for (const [i, text] of lines.entries()) { signal?.throwIfAborted(); onLine?.(i, lines.length); await take(n, text); }
  onLine?.(lines.length, lines.length);
  return settled(film);
}
export const sayOnce = (n: Narration, text: string) => take(n, text);

let timer = 0, busy = false;
/** Keeps the open film spoken: a moment after typing stops, whatever changed is read again. */
function catchUp(after: number) {
  clearTimeout(timer);
  timer = window.setTimeout(async () => {
    if (busy) return; busy = true;
    try {
      for (;;) {
        const { film } = useFilm.getState(), n = voiceOf(film), { takes } = useVoice.getState();
        if (n.voice === SILENT) break;
        const next = film.shots.map((s) => plainLine(s.line ?? '')).find((t) => t && takes[keyOf(n, t)] === undefined);
        if (!next) break;
        await take(n, next).catch(() => {});
        if (useVoice.getState().error) break;
      }
    } finally { busy = false; }
  }, after);
}
export function retryVoice() { useVoice.setState((s) => ({ error: null, takes: Object.fromEntries(Object.entries(s.takes).filter(([, t]) => t !== 'failed')) })); catchUp(0); }

/** Lengths follow the voice. Like finding the subject of a photo, this is not an edit and leaves the undo history alone. */
function follow() {
  const { film } = useFilm.getState(), next = settled(film);
  if (next !== film) useFilm.setState({ film: next });
}
export function startVoice() {
  const has = (f: Film) => f.shots.some((s) => s.line);
  useFilm.subscribe((s, old) => { if (s.film === old.film) return; if (has(s.film)) { follow(); const same = s.film.narration === old.film.narration && s.film.id === old.film.id; catchUp(same ? 900 : 150); } });
  useVoice.subscribe((s, old) => { if (s.takes !== old.takes) follow(); });
  if (has(useFilm.getState().film)) { follow(); catchUp(300); }
}
