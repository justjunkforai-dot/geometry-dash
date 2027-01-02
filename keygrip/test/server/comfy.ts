/** A stand-in for ComfyUI that speaks its real HTTP interface and its event socket. */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import path from 'node:path';
import { RECIPES } from '../../server/film/recipes.ts';
import { PNG } from './helpers.ts';

const body = async (request: IncomingMessage) => { const parts: Buffer[] = []; for await (const part of request) parts.push(part as Buffer); return Buffer.concat(parts); };
/** One short text message, as a server sends it. */
const frame = (text: string) => { const data = Buffer.from(text), head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]); return Buffer.concat([head, data]); };
export interface Prompt { id: string; client: string; graph: Record<string, { class_type: string; inputs: Record<string, unknown> }>; looks: number; stopped: boolean }

export async function fakeComfy(clip: Buffer, root: string) {
  const sockets = new Map<string, Duplex>(), prompts: Prompt[] = [], uploads: string[] = [];
  const comfy = {
    url: '', prompts, uploads, version: '0.50.0', card: 'cuda:0 NVIDIA GeForce RTX 5070 Ti : native', vram: 16 * 1024 ** 3, ram: 32 * 1024 ** 3,
    /** Every file of every model is there, until a test takes some away. */
    files: new Map<string, string[]>(), unknown: new Set<string>(), /** How many times a job is asked about until it is done. Infinity never ends. */ looks: 2,
    /** What goes wrong while filming. */ breaks: null as { exception_type: string; exception_message: string } | null, /** An answer in place of taking the job. */ refuses: null as { status: number; body: unknown } | null,
    async close() { for (const s of sockets.values()) s.destroy(); server.closeAllConnections(); await new Promise((done) => server.close(done)); },
  };
  for (const f of RECIPES.flatMap((r) => [...r.files('image'), ...r.files('text')])) { const list = comfy.files.get(f.folder) ?? []; if (!list.includes(f.name)) list.push(f.name); comfy.files.set(f.folder, list); mkdirSync(path.join(root, 'models', f.folder), { recursive: true }); }
  const tell = (p: Prompt, type: string, data: object) => sockets.get(p.client)?.write(frame(JSON.stringify({ type, data: { prompt_id: p.id, ...data } })));
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://fake'), at = url.pathname.replace(/^\/api/, ''), send = (status: number, data: unknown) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data)), raw = await body(request), json = () => JSON.parse(String(raw));
    if (at === '/system_stats') return send(200, { system: { os: 'win32', ram_total: comfy.ram, comfyui_version: comfy.version }, devices: [{ name: comfy.card, type: comfy.vram ? 'cuda' : 'cpu', index: 0, vram_total: comfy.vram }] });
    if (at === '/experiment/models') return send(200, [...comfy.files.keys()].map((name) => ({ name, folders: [path.join(root, 'models', name)] })));
    if (at.startsWith('/models/')) return send(200, comfy.files.get(at.slice(8)) ?? []);
    if (at.startsWith('/object_info/')) { const node = at.slice(13); return send(200, comfy.unknown.has(node) ? {} : { [node]: { input: {} } }); }
    if (at === '/upload/image') { const name = /filename="([^"]+)"/.exec(String(raw))![1]; uploads.push(name); return send(200, { name, subfolder: 'keygrip', type: 'input' }); }
    if (at === '/prompt') {
      if (comfy.refuses) return send(comfy.refuses.status, comfy.refuses.body);
      const { prompt, prompt_id, client_id } = json(); prompts.push({ id: prompt_id, client: client_id, graph: prompt, looks: 0, stopped: false }); return send(200, { prompt_id, number: prompts.length, node_errors: {} });
    }
    const p = prompts.find((one) => at.includes(one.id));
    if (at.startsWith('/history/')) {
      if (!p) return send(200, {}); p.looks++;
      if (p.looks < comfy.looks && !p.stopped) { tell(p, 'executing', { node: 'model' }); tell(p, 'progress', { node: 'first', value: 1, max: 2 }); return send(200, {}); }
      if (p.stopped) return send(200, { [p.id]: { outputs: {}, status: { status_str: 'error', completed: false, messages: [['execution_interrupted', {}]] } } });
      if (comfy.breaks) return send(200, { [p.id]: { outputs: {}, status: { status_str: 'error', completed: false, messages: [['execution_start', {}], ['execution_error', comfy.breaks]] } } });
      const still = p.graph.save.class_type === 'SaveImage';
      return send(200, { [p.id]: { outputs: { save: { images: [{ filename: still ? 'still_00001_.png' : 'clip_00001_.mp4', subfolder: 'keygrip', type: 'output' }], ...(still ? {} : { animated: [true] }) } }, status: { status_str: 'success', completed: true, messages: [] } } });
    }
    if (at === '/queue' && request.method === 'GET') return send(200, { queue_running: prompts.filter((one) => one.looks < comfy.looks).map((one) => [0, one.id]), queue_pending: [] });
    if (/^\/jobs\/.+\/cancel$/.test(at) && p) { p.stopped = true; return send(200, { cancelled: true }); }
    if (at === '/view') { const still = url.searchParams.get('filename')!.endsWith('.png'); return void response.writeHead(200, { 'content-type': still ? 'image/png' : 'video/mp4' }).end(still ? PNG : clip); }
    send(404, { error: 'not here' });
  });
  server.on('upgrade', (request, socket) => {
    const key = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`); socket.on('error', () => {});
    sockets.set(new URL(request.url!, 'http://fake').searchParams.get('clientId') ?? '', socket);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  comfy.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; return comfy;
}
export type FakeComfy = Awaited<ReturnType<typeof fakeComfy>>;
