import type { SpokenWord } from '../types.ts';
import type { SpeakReply, SpeakRequest } from './worker.ts';

export interface Spoken { pcm: Int16Array<ArrayBuffer>; rate: number; words: SpokenWord[] }
let worker: Worker | null = null, count = 0;
const waiting = new Map<number, { ok(s: Spoken): void; no(e: Error): void; progress?(v: number): void }>();

function start(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'voice' });
  w.onmessage = (e: MessageEvent<SpeakReply>) => {
    const m = e.data, job = waiting.get(m.id);
    if (!job) return;
    if (m.type === 'progress') job.progress?.(m.value);
    else { waiting.delete(m.id); if (m.type === 'done') job.ok({ pcm: m.pcm, rate: m.rate, words: m.words }); else job.no(new Error(m.message)); }
  };
  w.onerror = (e) => { const err = new Error(e.message || 'The voice stopped working. Try again.'); for (const j of waiting.values()) j.no(err); waiting.clear(); w.terminate(); worker = null; };
  return (worker = w);
}
/** Reads text aloud on this device. Requests are answered in order; `progress` runs while the model downloads, once. */
export function speak(text: string, voice: string, speed: number, progress?: (v: number) => void): Promise<Spoken> {
  return new Promise((ok, no) => { const id = ++count; waiting.set(id, { ok, no, progress }); start().postMessage({ id, base: new URL(import.meta.env.BASE_URL, document.baseURI).href, text, voice, speed } satisfies SpeakRequest); });
}
