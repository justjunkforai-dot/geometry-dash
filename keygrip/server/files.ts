/** Sends files: byte ranges for video, and the built web app with compression and long caching. */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { Problem } from './problem.ts';

const compress = { br: promisify(brotliCompress), gzip: promisify(gzip) };

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8', wasm: 'application/wasm',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', ico: 'image/x-icon',
  woff2: 'font/woff2', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav',
};
const SQUEEZE = new Set(['html', 'js', 'mjs', 'css', 'json', 'webmanifest', 'svg', 'txt', 'wasm']);
const SQUEEZE_LIMIT = 40 * 1024 * 1024;

/** The one range a browser asks for, null for the whole file, or 'bad' when it lies outside it. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null | 'bad' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (match[1] && match[2] && Number(match[2]) < start) return null;
  return start >= size || (!match[1] && Number(match[2]) === 0) ? 'bad' : { start, end };
}

export async function sendFile(request: Request, file: string, extra: Record<string, string>): Promise<Response> {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Problem(404, 'This file is missing from the server.');
  const { size } = info, etag = `"${size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  const headers = new Headers({ 'Accept-Ranges': 'bytes', ETag: etag, ...extra });
  if (request.headers.get('if-none-match')?.split(/,\s*/).includes(etag)) return new Response(null, { status: 304, headers });

  const wants = request.headers.get('if-range');
  const range = parseRange(!wants || wants === etag ? request.headers.get('range') : null, size);
  if (range === 'bad') { headers.set('Content-Range', `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers.set('Content-Length', String(end - start + 1));
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  const body = request.method === 'HEAD' || size === 0 ? null : Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, { status: range ? 206 : 200, headers });
}

/** The built app. Small enough to keep the compressed copies in memory. */
export function createSite(dist: string) {
  const packed = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

  const squeeze = (file: string, version: string, encoding: 'br' | 'gzip') => {
    const key = `${encoding}:${file}:${version}`;
    const made = packed.get(key) ?? readFile(file).then((bytes) => (encoding === 'br'
      ? compress.br(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: bytes.length > 2_000_000 ? 5 : 9, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
      : compress.gzip(bytes))) as Promise<Uint8Array<ArrayBuffer>>;
    packed.set(key, made);
    made.catch(() => packed.delete(key));
    return made;
  };

  return async (request: Request, csp: string): Promise<Response> => {
    let wanted: string;
    try { wanted = decodeURIComponent(new URL(request.url).pathname); } catch { throw new Problem(400, 'This address is not valid.'); }
    let file = path.join(dist, path.normalize(`/${wanted}`));
    const inside = file.startsWith(dist + path.sep) && !wanted.includes('\0');
    const found = inside && (await stat(file).catch(() => null))?.isFile();
    if (!found) {
      if (path.extname(wanted) && !wanted.endsWith('.html')) throw new Problem(404, 'There is nothing at this address.');
      file = path.join(dist, 'index.html');
    }
    const info = await stat(file).catch(() => null);
    if (!info) {
      return new Response('Keygrip is running, but the web app has not been built yet.\n\nRun "npm run build" and reload this page, or use "npm run dev" and open http://localhost:5173.\n',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    const ext = path.extname(file).slice(1).toLowerCase(), page = ext === 'html';
    const hashed = path.relative(dist, file).startsWith(`assets${path.sep}`);
    const headers: Record<string, string> = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : page ? 'no-cache' : 'public, max-age=3600',
      ...(page ? { 'Content-Security-Policy': csp } : {}),
    };
    if (!SQUEEZE.has(ext) || info.size > SQUEEZE_LIMIT || request.headers.has('range')) return sendFile(request, file, headers);

    headers.Vary = 'Accept-Encoding';
    const accepts = request.headers.get('accept-encoding') ?? '';
    const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    if (!encoding) return sendFile(request, file, headers);
    const version = `${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}`, etag = `"${version}-${encoding}"`;
    Object.assign(headers, { ETag: etag, 'Content-Encoding': encoding });
    if (request.headers.get('if-none-match')?.split(/,\s*/).includes(etag)) return new Response(null, { status: 304, headers });
    const bytes = await squeeze(file, version, encoding);
    headers['Content-Length'] = String(bytes.length);
    return new Response(request.method === 'HEAD' ? null : bytes, { headers });
  };
}
