/** Free pictures and clips for stories. The search is shared with the browser; the server adds its own way out, the picture proxy and the library. */
import { z } from 'zod';
import { fileFor, isStockFile, LIBRARIES, MAX_BYTES, newMemory, searchStock, SOURCES, StockError, type GetJson, type StockOptions } from '../src/engine/stock/index.ts';
import type { Asset, StockPicture, StockSource } from '../src/engine/types.ts';
import { bytesOf, fetchAllowed, USER_AGENT } from './net.ts';
import { Problem } from './problem.ts';
import type { createStore } from './store.ts';
import { proxied } from './thumbs.ts';

const KIND = z.enum(['image', 'video'], 'The kind must be "image" or "video".').default('image');
export const StockQuery = z.object({
  q: z.string('Enter a word or two to search for.').trim().min(1, 'Enter a word or two to search for.').max(150, 'Use fewer words to search for pictures.'),
  shape: z.enum(['tall', 'wide', 'square'], 'The shape must be "tall", "wide" or "square".').optional(),
  page: z.coerce.number().int().min(1).max(50).default(1), kind: KIND,
});
export const StockImport = z.object({ source: z.enum(SOURCES as [StockSource, ...StockSource[]]), id: z.string().min(1).max(250), kind: KIND });

const MEDIA = { image: /^image\/(jpe?g|png|webp)\b/i, video: /^video\/(mp4|webm|quicktime)\b/i };

/** No redirects: a key must not travel to another address. */
const getJson: GetJson = async (url, { headers = {}, signal } = {}) => {
  const response = await fetch(url, { redirect: 'error', signal, headers: { accept: 'application/json', 'user-agent': USER_AGENT, ...headers } });
  if (response.ok) return JSON.parse(String(await bytesOf(response, 12e6, 'This library sent too much at once. Use more specific words.')));
  await response.body?.cancel();
  throw Object.assign(new Error(`Answered with ${response.status}.`), { status: response.status, retryAfter: Number(response.headers.get('retry-after')) || undefined });
};

export interface StockSetup { urls: Record<StockSource, string>; pexelsKey: () => string | null; store: ReturnType<typeof createStore>; maxBytes: number }

export function createStock({ urls, pexelsKey, store, maxBytes }: StockSetup) {
  const memory = newMemory();
  const options = (signal?: AbortSignal): StockOptions => ({ urls, memory, sources: SOURCES, pexelsKey: pexelsKey(), signal });
  const shown = (picture: StockPicture): StockPicture => ({ ...picture, thumb: proxied(picture.thumb) });
  const asProblem = (error: unknown): never => { throw error instanceof StockError ? new Problem(error.status, error.message) : error; };

  return {
    /** Whether the picture proxy may load this address. */
    isPicture: (address: string) => SOURCES.some((source) => isStockFile(source, address, { urls })),

    async search(query: z.infer<typeof StockQuery>): Promise<{ pictures: StockPicture[]; notes: string[] }> {
      const { pictures, notes } = await searchStock(query, getJson, options());
      return { pictures: pictures.map(shown), notes };
    },

    /** The browser names a picture or a clip. Where it is, and whether it may be used, is asked from the library again. */
    async bring({ source, id, kind }: z.infer<typeof StockImport>, signal: AbortSignal): Promise<Asset> {
      const { url, picture, others } = await fileFor({ source, id, kind }, getJson, options(signal)).catch(asProblem);
      const { name } = LIBRARIES[source], what = kind === 'video' ? 'clip' : 'picture', limit = Math.min(MAX_BYTES, maxBytes);
      const fetched = async (address: string): Promise<Asset> => {
        const response = await fetchAllowed(address, (to) => isStockFile(source, to, { urls }), AbortSignal.any([signal, AbortSignal.timeout(kind === 'video' ? 240_000 : 90_000)])).catch((error) => {
          throw error instanceof Problem ? error : new Problem(502, `The ${what} could not be downloaded from ${name}. Try again, or choose another one.`);
        });
        if (!response.ok || !response.body || !MEDIA[kind].test(response.headers.get('content-type') ?? '')) {
          await response.body?.cancel();
          throw new Problem(response.status === 429 ? 429 : 502, response.status === 429 ? `${name} is getting too many requests right now. Try again in a few minutes.` : `${name} did not send a ${what}. Try again, or choose another one.`);
        }
        return store.ingest(response.body, { name: picture.title, origin: 'upload', recipe: { stock: shown(picture) }, hint: picture }, limit, Number(response.headers.get('content-length') ?? 0)).catch((error) => {
          throw error instanceof Problem ? error : new Problem(502, `The download from ${name} was cut off. Try again.`);
        });
      };

      let asset: Asset | undefined;
      for (const address of [url, ...others]) {
        try { asset = await fetched(address); break; } catch (error) {
          // A clip that is too large in full HD may fit in HD.
          if (!(error instanceof Problem && error.status === 413) || address === (others.at(-1) ?? url)) throw error;
        }
      }
      if (asset!.kind === kind) return asset!;
      await store.remove(asset!.id);
      throw new Problem(415, `${name} did not send a ${what}. Choose another one.`);
    },
  };
}
