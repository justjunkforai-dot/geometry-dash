import { create } from 'zustand';
import { backImage, openScene, packMaps, type Scene } from '../../engine/scene.ts';
import { prepareScene, type Stage } from '../../engine/prep/client.ts';
import { db } from './db.ts';
import { pictureBlob } from './library.ts';
import { sampleUrl } from './samples.ts';

/**
 * Turns a picture reference (`sample:lake`, `asset:abc`) into a Scene, once. Finished scenes are kept in the browser's
 * storage, so a photo only has to be worked out the first time it is used.
 */
export type SceneState =
  | { status: 'loading'; stage: Stage | 'open'; value: number }
  | { status: 'ready'; scene: Scene }
  | { status: 'failed'; message: string };

interface Stored { photo: Blob; back: Blob; maps: Uint8Array; version: number }
/** Raise when the geometry changes, so old scenes are worked out again. */
const VERSION = 5;
const KEEP = matchMedia('(pointer: coarse)').matches ? 6 : 9;

export const useScenes = create<{ scenes: Record<string, SceneState> }>(() => ({ scenes: {} }));
const pending = new Map<string, Promise<Scene>>();
let order: string[] = [];
let inUse: () => Set<string> = () => new Set();
/** The film tells us which pictures must stay in memory. */
export const keepInMemory = (f: () => Set<string>) => { inUse = f; };
/** An export walks through the film by itself and holds on to what it needs next. */
let held: string[] = [];
export const holdScenes = (sources: string[]) => { held = sources; };
const evicted = new Set<(s: Scene) => void>();
export const onEvict = (f: (s: Scene) => void) => { evicted.add(f); };

const set = (source: string, state: SceneState) => useScenes.setState((s) => ({ scenes: { ...s.scenes, [source]: state } }));

export function peek(source: string): Scene | null {
  const s = useScenes.getState().scenes[source];
  return s?.status === 'ready' ? s.scene : null;
}

async function fetchOk(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`A file of the app is missing (${url.split('/').pop()}). Reload the page.`);
  return r.blob();
}

async function load(source: string): Promise<Scene> {
  const [kind, id] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1)];
  if (kind === 'sample') {
    const base = sampleUrl(id).replace(/\.jpg$/, '');
    const [photo, back, maps] = await Promise.all([fetchOk(`${base}.jpg`), fetchOk(`${base}.back.jpg`), fetchOk(`${base}.maps`)]);
    return openScene(photo, back, new Uint8Array(await maps.arrayBuffer()));
  }
  const kept = await db.get<Stored>('scenes', source).catch(() => undefined);
  if (kept?.version === VERSION) { try { return await openScene(kept.photo, kept.back, kept.maps); } catch { /* damaged: work it out again */ } }
  const photo = await pictureBlob(id);
  const scene = await prepareScene(photo, (stage, value) => set(source, { status: 'loading', stage, value }));
  // Saving happens in the background; if storage is full the scene still works for this visit.
  void (async () => { try { await db.put('scenes', source, { photo: await photoOf(scene), back: await backImage(scene), maps: await packMaps(scene.maps, scene.subject), version: VERSION } satisfies Stored); } catch { /* not kept */ } })();
  return scene;
}

/** The working copy, so reopening does not depend on the size or rotation flag of the original. */
async function photoOf(scene: Scene): Promise<Blob> {
  const c = new OffscreenCanvas(scene.width, scene.height);
  c.getContext('2d')!.drawImage(scene.front, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
}

export function ensure(source: string): Promise<Scene> {
  order = [...order.filter((s) => s !== source), source];
  const state = useScenes.getState().scenes[source];
  if (state?.status === 'ready') return Promise.resolve(state.scene);
  const running = pending.get(source);
  if (running) return running;
  set(source, { status: 'loading', stage: 'open', value: 0 });
  const work = load(source).then((scene) => { set(source, { status: 'ready', scene }); trim(); return scene; }, (e: unknown) => {
    set(source, { status: 'failed', message: e instanceof Error ? e.message : 'This picture could not be opened.' });
    throw e;
  }).finally(() => pending.delete(source));
  pending.set(source, work);
  work.catch(() => {});
  return work;
}

export function retry(source: string) { const { [source]: _, ...rest } = useScenes.getState().scenes; useScenes.setState({ scenes: rest }); return ensure(source); }

export function forget(source: string) {
  const s = peek(source);
  const { [source]: _, ...rest } = useScenes.getState().scenes;
  useScenes.setState({ scenes: rest });
  order = order.filter((o) => o !== source);
  if (s) for (const f of evicted) f(s);
  void db.remove('scenes', source).catch(() => {});
}

function trim() {
  const needed = new Set([...inUse(), ...held]), { scenes } = useScenes.getState(), ready = order.filter((s) => scenes[s]?.status === 'ready');
  const spare = ready.filter((s) => !needed.has(s)).slice(0, Math.max(0, ready.length - KEEP));
  if (!spare.length) return;
  const next = { ...scenes };
  for (const s of spare) { const old = scenes[s]; delete next[s]; if (old?.status === 'ready') for (const f of evicted) f(old.scene); }
  order = order.filter((s) => !spare.includes(s));
  useScenes.setState({ scenes: next });
}

export const STAGE_TEXT: Record<Stage | 'open', string> = {
  open: 'Opening the picture', download: 'Fetching the depth model, once', depth: 'Measuring how far away everything is',
  subject: 'Finding the subject', layers: 'Separating near from far', paint: 'Painting what was hidden behind it',
};
/** Rough share of the whole job that is behind us, for one continuous bar. */
export function overall(stage: Stage | 'open', value: number): number {
  const spans: Record<Stage | 'open', [number, number]> = { open: [0, 0.02], download: [0.02, 0.3], depth: [0.3, 0.58], subject: [0.58, 0.66], layers: [0.66, 0.8], paint: [0.8, 1] };
  const [a, b] = spans[stage];
  return a + (b - a) * Math.min(1, Math.max(0, value));
}
