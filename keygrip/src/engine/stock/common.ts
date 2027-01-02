/** What every library of free pictures and clips has to offer, and the tools for reading what they answer. */
import type { StockPicture } from '../types.ts';

export type Kind = StockPicture['kind'];
export type Shape = 'tall' | 'wide' | 'square';
/** Loads JSON. It throws for an error answer, with the number of the answer as `status` and, when known, `retryAfter` in seconds. */
export type GetJson = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<unknown>;

export interface Found { picture: StockPicture; /** Where the file is. Smaller versions of the same thing follow, for when the first is too large. */ files: string[] }
export interface Library {
  name: string;
  kinds: Kind[];
  url: string;
  /** What an id looks like. Anything else is never sent anywhere. */
  id: RegExp;
  /** Whether a web page on another site may read this library and its files. */
  open: boolean;
  /** The address of a page of results, or null when there cannot be more. */
  search(q: string, options: { page: number; kind: Kind; shape?: Shape }): string | null;
  find(id: string, kind: Kind): string;
  read(body: unknown, kind: Kind, base: string): Found[];
  /** Asks for what the search left out. Null means that it cannot be used. */
  complete?(found: Found, get: (url: string) => Promise<unknown>, wanted: 'details' | 'files'): Promise<Found | null>;
  /** Where this library keeps its files. Nothing is loaded from anywhere else. */
  holds(url: URL): boolean;
}

/** Below this a picture turns soft as soon as the camera moves in. A clip stays still, so less is enough. */
export const MIN_SIDE: Record<Kind, number> = { image: 900, video: 700 };
/** Archives keep scans of hundreds of megapixels. This is as much as a studio frame can show. */
export const MAX_WIDTH = 3840, MAX_PIXELS = 40e6, MAX_BYTES = 60 * 1024 * 1024;
export const SHORTEST = 4, LONGEST = 60;

/* ---- Reading ---- */

type Entry = Record<string, unknown>;
export const entry = (value: unknown): Entry => (value && typeof value === 'object' ? value as Entry : {});
export const list = (value: unknown): Entry[] => (Array.isArray(value) ? value.map(entry) : []);
export const at = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((here, key) => entry(here)[key], value);
export const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
export const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
export const link = (value: unknown): string => (/^https?:\/\//i.test(text(value)) ? text(value) : '');
export const query = (path: string, values: Record<string, string | number | undefined>) =>
  `${path}?${new URLSearchParams(Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])))}`;

/** Somebody else's text, tidied so that it reads like ours. */
export function tidy(words: string, limit = 240): string {
  const flat = words.replace(/\s*\u2014\s*/g, ', ').replace(/\u2013/g, '-').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  const cut = flat.slice(0, limit), stop = cut.lastIndexOf('. ');
  return stop > limit / 2 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}...`;
}

/** An https address without a name, a password or an unusual port in it. */
export function plainHttps(address: string): URL | null {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password ? url : null;
  } catch { return null; }
}

/** Orders versions of one clip: first the one nearest to 1080 lines, then whatever is smaller. */
export function nearFullHd<T extends { width: number; height: number; bytes?: number }>(files: T[]): T[] {
  const side = ({ width, height }: T) => Math.min(width, height), usable = files.filter((file) => side(file) >= MIN_SIDE.video && (file.bytes ?? 0) <= MAX_BYTES);
  // Too small loses more than too large costs.
  const off = (file: T) => { const ratio = side(file) / 1080; return ratio > 1 ? (ratio - 1) * 0.6 : (1 - ratio) * 1.5; };
  const [best, ...rest] = usable.sort((a, b) => off(a) - off(b));
  return best ? [best, ...rest.filter((file) => side(file) < side(best)).sort((a, b) => side(b) - side(a))] : [];
}
