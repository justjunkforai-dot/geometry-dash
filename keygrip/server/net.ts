import { Problem } from './problem.ts';

/** Follows redirects by hand, so every address on the way has to pass `allowed`, not only the first. */
export async function fetchAllowed(address: string, allowed: (url: string) => boolean, signal: AbortSignal): Promise<Response> {
  let url = address;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(url)) throw new Problem(403, 'This address is not allowed.');
    const response = await fetch(url, { redirect: 'manual', signal });
    const next = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !next) return response;
    await response.body?.cancel();
    url = new URL(next, url).href;
  }
  throw new Problem(502, 'The address redirects too many times.');
}

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(timer); reject(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
