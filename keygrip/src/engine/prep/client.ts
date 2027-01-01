import type { Scene } from '../scene.ts';
import type { PrepReply, PrepRequest, Stage } from './worker.ts';

export type { Stage };
export type Progress = (stage: Stage, value: number) => void;

/** Long edge the photo is kept at. Enough for a 1080p frame with room to push in. */
const MAX_EDGE = 2560;

let worker: Worker | null = null, counter = 0;
const waiting = new Map<number, { front: ImageBitmap; resolve: (s: Scene) => void; reject: (e: Error) => void; progress?: Progress }>();

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<PrepReply>) => {
    const m = e.data, job = waiting.get(m.id);
    if (!job) return;
    if (m.type === 'progress') return job.progress?.(m.stage, m.value);
    waiting.delete(m.id);
    if (m.type === 'error') job.reject(new Error(m.message));
    else job.resolve({ front: job.front, back: m.back, maps: m.maps, width: job.front.width, height: job.front.height, subject: m.subject });
  };
  w.onerror = (e) => {
    for (const job of waiting.values()) job.reject(new Error(e.message || 'The 3D worker stopped. Reload the page and try again.'));
    waiting.clear(); w.terminate(); worker = null;
  };
  return w;
}

export async function prepareScene(source: Blob, progress?: Progress): Promise<Scene> {
  let full: ImageBitmap;
  try { full = await createImageBitmap(source, { imageOrientation: 'from-image' }); } catch { throw new Error('This file is not a picture the browser can open. Try a JPEG, PNG or WebP.'); }
  const long = Math.max(full.width, full.height);
  if (Math.min(full.width, full.height) < 64) throw new Error('This picture is too small. Use one at least 64 pixels on its short side.');
  const k = Math.min(1, MAX_EDGE / long);
  const front = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full;
  const bitmap = await createImageBitmap(front);
  worker ??= start();
  const id = ++counter;
  return new Promise((resolve, reject) => {
    waiting.set(id, { front, resolve, reject, progress });
    worker!.postMessage({ id, bitmap, base: new URL(import.meta.env.BASE_URL, document.baseURI).href } satisfies PrepRequest, [bitmap]);
  });
}
