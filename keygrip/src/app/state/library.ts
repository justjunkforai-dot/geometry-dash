import { create } from 'zustand';
import type { Asset, FilmStatus, Job, ServerStatus } from '../../engine/types.ts';
import { newId } from '../../engine/shot.ts';
import { db } from './db.ts';

/**
 * Where pictures, clips and renders live. With the Keygrip server running they are files in its data folder; without it
 * the same library lives in the browser. The rest of the app does not need to know which.
 */
export type Mode = 'starting' | 'browser' | 'server';
interface LibraryState { mode: Mode; status: ServerStatus | null; assets: Asset[]; jobs: Job[]; /** AI video on this computer, once somebody asked about it. */ film: FilmStatus | null; more: boolean }
export const useLibrary = create<LibraryState>(() => ({ mode: 'starting', status: null, assets: [], jobs: [], film: null, more: false }));

/** The published demo is a plain folder of files, so there is nothing to ask. */
const STATIC = import.meta.env.VITE_STATIC === '1';
const at = (path: string) => new URL(path, document.baseURI).href;

export class ApiError extends Error { readonly status: number; constructor(status: number, message: string) { super(message); this.status = status; } }

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let r: Response;
  try { r = await fetch(at(path), { ...rest, ...(json !== undefined ? { method: rest.method ?? 'POST', body: JSON.stringify(json), headers: { 'Content-Type': 'application/json' } } : null) }); } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, 'The Keygrip server does not answer. Check that it is still running.');
  }
  if (r.status === 401 && !path.startsWith('api/login')) useLibrary.setState((s) => ({ status: s.status && { ...s.status, locked: true } }));
  if (!r.ok) throw new ApiError(r.status, ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `The server answered with an error (${r.status}).`);
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T);
}

export async function connect() {
  let status: ServerStatus | null = null;
  if (!STATIC) {
    try {
      const r = await fetch(at('api/status'), { signal: AbortSignal.timeout(4000) }), body = r.ok && (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as ServerStatus) : null;
      if (body && typeof body.version === 'string') status = body;
    } catch { /* no server: everything stays in the browser */ }
  }
  useLibrary.setState({ status });
  if (status && !status.locked) await openServer();
  else if (!status) {
    const kept = await db.all<Asset & { file: string }>('assets').catch(() => []);
    useLibrary.setState({ mode: 'browser', assets: kept.sort((a, b) => b.createdAt - a.createdAt), more: false });
  }
}

let events: EventSource | null = null;
async function openServer() {
  const { assets, more } = await api<{ assets: Asset[]; more: boolean }>('api/assets?limit=200');
  useLibrary.setState({ mode: 'server', assets, more });
  events?.close();
  events = new EventSource(at('api/events'));
  const refresh = async () => { try { useLibrary.setState({ jobs: (await api<{ jobs: Job[] }>('api/jobs')).jobs }); } catch { /* shown by the next request that matters */ } };
  events.addEventListener('open', () => void refresh());
  events.addEventListener('job', (e) => {
    const job = JSON.parse((e as MessageEvent<string>).data) as Job;
    useLibrary.setState((s) => {
      const known = new Set(s.assets.map((a) => a.id)), fresh = job.assets.filter((a) => !known.has(a.id));
      return { jobs: s.jobs.some((j) => j.id === job.id) ? s.jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...s.jobs], assets: fresh.length ? [...fresh, ...s.assets] : s.assets };
    });
  });
  events.addEventListener('film', (e) => setFilm(JSON.parse((e as MessageEvent<string>).data) as FilmStatus));
  events.addEventListener('job-removed', (e) => { const { id } = JSON.parse((e as MessageEvent<string>).data) as { id: string }; useLibrary.setState((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })); });
}

const readiness = (f: FilmStatus | null) => f?.models.map((m) => m.ready.join()).join('|') ?? '';
function setFilm(film: FilmStatus) {
  const before = readiness(useLibrary.getState().film); useLibrary.setState({ film });
  // Something became usable, or stopped being so: every list of models has to know.
  if (before !== readiness(film)) void refreshStatus().catch(() => {});
}
/** Looks for ComfyUI and its models. */
export async function lookForFilm(signal?: AbortSignal) { if (useLibrary.getState().mode === 'server') setFilm(await api<FilmStatus>('api/film', { signal })); }
export const downloadFilm = async (model: string) => setFilm(await api<FilmStatus>('api/film/download', { json: { model } }));
export const stopFilmDownload = async (model: string) => setFilm(await api<FilmStatus>('api/film/stop', { json: { model } }));

export async function login(password: string) { await api('api/login', { json: { password } }); await connect(); }
export async function refreshStatus() { if (useLibrary.getState().mode === 'server') useLibrary.setState({ status: await api<ServerStatus>('api/status') }); }
export async function loadMore() {
  const { assets, more, mode } = useLibrary.getState(), last = assets[assets.length - 1];
  if (!more || mode !== 'server' || !last) return;
  const next = await api<{ assets: Asset[]; more: boolean }>(`api/assets?limit=200&before=${encodeURIComponent(last.id)}`);
  useLibrary.setState((s) => ({ assets: [...s.assets, ...next.assets.filter((a) => !s.assets.some((b) => b.id === a.id))], more: next.more }));
}

/** Reads size and length from the file itself. */
async function measure(blob: Blob): Promise<{ kind: 'image' | 'video'; width: number; height: number; duration: number }> {
  if (blob.type.startsWith('video/')) {
    const url = URL.createObjectURL(blob), v = document.createElement('video');
    try {
      v.preload = 'metadata'; v.muted = true; v.src = url;
      await new Promise<void>((ok, no) => { v.onloadedmetadata = () => ok(); v.onerror = () => no(new Error('This browser cannot play this video. An MP4 with H.264 works everywhere.')); });
      // Recordings made by browsers report an endless length until they have been read to the end.
      if (!Number.isFinite(v.duration)) await new Promise<void>((ok) => { v.ontimeupdate = () => ok(); v.currentTime = 1e7; setTimeout(ok, 3000); });
      return { kind: 'video', width: v.videoWidth, height: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : 0 };
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
  }
  let b: ImageBitmap;
  try { b = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { throw new Error('This file is not a picture the browser can open. Try a JPEG, PNG or WebP.'); }
  const size = { kind: 'image' as const, width: b.width, height: b.height, duration: 0 };
  b.close();
  return size;
}

const blobs = new Map<string, Blob>();
const urls = new Map<string, string>();

export async function addAsset(blob: Blob, o: { name: string; origin?: 'upload' | 'render'; recipe?: unknown }): Promise<Asset> {
  const size = await measure(blob), name = o.name.replace(/\.[a-z0-9]{2,5}$/i, '') || 'Untitled', origin = o.origin ?? 'upload';
  let asset: Asset;
  if (useLibrary.getState().mode === 'server') {
    asset = await api<Asset>('api/assets', { method: 'POST', body: blob, headers: { 'x-name': encodeURIComponent(name), 'x-origin': origin, 'x-meta': encodeURIComponent(JSON.stringify({ width: size.width, height: size.height, duration: size.duration, recipe: o.recipe ?? null })) } });
  } else {
    asset = { id: `b_${newId()}`, kind: size.kind, name, url: '', mime: blob.type, width: size.width, height: size.height, duration: size.duration, bytes: blob.size, createdAt: Date.now(), origin, recipe: o.recipe ?? null };
    blobs.set(asset.id, blob);
    // A private window may refuse to store it. It still works until the page is closed.
    await Promise.all([db.put('files', asset.id, blob), db.put('assets', asset.id, asset)]).catch((e: unknown) => { if (e instanceof Error && /storage space/.test(e.message)) throw e; });
  }
  useLibrary.setState((s) => ({ assets: [asset, ...s.assets.filter((a) => a.id !== asset.id)] }));
  return asset;
}

export async function removeAsset(id: string) {
  if (useLibrary.getState().mode === 'server') await api(`api/assets/${id}`, { method: 'DELETE' });
  else await Promise.all([db.remove('files', id), db.remove('assets', id)]).catch(() => {});
  blobs.delete(id); const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); }
  useLibrary.setState((s) => ({ assets: s.assets.filter((a) => a.id !== id) }));
}
export async function renameAsset(id: string, name: string) {
  const old = useLibrary.getState().assets.find((a) => a.id === id);
  if (!old || !name.trim()) return;
  const asset = useLibrary.getState().mode === 'server' ? await api<Asset>(`api/assets/${id}`, { method: 'PATCH', json: { name } }) : { ...old, name: name.trim() };
  if (useLibrary.getState().mode === 'browser') await db.put('assets', id, asset).catch(() => {});
  useLibrary.setState((s) => ({ assets: s.assets.map((a) => (a.id === id ? asset : a)) }));
}

export const assetOf = (source: string): Asset | undefined => { const id = source.startsWith('asset:') ? source.slice(6) : ''; return id ? useLibrary.getState().assets.find((a) => a.id === id) : undefined; };

export async function pictureBlob(id: string): Promise<Blob> {
  const held = blobs.get(id);
  if (held) return held;
  if (useLibrary.getState().mode === 'server') {
    const r = await fetch(at(`media/${id}`));
    if (!r.ok) throw new Error(r.status === 404 ? 'This file is no longer in the library.' : 'The file could not be loaded from the server.');
    return r.blob();
  }
  const kept = await db.get<Blob>('files', id);
  if (!kept) throw new Error('This file is no longer in the library.');
  blobs.set(id, kept);
  return kept;
}

/** An address an <img> or <video> can show. Object URLs are made once per file and kept. */
export async function assetUrl(asset: Asset): Promise<string> {
  if (asset.url) return at(asset.url.replace(/^\//, ''));
  const had = urls.get(asset.id);
  if (had) return had;
  const url = URL.createObjectURL(await pictureBlob(asset.id));
  urls.set(asset.id, url);
  return url;
}
