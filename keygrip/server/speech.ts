/** ElevenLabs voices: what the account has, a taste of each, and speech with the time of every word. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { SpokenWord } from '../src/engine/types.ts';
import { tidy } from './fal/schema.ts';
import { bytesOf, fetchAllowed, plainHttps, sleep } from './net.ts';
import { Problem } from './problem.ts';

/** Eleven v4 sounds livelier but ignores the speed, and a story needs every line at the same pace. */
const MODEL = 'eleven_multilingual_v2';
const SLOWEST = 0.7, FASTEST = 1.2;
const VOICES_FRESH = 10 * 60_000;
/** The smallest plans allow this many requests at once. The rest wait here instead of failing there. */
const LANES = 2;

export const SpeechBody = z.object({
  voice: z.string().regex(/^[\w-]{1,64}$/, 'Choose a voice first.'),
  text: z.string().trim().min(1, 'There is nothing to say. Write the line first.').max(1500, 'This text is too long to speak at once. Keep it under 1500 characters.'),
  speed: z.number().min(0.25).max(4).default(1),
});

export interface Voice { id: string; name: string; hint: string; preview: string | null }
export interface Speech { audio: string; mime: string; words: SpokenWord[] }

const Listing = z.object({
  voices: z.array(z.object({
    voice_id: z.string(), name: z.string().nullish(), description: z.string().nullish(), preview_url: z.string().nullish(), labels: z.record(z.string(), z.string().nullish()).nullish(),
  })),
  has_more: z.boolean().nullish(), next_page_token: z.string().nullish(),
});
const Alignment = z.object({ characters: z.array(z.string()), character_start_times_seconds: z.array(z.number()), character_end_times_seconds: z.array(z.number()) });
const Spoken = z.object({ audio_base64: z.string().min(1), alignment: Alignment.nullish(), normalized_alignment: Alignment.nullish() });
const Failure = z.object({ detail: z.union([z.string(), z.object({ code: z.string().nullish(), status: z.string().nullish(), message: z.string().nullish() })]) });

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** The words of `text`, in order, each with its time. Letters are matched one by one, so punctuation stays with its word. */
export function wordsFrom(text: string, alignment: z.infer<typeof Alignment> | null | undefined, seconds = 0): SpokenWord[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const marks = (alignment?.characters ?? []).flatMap((characters, i) => {
    const at = alignment!.character_start_times_seconds[i], end = alignment!.character_end_times_seconds[i];
    return Number.isFinite(at) && Number.isFinite(end) ? [...characters].filter((c) => /\S/.test(c)).map((c) => ({ c, at, end })) : [];
  });
  const total = marks.reduce((last, mark) => Math.max(last, mark.end), 0) || seconds;
  const letters = words.map((word) => [...word]), count = letters.reduce((sum, word) => sum + word.length, 0);
  const exact = marks.length === count && marks.every((mark, i) => mark.c === letters.flat()[i]);
  let passed = 0, now = 0;
  return words.map((word, i) => {
    const from = passed, to = (passed += letters[i].length);
    // Without matching letters the words share the time by length. Captions drift a little, which beats paying twice.
    const at = Math.max(now, exact ? marks[from].at : (total * from) / count), end = Math.max(at, exact ? marks[to - 1].end : (total * to) / count);
    now = end;
    return { text: word, at: round(at), end: round(end) };
  });
}

const LABELS = ['descriptive', 'description', 'accent', 'age', 'gender', 'use_case', 'use case'];
function hintOf(labels: Record<string, string | null | undefined> | null | undefined, description: string | null | undefined): string {
  const parts = [...new Set(LABELS.map((name) => {
    const label = labels?.[name]?.replaceAll('_', ' ').trim().toLowerCase();
    return name === 'accent' ? label?.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()) : label;
  }).filter((part): part is string => Boolean(part)))];
  const hint = tidy(parts.length ? parts.join(', ') : description ?? '', 90);
  return hint.charAt(0).toUpperCase() + hint.slice(1);
}

/** Previews are public files. They are fetched without the key. */
function isPreview(address: string): boolean {
  const url = plainHttps(address);
  return url !== null && ((url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/eleven-public-')) || url.hostname === 'elevenlabs.io' || url.hostname.endsWith('.elevenlabs.io'));
}

const isMp3 = (bytes: Buffer) => bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);

export interface SpeechOptions { url: string; key: () => string | null; dir: string }

export function createSpeech({ url, key, dir }: SpeechOptions) {
  let known: { at: number; key: string; voices: Promise<(Voice & { file: string | null })[]> } | null = null;
  const making = new Map<string, Promise<Buffer>>();
  let free = LANES;
  const queue: (() => void)[] = [];

  const need = (): string => {
    const value = key();
    if (!value) throw new Problem(409, 'ElevenLabs voices need an API key. Add one in Settings, or use one of the built-in voices.');
    return value;
  };

  const inLane = async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--; else await new Promise<void>((go) => queue.push(go));
    try { return await work(); } finally { const next = queue.shift(); if (next) next(); else free++; }
  };

  const explain = async (response: Response): Promise<Problem> => {
    const text = String(await bytesOf(response, 1e6, '').catch(() => '')), status = response.status;
    let code = '', message = '';
    try {
      const { detail } = Failure.parse(JSON.parse(text));
      if (typeof detail === 'string') message = detail; else { code = `${detail.code ?? ''} ${detail.status ?? ''}`; message = detail.message ?? ''; }
    } catch { /* not their usual form: the status has to do */ }
    // An empty account used to be reported as a wrong key, so the code is read before the status.
    if (/quota_exceeded|insufficient_credits/.test(code)) return new Problem(402, 'Your ElevenLabs credits are used up. Add credits at elevenlabs.io, or use one of the built-in voices.');
    if (/missing_permissions/.test(code) || status === 403) return new Problem(409, 'This ElevenLabs key may not do that. At elevenlabs.io, allow it to use text to speech and to read voices.');
    if (status === 401) return new Problem(409, 'ElevenLabs did not accept the API key. Check it in Settings, or make a new one at elevenlabs.io.');
    if (status === 402) return new Problem(402, 'Your ElevenLabs plan does not include this voice for apps, or its credits are used up. Choose another voice, or change the plan at elevenlabs.io.');
    if (status === 404 || /voice_not_found/.test(code)) return new Problem(404, 'This voice is not in your ElevenLabs account any more. Choose another one.');
    if (status === 429) return new Problem(429, 'ElevenLabs is getting too many requests from this account. Wait a minute and try again.');
    console.error(`ElevenLabs answered with ${status} ${code.trim()}`.trim());
    if (status >= 500) return new Problem(503, 'ElevenLabs is busy right now. Try again in a minute.');
    return new Problem(502, `ElevenLabs could not speak this.${message ? ` It says: ${tidy(message, 200).replaceAll(key() ?? '\n', '[key]')}` : ' Change the text and try again.'}`);
  };

  /** Speaks to ElevenLabs only. Redirects are refused, because the key would travel along. */
  const call = async (route: string, init: RequestInit, timeout: number): Promise<Response> => {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url + route, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json', 'content-type': 'application/json', 'xi-api-key': need() } }).catch((error) => {
        if (error instanceof Problem) throw error;
        throw (error as Error).name === 'TimeoutError' ? new Problem(504, 'ElevenLabs took too long to answer. Try again.') : new Problem(502, 'Could not reach ElevenLabs. Check your internet connection and try again.');
      });
      if (response.ok) return response;
      if (response.status !== 429 || attempt === 2) throw await explain(response);
      await response.body?.cancel();
      await sleep(Math.min(10_000, Number(response.headers.get('retry-after')) * 1000 || 800 * 2 ** attempt));
    }
  };
  const json = async <T>(response: Response, shape: z.ZodType<T>, max: number): Promise<T> => {
    try { return shape.parse(JSON.parse(String(await bytesOf(response, max, 'ElevenLabs sent too much at once.')))); } catch (error) {
      throw error instanceof Problem ? error : new Problem(502, 'The answer from ElevenLabs could not be read. Try again.');
    }
  };

  const load = async () => {
    const voices: (Voice & { file: string | null })[] = [];
    let token: string | undefined;
    for (let page = 0; page < 5; page++) {
      const listing = await json(await call(`/v2/voices?${new URLSearchParams({ page_size: '100', include_total_count: 'false', ...(token ? { next_page_token: token } : {}) })}`, {}, 20_000), Listing, 20e6);
      for (const voice of listing.voices) {
        // Names often carry their own description: "George - Warm, Captivating Storyteller".
        const [name, ...rest] = tidy(voice.name ?? '', 120).split(' - '), file = voice.preview_url && isPreview(voice.preview_url) ? voice.preview_url : null;
        if (voices.some(({ id }) => id === voice.voice_id)) continue;
        voices.push({ id: voice.voice_id, name: name || 'Voice', hint: rest.join(' - ') || hintOf(voice.labels, voice.description), preview: file ? `/api/speech/voices/${encodeURIComponent(voice.voice_id)}/preview` : null, file });
      }
      token = listing.next_page_token ?? undefined;
      if (!listing.has_more || !token) break;
    }
    return voices;
  };

  const voices = () => {
    const value = need();
    if (known && known.key === value && Date.now() - known.at < VOICES_FRESH) return known.voices;
    const entry = { at: Date.now(), key: value, voices: load() };
    known = entry;
    entry.voices.catch(() => { if (known === entry) known = null; });
    return entry.voices;
  };

  /** Kept on disk, and made once even when asked for twice at the same moment. */
  const kept = async (name: string, make: () => Promise<Buffer>): Promise<Buffer> => {
    const file = path.join(dir, name), old = await readFile(file).catch(() => null);
    if (old) return old;
    const running = making.get(name);
    if (running) return running;
    const work = (async () => {
      const bytes = await make(), temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
      // A full disk must not cost the speech that was just paid for.
      await mkdir(dir, { recursive: true }).then(() => writeFile(temp, bytes)).then(() => rename(temp, file)).catch(() => {});
      return bytes;
    })().finally(() => making.delete(name));
    making.set(name, work);
    return work;
  };
  const hash = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

  return {
    voices: async (): Promise<{ voices: Voice[] }> => ({ voices: (await voices()).map(({ file: _, ...voice }) => voice) }),

    async preview(id: string): Promise<Buffer> {
      const voice = (await voices()).find((entry) => entry.id === id);
      if (!voice?.file) throw new Problem(404, 'There is no preview of this voice.');
      const address = voice.file;
      return kept(`${hash('preview', address)}.mp3`, async () => {
        const response = await fetchAllowed(address, isPreview, AbortSignal.timeout(20_000)).catch((error) => { throw error instanceof Problem ? error : new Problem(502, 'The preview could not be loaded. Try again.'); });
        const bytes = response.ok ? await bytesOf(response, 10e6, 'The preview is too large.') : null;
        if (!bytes || !isMp3(bytes)) throw new Problem(502, 'The preview could not be loaded. Try again.');
        return bytes;
      });
    },

    async speak({ voice, text: given, speed: wanted }: z.infer<typeof SpeechBody>): Promise<Speech> {
      const text = given.replace(/\s+/g, ' ').trim(), speed = Math.min(FASTEST, Math.max(SLOWEST, Math.round(wanted * 100) / 100));
      // The caller may leave while this runs. It is paid for by then, so it finishes and is kept for the next try.
      const saved = await kept(`${hash(MODEL, voice, text, speed)}.json`, () => inLane(async () => {
        const response = await call(`/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', body: JSON.stringify({ text, model_id: MODEL, voice_settings: { speed } }) }, 90_000);
        const { audio_base64: audio, alignment, normalized_alignment: normalized } = await json(response, Spoken, 40e6);
        // At 128 kbit a second, 16000 bytes are one second and base64 makes them a third longer.
        return Buffer.from(JSON.stringify({ audio, mime: 'audio/mpeg', words: wordsFrom(text, alignment ?? normalized, (audio.length * 0.75) / 16_000) } satisfies Speech));
      }));
      return JSON.parse(String(saved)) as Speech;
    },
  };
}
