/** Free pictures for stories: one search across several libraries, and an import that keeps the credit with the file. */
import { z } from 'zod';
import type { Asset, StockPicture, StockSource } from '../src/engine/types.ts';
import { tidy } from './fal/schema.ts';
import { bytesOf, fetchAllowed, plainHttps, USER_AGENT } from './net.ts';
import { Problem } from './problem.ts';
import type { createStore } from './store.ts';
import { proxied } from './thumbs.ts';

const SOURCES = ['pexels', 'openverse', 'commons', 'nasa'] as const satisfies StockSource[];
const SHAPES = ['tall', 'wide', 'square'] as const;
type Shape = (typeof SHAPES)[number];

export const StockQuery = z.object({
  q: z.string('Enter a word or two to search for.').trim().min(1, 'Enter a word or two to search for.').max(150, 'Use fewer words to search for pictures.'),
  shape: z.enum(SHAPES, 'The shape must be "tall", "wide" or "square".').optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
});
export const StockImport = z.object({ source: z.enum(SOURCES), id: z.string().min(1).max(250) });

/** Below this a picture turns soft as soon as the camera moves in. */
const MIN_SIDE = 900;
/** Archives keep scans of hundreds of megapixels. This is as much as a studio frame can show. */
const MAX_WIDTH = 3840, MAX_PIXELS = 40e6, MAX_BYTES = 60 * 1024 * 1024;
const TIMEOUT = 8000, FRESH = 60 * 60_000, KEEP = 400;

interface Found { picture: StockPicture; /** Where the file is, never shown to the browser. */ file: string }
interface Library {
  name: string;
  id: RegExp;
  /** The address of a page of results, or null when there cannot be more. */
  search(q: string, page: number, shape?: Shape): string | null;
  find(id: string): string;
  read(body: unknown, base: string): Found[];
  /** Where this library keeps its pictures. */
  holds(url: URL): boolean;
}

const size = z.number().positive();
/** Reads the entries that have the expected form and skips the rest, so one odd record does not empty the page. */
const each = <T>(list: unknown, shape: z.ZodType<T>, map: (item: T) => Found | null): Found[] =>
  (Array.isArray(list) ? list : []).flatMap((item) => { const entry = shape.safeParse(item); return (entry.success && map(entry.data)) || []; });
const field = (body: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], body);
const link = (address: string | null | undefined) => (address && /^https?:\/\//i.test(address) ? address : '');
const query = (path: string, values: Record<string, string | number | undefined>) =>
  `${path}?${new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))}`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
/** Wikimedia writes names as HTML, with parts that are only meant for machines. */
const plain = (html: string) => tidy(html
  .replace(/<(\w+)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (name ? ENTITIES[name.toLowerCase()] ?? all : String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex, 16))))), 120);

/* ---- Pexels ---- */

const PexelsPhoto = z.object({ id: z.number(), width: size, height: size, url: z.string(), photographer: z.string(), alt: z.string().nullish(), src: z.object({ original: z.string(), medium: z.string() }) });
const ORIENTATION = { tall: 'portrait', wide: 'landscape', square: 'square' };
const pexels: Library = {
  name: 'Pexels', id: /^\d{1,15}$/,
  search: (q, page, shape) => query('/v1/search', { query: q, page, per_page: 40, orientation: shape && ORIENTATION[shape] }),
  find: (id) => `/v1/photos/${id}`,
  read: (body) => each(field(body, 'photos') ?? [body], PexelsPhoto, (photo) => ({
    file: photo.src.original,
    picture: {
      id: String(photo.id), source: 'pexels', title: tidy(photo.alt ?? '', 120) || 'Photo', thumb: photo.src.medium, width: photo.width, height: photo.height,
      author: tidy(photo.photographer, 120), license: 'Pexels License', mustCredit: false, page: link(photo.url),
    },
  })),
  holds: (url) => url.hostname === 'images.pexels.com',
};

/* ---- Openverse ---- */

const OpenverseImage = z.object({
  id: z.string().regex(/^[\da-f-]{36}$/), title: z.string().nullish(), url: z.string().nullish(), foreign_landing_url: z.string().nullish(), creator: z.string().nullish(),
  license: z.string(), license_version: z.string().nullish(), filetype: z.string().nullish(), mature: z.boolean().nullish(), width: size, height: size,
});
const OPEN_LICENSES: Record<string, string> = { cc0: 'CC0', pdm: 'Public domain', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const FLICKR = /^([\w-]+\.)?staticflickr\.com$/;
const openverse: Library = {
  name: 'Openverse', id: /^[\da-f-]{36}$/,
  // Without an account there are 20 pictures a page and 12 pages. Wikimedia has its own search below.
  search: (q, page, shape) => (page > 12 ? null : query('/v1/images/', { q, page, page_size: 20, license: Object.keys(OPEN_LICENSES).join(','), aspect_ratio: shape, size: 'large', excluded_source: 'wikimedia' })),
  find: (id) => `/v1/images/${id}/`,
  read: (body, base) => each(field(body, 'results') ?? [body], OpenverseImage, (image) => {
    const license = OPEN_LICENSES[image.license.toLowerCase()];
    if (!license || image.mature || /^(svg|gif|tiff?)$/i.test(image.filetype ?? '')) return null;
    const own = `${base}/v1/images/${image.id}/thumb/`, direct = plainHttps(image.url ?? '');
    return {
      // Pictures come from hundreds of sites. Flickr holds most of them, and Openverse passes on the others at full size.
      file: direct && FLICKR.test(direct.hostname) ? direct.href : `${own}?full_size=true&compressed=false`,
      picture: {
        id: image.id, source: 'openverse', title: tidy(image.title ?? '', 120) || 'Photo', thumb: own, width: image.width, height: image.height, author: tidy(image.creator ?? '', 120) || 'Unknown',
        license: license.startsWith('CC BY') && image.license_version ? `${license} ${image.license_version}` : license, mustCredit: license.startsWith('CC BY'), page: link(image.foreign_landing_url),
      },
    };
  }),
  holds: (url) => FLICKR.test(url.hostname) || (url.hostname === 'api.openverse.org' && /^\/v1\/images\/[\da-f-]{36}\/thumb\/$/.test(url.pathname)),
};

/* ---- Wikimedia Commons ---- */

const meta = z.object({ value: z.union([z.string(), z.number()]).transform(String) }).optional();
const CommonsPage = z.object({
  pageid: z.number(), title: z.string(), index: z.number().optional(),
  imageinfo: z.array(z.object({
    width: size, height: size, size: z.number().optional(), mime: z.string(), url: z.string(), thumburl: z.string().optional(), descriptionurl: z.string().optional(),
    extmetadata: z.object({ LicenseShortName: meta, Artist: meta, AttributionRequired: meta, Restrictions: meta }),
  })).min(1),
});
const COMMONS = { action: 'query', format: 'json', formatversion: 2, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|Artist|AttributionRequired|Restrictions', iiextmetadatalanguage: 'en' };
/** The width of the small version is part of its address. */
const atWidth = (address: string, width: number) => (!address.includes('/thumb/') ? address : address.replace(/\/((?:[\w-]+-)?)\d+px-(?=[^/]*$)/, `/$1${width}px-`));
const commons: Library = {
  name: 'Wikimedia Commons', id: /^\d{1,15}$/,
  // Everything but words is removed first, because signs such as ":" and "/" are search commands there.
  search: (q, page) => query('/w/api.php', {
    ...COMMONS, generator: 'search', gsrnamespace: 6, gsrlimit: 40, gsroffset: (page - 1) * 40, iiurlwidth: 500,
    gsrsearch: `${q.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()} filetype:bitmap filew:>${MIN_SIDE - 1} fileh:>${MIN_SIDE - 1}`,
  }),
  find: (id) => query('/w/api.php', { ...COMMONS, pageids: id, iiurlwidth: MAX_WIDTH }),
  read(body) {
    const pages = field(body, 'query', 'pages');
    const order = (page: unknown) => Number(field(page, 'index')) || 0;
    return each(Array.isArray(pages) ? [...pages].sort((a, b) => order(a) - order(b)) : [], CommonsPage, ({ pageid, title, imageinfo: [image] }) => {
      const { LicenseShortName, Artist, AttributionRequired, Restrictions } = image.extmetadata, license = plain(LicenseShortName?.value ?? '');
      // "CC BY-NC" and "CC BY-ND" do not pass, and neither do pictures that a trademark or a portrait right limits.
      if (!/^(CC0|Public domain|CC BY(-SA)?)(\s[\d.]+.*)?$/i.test(license) || Restrictions?.value.trim() || !/^image\/(jpeg|png|webp)$/.test(image.mime)) return null;
      const huge = image.width > MAX_WIDTH || image.width * image.height > MAX_PIXELS || (image.size ?? 0) > MAX_BYTES / 2;
      return {
        file: huge && image.thumburl ? image.thumburl : image.url,
        picture: {
          id: String(pageid), source: 'commons', title: tidy(title.replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replaceAll('_', ' '), 120), thumb: atWidth(image.thumburl ?? image.url, 500),
          width: image.width, height: image.height, author: plain(Artist?.value ?? '') || 'Unknown',
          license, mustCredit: /^CC BY/i.test(license) || AttributionRequired?.value === 'true', page: link(image.descriptionurl),
        },
      };
    });
  },
  holds: (url) => url.hostname === 'upload.wikimedia.org',
};

/* ---- NASA ---- */

const NasaItem = z.object({
  data: z.array(z.object({
    nasa_id: z.string(), title: z.string(), media_type: z.literal('image'), center: z.string().optional(),
    description: z.string().optional(), secondary_creator: z.string().optional(), photographer: z.string().optional(), rights: z.string().optional(),
  })).min(1),
  links: z.array(z.object({ href: z.string(), render: z.string().optional(), width: z.number().optional(), height: z.number().optional(), size: z.number().optional() })),
});
const nasa: Library = {
  name: 'NASA', id: /^[^\p{Cc}]{1,250}$/u,
  search: (q, page) => query('/search', { q, media_type: 'image', page, page_size: 60 }),
  find: (id) => query('/search', { nasa_id: id, media_type: 'image' }),
  read: (body) => each(field(body, 'collection', 'items'), NasaItem, ({ data: [item], links }) => {
    // NASA's own pictures are free of copyright, but the library also holds pictures by partners and agencies.
    if (/copyright|\u00a9|all rights reserved|creative commons|\bCC[ -]BY|used with permission/i.test(Object.values(item).join(' '))) return null;
    const sample = links.find(({ href, width, height }) => width && height && /~(thumb|small)\./.test(href));
    const files = links.flatMap(({ href, width = 0, height = 0, size: bytes = 0 }) => {
      const url = /\.(jpe?g|png)$/i.test(href) && width > 0 && height > 0 && width * height <= MAX_PIXELS && bytes <= MAX_BYTES ? plainHttps(href.replace(/^http:/, 'https:')) : null;
      // Some originals lie on their side: their numbers ignore the turn that the smaller versions already have.
      const turned = sample && Math.abs(Math.log((width / height) * (sample.height! / sample.width!))) > 0.05;
      return url && !turned ? [{ url: url.href, width, height }] : [];
    }).sort((a, b) => a.width * a.height - b.width * b.height);
    const best = files.at(-1);
    if (!best) return null;
    return {
      file: best.url,
      picture: {
        id: item.nasa_id, source: 'nasa', title: tidy(item.title, 120), thumb: (files.find((file) => file.width >= 320) ?? best).url, width: best.width, height: best.height,
        author: tidy(item.photographer || item.secondary_creator || (item.center ? `NASA/${item.center}` : 'NASA'), 120),
        license: 'Public domain', mustCredit: true, page: `https://images.nasa.gov/details/${encodeURIComponent(item.nasa_id)}`,
      },
    };
  }),
  holds: (url) => url.hostname === 'images-assets.nasa.gov',
};

const LIBRARIES: Record<StockSource, Library> = { pexels, openverse, commons, nasa };

const bigEnough = ({ width, height }: StockPicture) => Math.min(width, height) >= MIN_SIDE;
function fits({ width, height }: StockPicture, shape?: Shape): boolean {
  const ratio = width / height;
  return !shape || (shape === 'tall' ? ratio <= 0.9 : shape === 'wide' ? ratio >= 1.1 : ratio > 0.8 && ratio < 1.25);
}

export interface StockOptions { urls: Record<StockSource, string>; pexelsKey: () => string | null; store: ReturnType<typeof createStore>; maxBytes: number }

export function createStock({ urls, pexelsKey, store, maxBytes }: StockOptions) {
  const answers = new Map<string, { at: number; found: Promise<Found[]> }>();
  /** When a library that asked for a pause may be asked again. */
  const resting = new Map<StockSource, number>();

  const isFile = (source: StockSource, address: string): boolean => {
    const url = plainHttps(address), base = urls[source];
    // A base without https is a stand-in on this computer, which also serves its own pictures.
    return url ? LIBRARIES[source].holds(url) : base.startsWith('http://') && address.startsWith(`${base}/`);
  };

  const ask = async (source: StockSource, route: string, signal?: AbortSignal): Promise<Found[]> => {
    const { name, read } = LIBRARIES[source], key = source === 'pexels' ? pexelsKey() : null;
    const busy = () => new Problem(429, `${name} is getting too many requests right now. Try again in a few minutes.`);
    if ((resting.get(source) ?? 0) > Date.now()) throw busy();
    const timeout = AbortSignal.timeout(TIMEOUT);
    try {
      // No redirects: the key must not travel to another address.
      const response = await fetch(urls[source] + route, { redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout, headers: { accept: 'application/json', 'user-agent': USER_AGENT, ...(key ? { authorization: key } : {}) } });
      if (response.ok) return read(JSON.parse(String(await bytesOf(response, 12e6, `${name} sent too much at once. Use more specific words.`))), urls[source]).filter(({ picture, file }) => isFile(source, file) && isFile(source, picture.thumb));
      await response.body?.cancel();
      if (response.status === 429) {
        const wait = Number(response.headers.get('retry-after')) || 60;
        resting.set(source, Date.now() + Math.min(3600, Math.max(15, wait)) * 1000);
        throw busy();
      }
      if (key && (response.status === 401 || response.status === 403)) throw new Problem(409, 'Pexels did not accept the API key. Check it in Settings.');
      if (response.status === 404) return [];
      throw new Problem(502, `${name} could not answer this search. Try again later.`);
    } catch (error) {
      if (error instanceof Problem) throw error;
      if (signal?.aborted) throw new Problem(499, 'The request was cancelled.');
      throw timeout.aborted ? new Problem(504, `${name} took too long to answer. Try again in a moment.`) : new Problem(502, `${name} could not be reached. Try again in a moment.`);
    }
  };

  /** One question per library and page for an hour. Failures are not kept. */
  const searchOne = (source: StockSource, q: string, page: number, shape?: Shape): Promise<Found[]> => {
    const route = LIBRARIES[source].search(q, page, shape);
    if (!route) return Promise.resolve([]);
    const name = source + route, known = answers.get(name);
    if (known && Date.now() - known.at < FRESH) return known.found;
    const entry = { at: Date.now(), found: ask(source, route) };
    answers.delete(name);
    answers.set(name, entry);
    entry.found.catch(() => { if (answers.get(name) === entry) answers.delete(name); });
    if (answers.size > KEEP) answers.delete(answers.keys().next().value!);
    return entry.found;
  };

  const shown = (picture: StockPicture): StockPicture => ({ ...picture, thumb: proxied(picture.thumb) });

  return {
    /** Whether the picture proxy may load this address. */
    isPicture: (address: string) => SOURCES.some((source) => isFile(source, address)),

    async search({ q, shape, page }: z.infer<typeof StockQuery>): Promise<{ pictures: StockPicture[]; notes: string[] }> {
      const words = q.replace(/\s+/g, ' ').toLowerCase(), sources = SOURCES.filter((source) => source !== 'pexels' || pexelsKey());
      const results = await Promise.allSettled(sources.map((source) => searchOne(source, words, page, shape)));
      const notes: string[] = [], rows: StockPicture[][] = [];
      for (const result of results) {
        if (result.status === 'fulfilled') rows.push(result.value.map(({ picture }) => picture).filter((picture) => bigEnough(picture) && fits(picture, shape)));
        else if (result.reason instanceof Problem) notes.push(result.reason.message);
        else throw result.reason;
      }
      const pictures: StockPicture[] = [];
      for (let i = 0; i < Math.max(0, ...rows.map((row) => row.length)); i++) for (const row of rows) if (row[i]) pictures.push(shown(row[i]));
      return { pictures, notes };
    },

    /** The browser names a picture. Where it is, and whether it may be used, is asked from the library again. */
    async bring({ source, id }: z.infer<typeof StockImport>, signal: AbortSignal): Promise<Asset> {
      const { name, id: pattern, find } = LIBRARIES[source];
      if (!pattern.test(id)) throw new Problem(400, `That is not a picture id from ${name}.`);
      if (source === 'pexels' && !pexelsKey()) throw new Problem(409, 'Pexels needs an API key. Add a free one in Settings.');
      const found = (await ask(source, find(id), signal)).find(({ picture }) => picture.id === id);
      if (!found || !bigEnough(found.picture)) throw new Problem(404, `This picture is not available from ${name} any more, or its licence does not allow this use. Choose another one.`);
      const limit = Math.min(MAX_BYTES, maxBytes);
      const response = await fetchAllowed(found.file, (address) => isFile(source, address), AbortSignal.any([signal, AbortSignal.timeout(90_000)])).catch((error) => {
        throw error instanceof Problem ? error : new Problem(502, `The picture could not be downloaded from ${name}. Try again, or choose another one.`);
      });
      const usable = response.ok && /^image\/(jpe?g|png|webp)\b/i.test(response.headers.get('content-type') ?? '');
      if (!usable || !response.body) {
        await response.body?.cancel();
        throw new Problem(response.status === 429 ? 429 : 502, response.status === 429 ? `${name} is getting too many requests right now. Try again in a few minutes.` : `${name} did not send a picture. Try again, or choose another one.`);
      }
      const asset = await store.ingest(response.body, { name: found.picture.title, origin: 'upload', recipe: { stock: shown(found.picture) }, hint: found.picture }, limit, Number(response.headers.get('content-length') ?? 0)).catch((error) => {
        throw error instanceof Problem ? error : new Problem(502, `The download from ${name} was cut off. Try again.`);
      });
      if (asset.kind === 'image') return asset;
      await store.remove(asset.id);
      throw new Problem(415, `${name} did not send a picture. Choose another one.`);
    },
  };
}
