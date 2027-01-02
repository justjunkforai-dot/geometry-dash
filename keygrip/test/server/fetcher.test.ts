import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilmStatus } from '../../src/engine/types.ts';
import { fakeComfy, type FakeComfy } from './comfy.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cleanUp, folder, start } from './helpers.ts';

/** The real list of files, each a few kilobytes long. */
const bytes = vi.hoisted(() => new Map<string, Buffer>());
vi.mock('../../server/film/recipes.ts', async (original) => {
  const real = await original<typeof import('../../server/film/recipes.ts')>(), small = new Map<string, object>();
  const make = <T extends { name: string }>(f: T): T => { if (!small.has(f.name)) { const b = randomBytes(40_000 + small.size * 1000); bytes.set(f.name, b); small.set(f.name, { ...f, bytes: b.length, sha256: createHash('sha256').update(b).digest('hex') }); } return small.get(f.name) as T; };
  return { ...real, RECIPES: real.RECIPES.map((r) => ({ ...r, files: (task: 'text' | 'image') => r.files(task).map(make) })) };
});

let root: string, comfy: FakeComfy, server: Awaited<ReturnType<typeof start>>, asked: { name: string; range?: string }[], answer: (name: string, request: IncomingMessage, response: ServerResponse) => boolean, source: { url: string; close: () => Promise<void> };
const LTX = 'local-film/ltx-2.3';
beforeEach(async () => {
  root = folder(); comfy = await fakeComfy(Buffer.alloc(0), root); for (const k of comfy.files.keys()) comfy.files.set(k, []); asked = []; answer = () => false;
  const http = createServer((request, response) => {
    const name = path.basename(new URL(request.url!, 'http://x').pathname), all = bytes.get(name), range = request.headers.range; asked.push({ name, range }); if (answer(name, request, response)) return; if (!all) return void response.writeHead(404).end();
    const from = Number(/bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0); response.writeHead(from ? 206 : 200).end(all.subarray(from));
  });
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done)); source = { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, async close() { http.closeAllConnections(); await new Promise((done) => http.close(done)); } };
  server = await start({ env: { KEYGRIP_COMFY_URL: comfy.url, HF_URL: source.url } });
});
afterEach(async () => { await server.stop(); await comfy.close(); await source.close(); });
afterAll(cleanUp);

const post = async (route: string, model = LTX) => { const r = await server.json('POST', route, { model }); return [r.status, await r.json() as FilmStatus & { error: string }] as const; };
const look = async () => (await (await server.call('/api/film')).json() as FilmStatus).models.find((m) => m.id === LTX)!;
const over = async () => { for (let i = 0; i < 1500; i++) { const m = await look(); if (!m.download || m.download.error) return m; await new Promise((r) => setTimeout(r, 10)); } throw new Error('The download does not end.'); };
const at = (f: { folder: string; name: string }) => path.join(root, 'models', f.folder, f.name);

describe('getting a video model', () => {
  it('puts every file where ComfyUI looks for it, and leaves nothing half done', async () => {
    const before = await look(); expect(before.ready).toEqual([]); expect(before.missing).toBe(before.bytes); expect(before.files[0].url).toMatch(new RegExp(`^${source.url}/.+/resolve/[0-9a-f]{40}/`));
    const [status, first] = await post('/api/film/download'); expect(status).toBe(202); expect(first.models[0].download).toMatchObject({ total: before.bytes, error: null }); expect((await over()).download).toBeNull();
    for (const f of before.files) { expect(readFileSync(at(f)).equals(bytes.get(f.name)!), f.name).toBe(true); expect(existsSync(`${at(f)}.part`)).toBe(false); } expect(asked.length).toBe(before.files.length);
  });
  it('goes on where it stopped', async () => {
    const f = (await look()).files[0], all = bytes.get(f.name)!; mkdirSync(path.dirname(at(f)), { recursive: true }); writeFileSync(`${at(f)}.part`, all.subarray(0, 12_345));
    const [, { models }] = await post('/api/film/download'); expect(models[0].download!.done).toBeGreaterThanOrEqual(12_345); await over(); expect(asked[0]).toEqual({ name: f.name, range: 'bytes=12345-' }); expect(readFileSync(at(f)).equals(all)).toBe(true);
  });
  it('carries on when the line breaks in the middle', async () => {
    const f = (await look()).files[0], all = bytes.get(f.name)!; let cut = 0; answer = (name, _, response) => { if (name !== f.name || cut++) return false; response.writeHead(200, { 'content-length': all.length }); response.write(all.subarray(0, 9000), () => setTimeout(() => response.destroy(), 30)); return true; };
    await post('/api/film/download'); expect((await over()).download).toBeNull(); expect(asked.filter((a) => a.name === f.name)[1].range).toBe('bytes=9000-'); expect(readFileSync(at(f)).equals(all)).toBe(true);
  }, 15_000);
  it('throws a damaged file away and gets it again, but only once', async () => {
    const f = (await look()).files[0]; let times = 0; answer = (name, _, response) => { if (name !== f.name) return false; times++; response.writeHead(200).end(Buffer.alloc(f.bytes)); return true; };
    await post('/api/film/download'); const m = await over(); expect(m.download!.error).toContain('damaged twice'); expect(times).toBe(2); expect(existsSync(at(f))).toBe(false); expect(existsSync(`${at(f)}.part`)).toBe(false);
    answer = () => false; await post('/api/film/download'); expect((await over()).download).toBeNull(); expect(existsSync(at(f))).toBe(true);
  });
  it('never follows a redirect to somebody else', async () => { answer = (_, __, response) => { response.writeHead(302, { location: 'http://169.254.169.254/latest' }).end(); return true; }; await post('/api/film/download'); expect((await over()).download!.error).toContain('does not know'); });
  it('stops when asked, and keeps what is there', async () => {
    const f = (await look()).files[0], all = bytes.get(f.name)!; answer = (name, _, response) => { if (name !== f.name) return false; response.writeHead(200, { 'content-length': all.length }); response.write(all.subarray(0, 20_000)); return true; };
    await post('/api/film/download'); for (let i = 0; i < 200 && (await look()).download!.done < 20_000; i++) await new Promise((r) => setTimeout(r, 10)); const [, { models }] = await post('/api/film/stop'); expect(models[0].download).toBeNull(); expect(readFileSync(`${at(f)}.part`).length).toBe(20_000);
  });
  it('needs ComfyUI to run, and a model it knows', async () => { expect((await post('/api/film/download', 'local-film/other'))[0]).toBe(404); const alone = await start({ env: { HF_URL: source.url } }); try { const r = await alone.json('POST', '/api/film/download', { model: LTX }); expect(r.status).toBe(409); } finally { await alone.stop(); } });
});
