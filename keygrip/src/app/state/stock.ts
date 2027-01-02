import type { Asset, StockPicture } from '../../engine/types.ts';
import { inClaude } from '../host.ts';
import { prefs } from './db.ts';
import { addAsset, api, useLibrary } from './library.ts';

export type Kind = StockPicture['kind'];
export const SOURCES = { pexels: 'Pexels', openverse: 'Openverse', commons: 'Wikimedia Commons', nasa: 'NASA' };
/** Free pictures come through the server when there is one, and straight from the libraries when the page may reach them. */
export const canSearch = () => { const { mode } = useLibrary.getState(); return mode === 'server' || (mode === 'browser' && !inClaude()); };

const getJson = async (url: string, o: { signal?: AbortSignal; headers?: Record<string, string> } = {}): Promise<unknown> => {
  const r = await fetch(url, { signal: o.signal, headers: o.headers, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw Object.assign(new Error(r.status === 429 ? 'This library wants a short break. Try again in a minute.' : `The library answered with an error (${r.status}).`), { status: r.status });
  return r.json();
};
const pexelsKey = () => prefs.get<string>('pexelsKey', '') || undefined;

export async function searchStock(o: { q: string; /** Left out, pictures of every shape come back. */ shape?: string; kind: Kind; page?: number }, signal?: AbortSignal): Promise<{ pictures: StockPicture[]; notes: string[] }> {
  if (useLibrary.getState().mode === 'server') return api(`api/stock?q=${encodeURIComponent(o.q)}&shape=${o.shape ?? ''}&kind=${o.kind}&page=${o.page ?? 1}`, { signal });
  const { searchStock: search } = await import('../../engine/stock/index.ts');
  return search({ q: o.q, shape: o.shape as 'tall' | undefined, kind: o.kind, page: o.page ?? 1 }, (url, init) => getJson(url, { ...init, signal: init?.signal ?? signal }), { pexelsKey: pexelsKey() });
}

/** Brings a found picture or clip into the library, with its credit. */
export async function takeStock(p: StockPicture, signal?: AbortSignal): Promise<Asset> {
  if (useLibrary.getState().mode === 'server') {
    const a = await api<Asset>('api/stock/import', { json: { source: p.source, id: p.id, kind: p.kind }, signal });
    useLibrary.setState((s) => ({ assets: [a, ...s.assets.filter((x) => x.id !== a.id)] })); return a;
  }
  const { fileFor } = await import('../../engine/stock/index.ts'), { url, picture } = await fileFor({ source: p.source, id: p.id, kind: p.kind }, (u, init) => getJson(u, { ...init, signal: init?.signal ?? signal }), { pexelsKey: pexelsKey() });
  const r = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('This file could not be fetched. Try another one.');
  const size = Number(r.headers.get('content-length')); if (size > 90e6) throw new Error('This file is too large. Try another one.');
  const blob = await r.blob(); return addAsset(blob.type ? blob : new Blob([blob], { type: p.kind === 'video' ? 'video/mp4' : 'image/jpeg' }), { name: p.title || 'Photo', recipe: { stock: picture ?? p } });
}
