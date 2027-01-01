/** Model thumbnails and stock pictures live on other servers, which a cross-origin isolated page may not load. This fetches them, and only them. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sniff } from './media.ts';
import { bytesOf, fetchAllowed, plainHttps } from './net.ts';
import { Problem } from './problem.ts';

const MAX_BYTES = 12 * 1024 * 1024;

export function isThumbHost(address: string): boolean {
  const url = plainHttps(address);
  if (!url) return false;
  const host = url.hostname;
  if (host === 'fal.media' || host.endsWith('.fal.media') || host === 'fal.ai') return true;
  return host === 'storage.googleapis.com' && /^\/(falserverless|fal_cdn)\//.test(url.pathname);
}

export const proxied = (address: string) => `/api/thumb?url=${encodeURIComponent(address)}`;
export const thumbUrl = (address: string | null | undefined): string | null => (address && isThumbHost(address) ? proxied(address) : null);

export function createThumbs(dir: string, allowed: (address: string) => boolean) {
  const loading = new Map<string, Promise<Buffer>>();

  const download = async (address: string): Promise<Buffer> => {
    const response = await fetchAllowed(address, allowed, AbortSignal.timeout(20_000)).catch((error) => {
      throw error instanceof Problem ? error : new Problem(502, 'The preview picture could not be loaded.');
    });
    if (!response.ok || !response.body) throw new Problem(502, 'The preview picture could not be loaded.');
    return bytesOf(response, MAX_BYTES, 'The preview picture is too large.');
  };

  return async (address: string): Promise<{ bytes: Buffer; mime: string }> => {
    if (!allowed(address)) throw new Problem(403, 'Only preview pictures from fal.ai and the stock libraries can be loaded here.');
    const file = path.join(dir, createHash('sha256').update(address).digest('hex'));
    let bytes: Buffer | null = await readFile(file).catch(() => null);
    if (!bytes) {
      const work = loading.get(file) ?? download(address).finally(() => loading.delete(file));
      loading.set(file, work);
      bytes = await work;
      // Checked by content, not by the header, and before anything is kept.
      if (sniff(bytes)?.kind !== 'image') throw new Problem(415, 'The preview address does not hold a picture.');
      await mkdir(dir, { recursive: true });
      const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
      await writeFile(temp, bytes).then(() => rename(temp, file)).catch(() => {});
    }
    const type = sniff(bytes);
    if (type?.kind !== 'image') throw new Problem(415, 'The preview address does not hold a picture.');
    return { bytes, mime: type.mime };
  };
}
