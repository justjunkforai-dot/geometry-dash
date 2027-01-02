import { request as overHttp } from 'node:http';
import { request as overHttps } from 'node:https';
import { Problem } from './problem.ts';

/** Some picture archives refuse requests without a name. This one says what is asking and nothing about who. */
export const USER_AGENT = 'picture-search-client/1.0';

/** Follows redirects by hand, so every address on the way has to pass `allowed`, not only the first. */
export async function fetchAllowed(address: string, allowed: (url: string) => boolean, signal: AbortSignal): Promise<Response> {
  let url = address;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(url)) throw new Problem(403, 'This address is not allowed.');
    const response = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': USER_AGENT } });
    const next = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !next) return response;
    await response.body?.cancel();
    url = new URL(next, url).href;
  }
  throw new Problem(502, 'The address redirects too many times.');
}

/** Reads a whole answer, but never more than `max` bytes of it. */
export async function bytesOf(response: Response, max: number, tooLarge: string): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > max) throw new Problem(502, tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** https, the usual port, no sign-in details: what every outside address must be before its host is looked at. */
export { plainHttps } from '../src/engine/stock/common.ts';

export interface LocalCall { body?: unknown; key?: string | null; signal: AbortSignal; onText?: (part: string) => void; max?: number }
/**
 * For apps on this computer. They may think for many minutes before the first byte, and `fetch` gives up after five. Redirects are not
 * followed, and no proxy is asked. Resolves with the whole answer, or hands it to `onText` piece by piece and resolves with what an error said.
 */
export function callLocal(address: string, { body, key, signal, onText, max = 64 * 1024 * 1024 }: LocalCall): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body), url = new URL(address);
    const call = (url.protocol === 'https:' ? overHttps : overHttp)(url, {
      method: text === undefined ? 'GET' : 'POST', signal,
      headers: { accept: 'application/json', ...(text === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }), ...(key ? { authorization: `Bearer ${key}` } : {}) },
    }, (response) => {
      const status = response.statusCode ?? 0, live = onText && status < 400, parts: string[] = [];
      let size = 0;
      response.setEncoding('utf8').on('data', (part: string) => {
        size += part.length;
        if (size > max) call.destroy(new Problem(502, 'The answer was far too long.')); else if (live) onText(part); else parts.push(part);
      }).on('end', () => resolve({ status, text: parts.join('') })).on('error', reject);
    });
    call.on('error', (error) => reject(signal.aborted ? signal.reason : error));
    call.end(text);
  });
}

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(timer); reject(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
