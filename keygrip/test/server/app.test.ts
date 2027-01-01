import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request as rawRequest } from 'node:http';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Asset } from '../../src/engine/types.ts';
import { parseRange } from '../../server/files.ts';
import { sniff } from '../../server/media.ts';
import { isThumbHost } from '../../server/thumbs.ts';
import { cleanUp, hasFfmpeg, PNG, start, video } from './helpers.ts';

type Server = Awaited<ReturnType<typeof start>>;
let server: Server;
afterEach(async () => { await (server as Server | undefined)?.stop(); server = undefined as unknown as Server; });
afterAll(cleanUp);

/** fetch() tidies paths and will not fake a Host header, which is exactly what has to be tested. */
const raw = (url: string, target: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; text: string }>((done, fail) => {
  const { hostname, port } = new URL(url);
  rawRequest({ hostname, port, path: target, method, headers }, (r) => { let text = ''; r.on('data', (d) => { text += d; }).on('end', () => done({ status: r.statusCode!, text })); }).on('error', fail).end();
});

describe('library', () => {
  it('stores a picture, reads its real size and keeps its recipe', async () => {
    server = await start();
    const meta = encodeURIComponent(JSON.stringify({ width: 9999, height: 9999, duration: 4, recipe: { move: 'push' } }));
    const response = await server.upload(PNG, { 'x-name': encodeURIComponent('Zażółć 🎬.png'), 'x-origin': 'render', 'x-meta': meta, 'content-type': 'image/png' });
    expect(response.status).toBe(201);
    const asset = await response.json() as Asset;
    expect(asset).toMatchObject({ kind: 'image', name: 'Zażółć 🎬', mime: 'image/png', width: 3, height: 2, duration: 0, bytes: PNG.length, origin: 'render', recipe: { move: 'push' }, url: `/media/${asset.id}` });
    expect(await (await server.call(`/api/assets/${asset.id}`)).json()).toEqual(asset);
    expect(readdirSync(path.join(server.data, 'tmp'))).toEqual([]);
  });

  it('pages newest first without gaps, filters, renames and deletes', async () => {
    server = await start();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.unshift(((await (await server.upload(PNG, { 'x-name': `p${i}` })).json()) as Asset).id);
    type Page = { assets: Asset[]; more: boolean };
    const get = async (q: string) => await (await server.call(`/api/assets?${q}`)).json() as Page;
    const one = await get('limit=2'), two = await get(`limit=2&before=${one.assets[1].id}`), three = await get(`limit=2&before=${two.assets[1].createdAt}`);
    expect([...one.assets, ...two.assets, ...three.assets].map((a) => a.id)).toEqual(ids);
    expect([one.more, two.more, three.more]).toEqual([true, true, false]);
    expect((await get('kind=video')).assets).toEqual([]);

    expect(await (await server.json('PATCH', `/api/assets/${ids[0]}`, { name: 'Hero shot' })).json()).toMatchObject({ name: 'Hero shot' });
    expect((await server.json('PATCH', `/api/assets/${ids[0]}`, { name: '  ' })).status).toBe(400);
    expect((await server.call(`/api/assets/${ids[0]}`, { method: 'DELETE' })).status).toBe(204);
    expect((await server.call(`/media/${ids[0]}`)).status).toBe(404);
    expect((await server.call(`/api/assets/${ids[0]}`, { method: 'DELETE' })).status).toBe(404);
    expect(readdirSync(path.join(server.data, 'media'))).toHaveLength(4);
  });

  it('serves byte ranges, validators and downloads', async () => {
    server = await start();
    const { id } = await (await server.upload(PNG, { 'x-name': encodeURIComponent('a"b\\c.png') })).json() as Asset;
    const get = (headers: Record<string, string> = {}, query = '') => server.call(`/media/${id}${query}`, { headers });
    const whole = await get();
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    expect(whole.headers.get('cache-control')).toContain('immutable');
    expect(whole.headers.get('x-content-type-options')).toBe('nosniff');
    expect(whole.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(PNG);

    const part = await get({ range: 'bytes=4-7' });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 4-7/${PNG.length}`);
    expect(Buffer.from(await part.arrayBuffer())).toEqual(PNG.subarray(4, 8));
    const outside = await get({ range: 'bytes=9999-' });
    expect([outside.status, outside.headers.get('content-range')]).toEqual([416, `bytes */${PNG.length}`]);
    expect((await get({ 'if-none-match': whole.headers.get('etag')! })).status).toBe(304);
    const disposition = (await get({}, '?download=1')).headers.get('content-disposition')!;
    expect(disposition).toMatch(/^attachment; filename="[^"]+\.png"; filename\*=UTF-8''[\w.%-]+$/);
    const head = await server.call(`/media/${id}`, { method: 'HEAD' });
    expect([head.status, head.headers.get('content-length')]).toEqual([200, String(PNG.length)]);
  });

  it('judges files by their content, not their name or type', async () => {
    server = await start();
    const page = Buffer.from(`<html><script>alert(1)</script>${' '.repeat(500)}</html>`);
    for (const bytes of [page, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Buffer.from('....matroska')])]) {
      const response = await server.upload(bytes, { 'content-type': 'image/png', 'x-name': 'photo.png' });
      expect(response.status).toBe(415);
      expect((await response.json() as { error: string }).error).toMatch(/not supported/);
    }
    expect((await server.upload(Buffer.alloc(0))).status).toBe(400);
    expect(readdirSync(path.join(server.data, 'media'))).toEqual([]);
    expect(readdirSync(path.join(server.data, 'tmp'))).toEqual([]);
  });

  it('never lets a name become a path', async () => {
    server = await start();
    const { id, name } = await (await server.upload(PNG, { 'x-name': encodeURIComponent('../../../etc/passwd\u0000.png') })).json() as Asset;
    expect(name).toBe('passwd');
    expect(readdirSync(path.join(server.data, 'media'))).toEqual([`${id}.png`]);
    writeFileSync(path.join(server.data, 'secret.txt'), 'top secret');
    mkdirSync(path.join(server.data, 'dist'));
    writeFileSync(path.join(server.data, 'dist', 'index.html'), '<title>Keygrip</title>');
    for (const target of ['/media/../keygrip.db', '/media/..%2fkeygrip.db', '/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%00', '/assets/../../secret.txt']) {
      const { status, text } = await raw(server.url, target);
      expect(text, target).not.toContain('top secret');
      expect(text, target).not.toContain('SQLite format');
      expect(status, target).not.toBe(500);
    }
  });

  it('stops at the size limit, announced or not', async () => {
    server = await start({ env: { KEYGRIP_MAX_UPLOAD_MB: '1' } });
    const big = Buffer.concat([PNG, Buffer.alloc(1_200_000)]);
    expect((await server.upload(big)).status).toBe(413);
    const stream = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < 20; i++) c.enqueue(new Uint8Array(i ? Buffer.alloc(100_000) : PNG)); c.close(); } });
    expect((await server.call('/api/assets', { method: 'POST', body: stream, duplex: 'half' } as RequestInit)).status).toBe(413);
    expect(readdirSync(path.join(server.data, 'tmp'))).toEqual([]);
  });

  it.skipIf(!hasFfmpeg)('reads videos and converts them to H.264 once', async () => {
    const webm = video('a.webm', '-c:v', 'libvpx-vp9', '-b:v', '200k'), mp4 = video('b.mp4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');
    server = await start();
    const source = await (await server.upload(webm)).json() as Asset;
    expect(source).toMatchObject({ kind: 'video', mime: 'video/webm', width: 64, height: 48 });
    expect(source.duration).toBeGreaterThan(0.4);
    const response = await server.call(`/api/assets/${source.id}/h264`, { method: 'POST' });
    expect(response.status).toBe(201);
    const made = await response.json() as Asset;
    expect(made).toMatchObject({ mime: 'video/mp4', width: 64, height: 48 });
    expect(made.id).not.toBe(source.id);
    const already = await (await server.upload(mp4)).json() as Asset;
    expect((await (await server.call(`/api/assets/${already.id}/h264`, { method: 'POST' })).json() as Asset).id).toBe(already.id);
  });

  it.skipIf(!hasFfmpeg)('works without ffmpeg, except for converting', async () => {
    const webm = video('a.webm', '-c:v', 'libvpx-vp9', '-b:v', '200k'), mp4 = video('b.mp4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');
    server = await start({ tools: { ffmpeg: null, ffprobe: null } });
    expect(await (await server.upload(mp4)).json()).toMatchObject({ width: 64, height: 48, duration: 0.5 });
    const source = await (await server.upload(webm, { 'x-meta': encodeURIComponent('{"width":64,"height":48,"duration":0.5}') })).json() as Asset;
    expect(source).toMatchObject({ width: 64, height: 48, duration: 0.5 });
    const response = await server.call(`/api/assets/${source.id}/h264`, { method: 'POST' });
    expect(response.status).toBe(501);
    expect((await response.json() as { error: string }).error).toMatch(/ffmpeg/);
  });
});

describe('projects', () => {
  it('saves, lists, replaces and deletes', async () => {
    server = await start();
    expect(await (await server.json('PUT', '/api/projects/p-1', { name: 'Spring film', data: { shots: [1] } })).json()).toMatchObject({ id: 'p-1', name: 'Spring film', data: { shots: [1] } });
    await server.json('PUT', '/api/projects/p-1', { name: 'Autumn film', data: { shots: [] } });
    expect((await (await server.call('/api/projects')).json() as { projects: unknown[] }).projects).toHaveLength(1);
    expect(await (await server.call('/api/projects/p-1')).json()).toMatchObject({ name: 'Autumn film', data: { shots: [] } });
    expect((await server.json('PUT', '/api/projects/a%2Fb', { name: 'x', data: 1 })).status).toBe(400);
    expect((await server.call('/api/projects/p-1', { method: 'DELETE' })).status).toBe(204);
    expect((await server.call('/api/projects/p-1')).status).toBe(404);
  });
});

describe('who may come in', () => {
  it('blocks requests other websites make the browser send', async () => {
    server = await start();
    const evil: Record<string, string>[] = [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site', origin: 'http://localhost:3000' }, { origin: 'http://127.0.0.1:1' }];
    for (const headers of evil) {
      for (const [method, route] of [['POST', '/api/assets'], ['POST', '/api/generate'], ['PUT', '/api/keys'], ['POST', '/api/login'], ['DELETE', '/api/jobs/x']]) {
        expect((await raw(server.url, route, headers, method)).status, `${method} ${route} ${JSON.stringify(headers)}`).toBe(403);
      }
    }
    expect((await server.json('PUT', '/api/projects/a', { name: 'a', data: 1 }, { origin: server.url })).status).toBe(200);
    expect((await server.json('PUT', '/api/projects/a', { name: 'a', data: 1 }, { 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });

  it('does not answer to a public name pointed at this computer', async () => {
    server = await start({ env: { KEYGRIP_ALLOWED_HOSTS: 'studio.example.com' } });
    expect((await raw(server.url, '/api/status', { host: 'evil.example:8787' })).status).toBe(403);
    for (const host of ['localhost:8787', '192.168.1.20:8787', '[::1]:8787', 'studio.local', 'nas', 'studio.example.com']) expect((await raw(server.url, '/api/status', { host })).status, host).toBe(200);
  });

  it('asks for the password everywhere, and slows down guessing', async () => {
    server = await start({ env: { KEYGRIP_PASSWORD: 'open sesame', ANTHROPIC_API_KEY: 'sk-ant-not-real-0000' } });
    expect(await (await server.call('/api/status')).json()).toMatchObject({ locked: true, claude: false });
    for (const route of ['/api/assets', '/api/keys', '/api/jobs', '/api/events', '/api/models', '/api/projects', '/api/thumb?url=x', '/api/stock?q=sea', '/api/speech/voices', '/media/abc']) expect((await server.call(route)).status, route).toBe(401);
    expect((await server.upload(PNG)).status).toBe(401);

    const response = await server.json('POST', '/api/login', { password: 'open sesame' });
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toContain('sesame');
    const signedIn = { headers: { cookie: cookie.split(';')[0] } };
    expect(await (await server.call('/api/status', signedIn)).json()).toMatchObject({ locked: false, claude: true });
    expect((await server.call('/api/assets', signedIn)).status).toBe(200);
    expect((await server.call('/api/assets', { headers: { cookie: 'keygrip=guess' } })).status).toBe(401);

    for (let i = 0; i < 5; i++) expect((await server.json('POST', '/api/login', { password: `guess ${i}` })).status).toBe(401);
    const blocked = await server.json('POST', '/api/login', { password: 'open sesame' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    await server.stop();
    server = await start({ data: server.data, env: { KEYGRIP_PASSWORD: 'changed' } });
    expect((await server.call('/api/assets', signedIn)).status).toBe(401);
  });
});

describe('keys', () => {
  it('are stored privately and never shown', async () => {
    server = await start();
    const secret = 'fal-id-123:very-secret-value-WXYZ';
    const answer = await (await server.json('PUT', '/api/keys', { fal: ` ${secret}\n` })).text();
    const none = { set: false, source: null, hint: '' };
    expect(JSON.parse(answer)).toEqual({ fal: { set: true, source: 'saved', hint: 'WXYZ' }, claude: none, elevenlabs: none, pexels: none });
    const file = path.join(server.data, 'keys.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, 'utf8')).toContain(secret);
    for (const route of ['/api/keys', '/api/status', '/api/jobs']) expect(await (await server.call(route)).text()).not.toContain('very-secret');
    expect((await server.json('PUT', '/api/keys', { fal: 'two words' })).status).toBe(400);
    expect(await (await server.json('PUT', '/api/keys', { fal: null })).json()).toMatchObject({ fal: { set: false, source: null } });
    await server.json('PUT', '/api/keys', { elevenlabs: 'eleven-secret-value-1111', pexels: 'pexels-secret-value-2222' });
    expect(await (await server.call('/api/status')).json()).toMatchObject({ fal: false, claude: false, elevenlabs: true, pexels: true });
    expect(await (await server.call('/api/keys')).json()).toMatchObject({ elevenlabs: { set: true, source: 'saved', hint: '1111' }, pexels: { set: true, source: 'saved', hint: '2222' } });
  });

  it('from the environment win', async () => {
    server = await start({ env: { FAL_KEY: 'from-the-environment-1111' } });
    expect(await (await server.json('PUT', '/api/keys', { fal: 'saved-by-the-user-2222' })).json()).toMatchObject({ fal: { set: true, source: 'env', hint: '1111' } });
  });
});

describe('preview pictures', () => {
  it('come from fal and nowhere else', async () => {
    for (const ok of ['https://v3b.fal.media/files/a.jpg', 'https://fal.media/a.jpg', 'https://storage.googleapis.com/falserverless/a.png', 'https://fal.ai/a.png']) expect(isThumbHost(ok), ok).toBe(true);
    const bad = ['http://fal.media/a.jpg', 'https://evilfal.media/a.jpg', 'https://fal.media.evil.example/a.jpg', 'https://fal.media@evil.example/a.jpg', 'https://user:x@fal.media/a.jpg', 'https://fal.media:8443/a.jpg',
      'https://storage.googleapis.com/other/a.png', 'https://storage.googleapis.com/falserverless/../other/a.png', 'https://storage.googleapis.com/falserverlessx/a.png', 'http://169.254.169.254/latest', 'file:///etc/passwd', '//fal.media/a', ''];
    for (const url of bad) expect(isThumbHost(url), url).toBe(false);
    server = await start();
    for (const url of bad) expect((await server.call(`/api/thumb?url=${encodeURIComponent(url)}`)).status, url).toBe(403);
  });
});

describe('the web app', () => {
  it('is served isolated, compressed and with a strict policy', async () => {
    server = await start();
    expect(await (await server.call('/')).text()).toMatch(/npm run build/);
    const dist = path.join(server.data, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<title>Keygrip</title>');
    writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log(1);'.repeat(200));
    for (const route of ['/', '/projects/p-1']) {
      const page = await server.call(route);
      expect(await page.text()).toContain('<title>Keygrip</title>');
      expect(page.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(page.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
      expect(page.headers.get('cache-control')).toBe('no-cache');
      const csp = page.headers.get('content-security-policy')!;
      expect(csp).toContain(`script-src 'self' 'wasm-unsafe-eval' blob:`);
      expect(csp).toContain(`worker-src 'self' blob:`);
    }
    const script = await server.call('/assets/app-abc123.js', { headers: { 'accept-encoding': 'br' } });
    expect(script.headers.get('content-encoding')).toBe('br');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect(await script.text()).toBe('console.log(1);'.repeat(200));
    expect((await server.call('/assets/missing.js')).status).toBe(404);
    const unknown = await server.call('/api/unknown');
    expect([unknown.status, unknown.headers.get('content-type')]).toEqual([404, 'application/json']);
  });
});

describe('small parts', () => {
  it('parseRange', () => {
    expect(parseRange('bytes=0-', 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange('bytes=2-400', 10)).toEqual({ start: 2, end: 9 });
    for (const whole of [null, 'bytes=', 'bytes=-', 'bytes=5-2', 'bytes=0-1,4-5', 'lines=1-2']) expect(parseRange(whole, 10)).toBeNull();
    for (const bad of ['bytes=10-', 'bytes=-0']) expect(parseRange(bad, 10)).toBe('bad');
  });
  it('sniff', () => {
    const box = (brands: string) => Buffer.concat([Buffer.from([0, 0, 0, 8 + brands.length]), Buffer.from(`ftyp${brands}`)]);
    expect(sniff(box('isom\0\0\0\0isomavc1'))?.ext).toBe('mp4');
    expect(sniff(box('qt  \0\0\0\0qt  '))?.ext).toBe('mov');
    expect(sniff(box('avif\0\0\0\0mif1'))?.ext).toBe('avif');
    expect(sniff(box('heic\0\0\0\0mif1'))).toBeNull();
    expect(sniff(box('M4A \0\0\0\0isom'))).toBeNull();
    expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    expect(sniff(Buffer.from('RIFF....WEBPVP8 '))?.ext).toBe('webp');
    expect(sniff(Buffer.from('RIFF....WAVEfmt '))).toBeNull();
    expect(sniff(Buffer.alloc(0))).toBeNull();
  });
});
