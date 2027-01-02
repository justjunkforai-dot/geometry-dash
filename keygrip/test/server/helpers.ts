/** A Keygrip server on a temporary folder, next to a stand-in for fal that speaks the real queue protocol. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp, type AppOptions } from '../../server/app.ts';
import { loadConfig } from '../../server/config.ts';
import type { Job } from '../../src/engine/types.ts';

export const KEY = 'fal-key-id:0123456789abcdefSECRET';

const made: string[] = [];
export const folder = () => { const dir = mkdtempSync(path.join(tmpdir(), 'keygrip-test-')); made.push(dir); return dir; };
export const cleanUp = () => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); };

/** 3 x 2 pixels. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IeQDQQwwFgAghgRXR2hcXgAAAABJRU5ErkJggg==', 'base64');

/** Runs `handle` on a free port, as a stand-in for somebody else's service. */
export async function fakeService(handle: (request: IncomingMessage, url: URL, text: string) => { status?: number; headers?: Record<string, string>; body?: unknown }) {
  const server = createServer(async (request, response) => {
    const { status = 200, headers = {}, body: answer } = handle(request, new URL(request.url!, 'http://fake'), String(await body(request)));
    const raw = Buffer.isBuffer(answer);
    response.writeHead(status, { ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }).end(raw ? answer : JSON.stringify(answer ?? null));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, async close() { server.closeAllConnections(); await new Promise((done) => server.close(done)); } };
}

export const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
export function video(name: string, ...options: string[]): Buffer {
  const file = path.join(folder(), name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x48:d=0.5:r=12', ...options, file]);
  return readFileSync(file);
}

const body = async (request: IncomingMessage) => { const parts: Buffer[] = []; for await (const part of request) parts.push(part as Buffer); return Buffer.concat(parts); };

export interface FakeRequest { id: string; model: string; input: Record<string, unknown>; polls: number; cancelled: boolean }
type Answer = { status?: number; body?: unknown } | null;

export async function fakeFal() {
  const requests: FakeRequest[] = [], calls: { method: string; url: string; auth: string | undefined }[] = [];
  const files = new Map<string, Buffer>([['/files/out.png', PNG], ['/files/page.html', Buffer.from('<html>not media</html>')]]);
  const fixture = (id: string) => { try { return readFileSync(new URL(`./fixtures/${id.replaceAll('/', '__')}.json`, import.meta.url), 'utf8'); } catch { return 'null'; } };
  const fal = {
    requests, calls, files, url: '',
    /** How many status checks a request takes. Infinity never finishes. */
    polls: 2,
    /** Return an answer to replace the normal one. */
    onSubmit: (_request: FakeRequest): Answer => null,
    onStatus: (_request: FakeRequest): Answer => null,
    result: (_request: FakeRequest): Answer => ({ body: { images: [{ url: `${fal.url}/files/out.png`, width: 3, height: 2, content_type: 'image/png' }] } }),
    statusOrigin: null as string | null,
    async close() { server.closeAllConnections(); await new Promise((done) => server.close(done)); },
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url!, fal.url), auth = request.headers.authorization;
    calls.push({ method: request.method!, url: url.pathname + url.search, auth });
    const send = (status: number, data: unknown) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

    if (files.has(url.pathname)) return void response.writeHead(200).end(files.get(url.pathname));
    if (url.pathname === '/v1/models') {
      const task = url.searchParams.get('category');
      const ids: Record<string, string[]> = { 'text-to-image': ['google/nano-banana-3', 'fal-ai/flux/dev'], 'image-to-video': ['kling/v4/image-to-video'], 'text-to-video': ['kling/v4/text-to-video'], 'image-to-image': ['google/nano-banana-3/edit'] };
      return send(200, { models: (ids[task!] ?? []).map((id) => ({ endpoint_id: id, metadata: { display_name: '', category: task, status: 'active', date: '2026-12-01', description: '', kind: 'inference' } })), has_more: false, next_cursor: null });
    }
    if (url.pathname === '/api/openapi/queue/openapi.json') return void response.writeHead(200, { 'content-type': 'application/json' }).end(fixture(url.searchParams.get('endpoint_id')!));
    if (url.pathname.startsWith('/put/')) { files.set(url.pathname.replace('/put/', '/files/'), await body(request)); return send(200, {}); }

    if (auth !== `Key ${KEY}`) return send(401, { detail: 'invalid key credentials' });
    if (url.pathname === '/storage/upload/initiate') {
      const { file_name } = JSON.parse(String(await body(request)));
      return send(200, { upload_url: `${fal.url}/put/${file_name}`, file_url: `${fal.url}/files/${file_name}` });
    }
    const match = /^\/(.+)\/requests\/([\w-]+)(\/status|\/cancel)?$/.exec(url.pathname);
    if (!match) {
      const entry: FakeRequest = { id: `req-${requests.length + 1}`, model: url.pathname.slice(1), input: JSON.parse(String(await body(request))), polls: 0, cancelled: false };
      requests.push(entry);
      const refused = fal.onSubmit(entry);
      if (refused) return send(refused.status ?? 200, refused.body);
      const base = `${fal.statusOrigin ?? fal.url}/${entry.model.split('/').slice(0, 2).join('/')}/requests/${entry.id}`;
      return send(200, { request_id: entry.id, status_url: `${base}/status`, response_url: base, cancel_url: `${base}/cancel`, queue_position: 0 });
    }
    const entry = requests.find((r) => r.id === match[2]);
    if (!entry) return send(404, { detail: 'Not found' });
    if (match[3] === '/cancel') {
      if (entry.polls >= fal.polls) return send(400, { status: 'ALREADY_COMPLETED' });
      entry.cancelled = true;
      return send(202, { status: 'CANCELLATION_REQUESTED' });
    }
    if (match[3] === '/status') {
      const other = fal.onStatus(entry);
      if (other) return send(other.status ?? 200, other.body);
      entry.polls++;
      if (entry.polls >= fal.polls) return send(200, { status: 'COMPLETED', logs: [] });
      return send(200, entry.polls === 1 ? { status: 'IN_QUEUE', queue_position: 3 } : { status: 'IN_PROGRESS', logs: [{ message: 'Warming up\n 40%|####  | 4/10' }] });
    }
    const answer = fal.result(entry);
    return send(answer?.status ?? 200, answer?.body);
  };
  const server = createServer((request, response) => { handle(request, response).catch((error) => response.writeHead(500).end(String(error))); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  fal.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fal;
}
export type FakeFal = Awaited<ReturnType<typeof fakeFal>>;

interface Setup extends Partial<Omit<AppOptions, 'config' | 'env'>> { fal?: FakeFal; data?: string; env?: NodeJS.ProcessEnv }

/** A real HTTP server on a free port: cookies, ranges, streams and aborts only behave truthfully over a socket. */
export async function start({ fal, data = folder(), env = {}, ...options }: Setup = {}) {
  const nowhere = 'http://127.0.0.1:9';
  const all = { KEYGRIP_DATA: data, FAL_QUEUE_URL: fal?.url ?? nowhere, FAL_REST_URL: fal?.url ?? nowhere, FAL_API_URL: fal?.url ?? nowhere, FAL_SCHEMA_URL: fal?.url ?? nowhere,
    PEXELS_URL: nowhere, OPENVERSE_URL: nowhere, COMMONS_URL: nowhere, NASA_URL: nowhere, ELEVENLABS_URL: nowhere, KEYGRIP_WRITER_URL: nowhere, KEYGRIP_PAINTER_URL: nowhere, KEYGRIP_COMFY_URL: nowhere, HF_URL: nowhere, ...(fal ? { FAL_KEY: KEY } : {}), ...env };
  const config = { ...loadConfig(all), dist: path.join(data, 'dist'), poll: { first: 15, max: 40, deadline: 60_000 } };
  const app = createApp({ config, env: all, ...options });
  let port = 0;
  const server = await new Promise<ReturnType<typeof serve>>((done) => { const s = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, (info) => { port = info.port; setImmediate(() => done(s)); }); });
  if (fal) app.start();
  const url = `http://127.0.0.1:${port}`;
  const call = (route: string, init?: RequestInit) => fetch(url + route, init);
  const json = (method: string, route: string, value: unknown, headers: Record<string, string> = {}) => call(route, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) });
  const upload = (bytes: Uint8Array, headers: Record<string, string> = {}) => call('/api/assets', { method: 'POST', headers, body: new Uint8Array(bytes) });
  return {
    url, data, config, call, json, upload,
    async until(id: string, done: (job: Job) => boolean = (j) => ['done', 'failed', 'cancelled'].includes(j.status)): Promise<Job> {
      for (let i = 0; i < 1000; i++) {
        const job = await (await call(`/api/jobs/${id}`)).json() as Job;
        if (done(job)) return job;
        await new Promise((next) => setTimeout(next, 10));
      }
      throw new Error(`Job ${id} did not get there in time.`);
    },
    async stop() { await app.stop(); if ('closeAllConnections' in server) server.closeAllConnections(); await new Promise((done) => server.close(done)); },
  };
}
