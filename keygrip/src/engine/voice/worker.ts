import * as ort from 'onnxruntime-web/wasm';
import { phonemize } from 'phonemizer';
import type { SpokenWord } from '../types.ts';
import { otherLanguages } from './espeak.ts';
import { langOf, languageById } from './languages.ts';
import { breaths, read, SOUNDS, wordsOf } from './text.ts';

export interface SpeakRequest { id: number; base: string; text: string; voice: string; speed: number }
export type SpeakReply =
  | { id: number; type: 'progress'; value: number }
  | { id: number; type: 'done'; pcm: Int16Array<ArrayBuffer>; rate: number; words: SpokenWord[] }
  | { id: number; type: 'error'; message: string };

const PARTS = ['voice-0.bin', 'voice-1.bin', 'voice-2.bin'], SIZE = 92361055, RATE = 24000, FRAME = 600;
const post = (m: SpeakReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
let session: Promise<ort.InferenceSession> | null = null;
let report: (value: number) => void = () => {};
const voices = new Map<string, Promise<Float32Array>>();

/** The model is stored in parts, because some hosts refuse single files of this size. */
async function download(base: string): Promise<Uint8Array> {
  const out = new Uint8Array(SIZE), cache = await globalThis.caches?.open('keygrip-models-1').catch(() => null);
  let at = 0;
  for (const part of PARTS) {
    const url = new URL(`models/${part}`, base).href, hit = await cache?.match(url).catch(() => undefined), res = hit ?? (await fetch(url));
    if (!res.ok || !res.body) throw new Error(`The voice could not be loaded (${res.status}). Run "npm run setup" on the server to download it.`);
    const copy = !hit && cache ? res.clone() : null, reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > SIZE) throw new Error('The voice file has the wrong size. Run "npm run setup" again.');
      out.set(value, at); at += value.length; report(at / SIZE);
    }
    if (copy) await cache!.put(url, copy).catch(() => {});
  }
  if (at !== SIZE) throw new Error('The voice did not download completely. Try again.');
  return out;
}
function model(base: string) {
  session ??= (async () => {
    ort.env.wasm.wasmPaths = new URL('ort/', base).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, navigator.hardwareConcurrency || 1) : 1;
    ort.env.logLevel = 'error';
    return ort.InferenceSession.create(await download(base), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  })();
  session.catch(() => { session = null; });
  return session;
}
function style(base: string, id: string): Promise<Float32Array> {
  let v = voices.get(id);
  if (!v) {
    v = (async () => {
      const res = await fetch(new URL(`voices/${id}.bin`, base));
      if (!res.ok) throw new Error('This voice is missing. Pick another one.');
      // Stored as half floats: same sound, half the download.
      const half = new Uint16Array(await res.arrayBuffer()), out = new Float32Array(half.length);
      for (let i = 0; i < half.length; i++) { const h = half[i], e = (h >> 10) & 31, m = h & 1023; out[i] = (h & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); }
      return out;
    })();
    v.catch(() => voices.delete(id)); voices.set(id, v);
  }
  return v;
}

let others: ReturnType<typeof otherLanguages> | null = null;
/** How English is pronounced comes with the app; the other languages are fetched once. */
async function pronounce(base: string, voice: string): Promise<(t: string) => Promise<string>> {
  const lang = langOf(`local:${voice}`)!; if (lang === 'en') return async (t) => (await phonemize(t, voice.startsWith('b') ? 'en' : 'en-us')).join(' ');
  others ??= (async () => { const res = await fetch(new URL('voices/sounds.bin', base)); if (!res.ok) throw new Error(`The pronunciation could not be loaded (${res.status}). Try again.`); return otherLanguages(await res.arrayBuffer()); })(); others.catch(() => { others = null; });
  const say = await others, { sounds } = languageById.get(lang)!; return async (t) => say(t, sounds);
}
async function speak(r: SpeakRequest): Promise<{ pcm: Int16Array<ArrayBuffer>; words: SpokenWord[] }> {
  const how = langOf(`local:${r.voice}`) !== 'en' ? 'other' : r.voice.startsWith('b') ? 'british' : 'american', [net, table, say] = await Promise.all([model(r.base), style(r.base, r.voice), pronounce(r.base, r.voice)]);
  const waves: Float32Array[] = [], words: SpokenWord[] = []; let clock = 0;
  for (const chunk of breaths(wordsOf(r.text))) {
    const { sounds, owner } = await read(chunk, say, how), chars = [...sounds].slice(0, 508);
    if (!chars.length) continue;
    const ids = BigInt64Array.from([0, ...chars.map((c) => SOUNDS[c]), 0].map(BigInt)), n = Math.min(chars.length, 509) * 256;
    const out = await net.run({ input_ids: new ort.Tensor('int64', ids, [1, ids.length]), style: new ort.Tensor('float32', table.slice(n, n + 256), [1, 256]), speed: new ort.Tensor('float32', [r.speed], [1]) });
    const wave = out.waveform.data as Float32Array, lasts = out.durations.data as Float32Array, starts = new Float64Array(lasts.length + 1);
    for (let i = 0; i < lasts.length; i++) starts[i + 1] = starts[i] + lasts[i];
    const k = (wave.length / FRAME / starts[lasts.length]) * (FRAME / RATE);
    const spans = chunk.map(() => [Infinity, -Infinity]);
    chars.forEach((_, i) => { const w = owner[i]; if (w >= 0) { spans[w][0] = Math.min(spans[w][0], starts[i + 1] * k); spans[w][1] = Math.max(spans[w][1], starts[i + 2] * k); } });
    // A word that left no sound of its own, such as a lone dash, sits between its neighbours.
    for (let i = 0; i < spans.length; i++) if (spans[i][0] === Infinity) { const t = i ? spans[i - 1][1] : 0; spans[i] = [t, t]; }
    // The model leaves silence around every reading. Only a breath of it stays.
    const first = spans[0][0], last = spans[spans.length - 1][1], from = Math.max(0, first - 0.04), to = Math.min(wave.length / RATE, last + 0.14);
    waves.push(fade(wave.slice(Math.round(from * RATE), Math.round(to * RATE))));
    spans.forEach(([a, b], i) => words.push({ text: chunk[i], at: clock + a - from, end: clock + b - from }));
    clock += to - from + 0.16;
    waves.push(new Float32Array(Math.round(0.16 * RATE)));
  }
  waves.pop();
  const pcm = new Int16Array(waves.reduce((a, w) => a + w.length, 0)); let at = 0;
  for (const w of waves) for (let i = 0; i < w.length; i++) pcm[at++] = Math.round(Math.max(-1, Math.min(1, w[i])) * 32767);
  return { pcm, words };
}
function fade(w: Float32Array) { const n = Math.min(240, w.length >> 1); for (let i = 0; i < n; i++) { w[i] *= i / n; w[w.length - 1 - i] *= i / n; } return w; }

let line: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<SpeakRequest>) => {
  const r = e.data;
  line = line.then(async () => {
    report = (value) => post({ id: r.id, type: 'progress', value });
    try { const { pcm, words } = await speak(r); post({ id: r.id, type: 'done', pcm, rate: RATE, words }, [pcm.buffer]); } catch (err) { post({ id: r.id, type: 'error', message: err instanceof Error ? err.message : String(err) }); }
  });
};
