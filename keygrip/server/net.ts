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
export function plainHttps(address: string): URL | null {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(timer); reject(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
