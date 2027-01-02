/**
 * Free pictures and clips from public libraries: one search across all of them, and the file behind a result. It runs in a browser
 * and on a server alike. The caller brings `getJson`, because only a browser or a server knows how it may reach other sites.
 */
import type { StockPicture, StockSource } from '../types.ts';
import { commons } from './commons.ts';
import { at, LONGEST, MIN_SIDE, plainHttps, SHORTEST, text, type Found, type GetJson, type Kind, type Library, type Shape } from './common.ts';
import { nasa } from './nasa.ts';
import { openverse } from './openverse.ts';
import { pexels } from './pexels.ts';

export { MAX_BYTES, tidy } from './common.ts';
export type { GetJson, Kind, Shape } from './common.ts';

export const LIBRARIES: Record<StockSource, Library> = { pexels, openverse, commons, nasa };
export const SOURCES = Object.keys(LIBRARIES) as StockSource[];
/** Libraries whose files a web page may read. NASA's image server does not allow it, so NASA needs the Keygrip server. */
export const OPEN_SOURCES = SOURCES.filter((source) => LIBRARIES[source].open);

/** What went wrong, as a sentence for people and a number for programs. */
export class StockError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const TIMEOUT = 8000, FRESH = 60 * 60_000, KEEP = 400;
/** Answers of the last hour, and when a library that asked for a pause may be asked again. */
export interface Memory { answers: Map<string, { at: number; body: Promise<unknown> }>; resting: Map<StockSource, number> }
export const newMemory = (): Memory => ({ answers: new Map(), resting: new Map() });
const ours = newMemory();

export interface StockOptions {
  pexelsKey?: string | null;
  signal?: AbortSignal;
  /** Which libraries to ask. Pexels is left out when there is no key. The default suits a web page. */
  sources?: StockSource[];
  /** Other addresses for the libraries, for tests. */
  urls?: Partial<Record<StockSource, string>>;
  memory?: Memory;
}
export interface StockSearch { q: string; shape?: Shape; page?: number; kind?: Kind }

const baseOf = (source: StockSource, { urls }: StockOptions) => urls?.[source] ?? LIBRARIES[source].url;
/** Whether an address belongs to a library. Everything else in its answers is ignored. */
export function isStockFile(source: StockSource, address: string, options: StockOptions = {}): boolean {
  const url = plainHttps(address), base = baseOf(source, options);
  // A base without https is a stand-in on this computer, which also serves its own files.
  return url ? LIBRARIES[source].holds(url) : base.startsWith('http://') && address.startsWith(`${base}/`);
}

const usable = ({ kind, width, height, duration = 0 }: StockPicture) => Math.min(width, height) >= MIN_SIDE[kind] && (kind === 'image' || (duration >= SHORTEST && duration <= LONGEST));
function fits({ width, height }: StockPicture, shape?: Shape): boolean {
  const ratio = width / height;
  return !shape || (shape === 'tall' ? ratio <= 0.9 : shape === 'wide' ? ratio >= 1.1 : ratio > 0.8 && ratio < 1.25);
}

/** One question to one library. Every failure becomes a sentence that names the library. */
async function ask(source: StockSource, address: string, getJson: GetJson, options: StockOptions): Promise<unknown> {
  const { name } = LIBRARIES[source], { resting } = options.memory ?? ours, key = source === 'pexels' ? options.pexelsKey : null;
  const busy = () => new StockError(429, `${name} is getting too many requests right now. Try again in a few minutes.`);
  if ((resting.get(source) ?? 0) > Date.now()) throw busy();
  const timeout = AbortSignal.timeout(TIMEOUT), signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const body = await getJson(address, { signal, ...(key ? { headers: { authorization: key } } : {}) }), refusal = text(at(body, 'error', 'code'));
    // Wikimedia reports trouble inside an answer that looks fine from outside.
    if (refusal) throw Object.assign(new Error(refusal), { status: /limit|lag|busy|throttl/i.test(refusal) ? 429 : 502 });
    return body;
  } catch (error) {
    if (options.signal?.aborted) throw new StockError(499, 'The request was cancelled.');
    if (error instanceof StockError) throw error;
    const { status, retryAfter } = error as { status?: number; retryAfter?: number };
    if (status === 429) { resting.set(source, Date.now() + Math.min(3600, Math.max(15, retryAfter || 60)) * 1000); throw busy(); }
    if (key && (status === 401 || status === 403)) throw new StockError(409, 'Pexels did not accept the API key. Check it in Settings.');
    if (status === 404) return null;
    if (timeout.aborted) throw new StockError(504, `${name} took too long to answer. Try again in a moment.`);
    throw new StockError(502, status ? `${name} could not answer this search. Try again later.` : `${name} could not be reached. Try again in a moment.`);
  }
}

/** The same question is asked once an hour. It runs to its end even when nobody waits any more, so that the next person has it. */
function remembered(source: StockSource, address: string, getJson: GetJson, options: StockOptions): Promise<unknown> {
  const { answers } = options.memory ?? ours, known = answers.get(address);
  if (known && Date.now() - known.at < FRESH) return known.body;
  const answer = { at: Date.now(), body: ask(source, address, getJson, { ...options, signal: undefined }) };
  answers.delete(address);
  answers.set(address, answer);
  answer.body.catch(() => { if (answers.get(address) === answer) answers.delete(address); });
  if (answers.size > KEEP) answers.delete(answers.keys().next().value!);
  return answer.body;
}

async function searchOne(source: StockSource, { q, page = 1, kind = 'image', shape }: StockSearch, getJson: GetJson, options: StockOptions): Promise<StockPicture[]> {
  const { search, read, complete } = LIBRARIES[source], base = baseOf(source, options), route = search(q, { page, kind, shape });
  if (!route) return [];
  const mine = ({ picture, files }: Found) => isStockFile(source, files[0], options) && isStockFile(source, picture.thumb, options);
  let found = read(await remembered(source, base + route, getJson, options), kind, base).filter(mine);
  // One clip whose details are missing is left out. It does not spoil the page.
  if (complete && kind === 'video') found = (await Promise.all(found.map((one) => complete(one, (url) => remembered(source, url, getJson, options), 'details').catch(() => null)))).filter((one) => one !== null);
  return found.map(({ picture }) => picture).filter((picture) => usable(picture) && fits(picture, shape));
}

/** Searches all libraries at once and mixes their results, best first. `notes` says which of them could not help, and why. */
export async function searchStock(search: StockSearch, getJson: GetJson, options: StockOptions = {}): Promise<{ pictures: StockPicture[]; notes: string[] }> {
  const q = search.q.replace(/\s+/g, ' ').trim().toLowerCase(), kind = search.kind ?? 'image';
  if (!q) return { pictures: [], notes: [] };
  const sources = (options.sources ?? OPEN_SOURCES).filter((source) => LIBRARIES[source].kinds.includes(kind) && (source !== 'pexels' || options.pexelsKey));
  const work = Promise.allSettled(sources.map((source) => searchOne(source, { ...search, q }, getJson, options)));
  const results = await (options.signal ? Promise.race([work, new Promise<never>((_, reject) => {
    const stop = () => reject(options.signal!.reason);
    if (options.signal!.aborted) stop(); else options.signal!.addEventListener('abort', stop, { once: true });
  })]) : work);

  const notes: string[] = [], rows: StockPicture[][] = [], pictures: StockPicture[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') rows.push(result.value);
    else if (result.reason instanceof StockError) notes.push(result.reason.message);
    else throw result.reason;
  }
  for (let i = 0; i < Math.max(0, ...rows.map((row) => row.length)); i++) for (const row of rows) if (row[i]) pictures.push(row[i]);
  return { pictures, notes };
}

/** Looks a result up again and says where its file is. Only the library decides that, and whether it may still be used. */
export async function fileFor({ source, id, kind = 'image' }: { source: StockSource; id: string; kind?: Kind }, getJson: GetJson, options: StockOptions = {}): Promise<{ url: string; picture: StockPicture; /** Smaller versions, for when the first one is too large. */ others: string[] }> {
  const library = LIBRARIES[source], what = kind === 'video' ? 'clip' : 'picture';
  if (!library?.kinds.includes(kind) || !library.id.test(id)) throw new StockError(400, `That is not a ${what} id from ${library?.name ?? 'a library'}.`);
  if (source === 'pexels' && !options.pexelsKey) throw new StockError(409, 'Pexels needs an API key. Add a free one in Settings.');
  const base = baseOf(source, options), get = (url: string) => ask(source, url, getJson, options);
  let found = library.read(await get(base + library.find(id, kind)), kind, base).find(({ picture, files }) => picture.id === id && isStockFile(source, files[0], options)) ?? null;
  if (found && library.complete) found = await library.complete(found, get, 'files');
  const files = found?.files.filter((file) => isStockFile(source, file, options)) ?? [];
  if (!found || !files.length || !usable(found.picture)) throw new StockError(404, `This ${what} is not available from ${library.name} any more, or its licence does not allow this use. Choose another one.`);
  return { url: files[0], picture: found.picture, others: files.slice(1) };
}
