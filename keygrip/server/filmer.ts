/** AI video and pictures for free on this computer's graphics card, through ComfyUI. */
import { randomInt, randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { tidy } from '../src/engine/stock/common.ts';
import type { GenerateRequest, ModelDetail, ModelSummary, Task } from '../src/engine/types.ts';
import type { DetailExtras } from './fal/schema.ts';
import { clipOf, cropOf, RECIPES, sizeOf, type ModelFile, type Recipe } from './film/recipes.ts';
import { callLocal, sleep } from './net.ts';
import { Problem } from './problem.ts';

/** Windows takes two seconds to say that nobody listens on a port. */
const LOOK = 3000, FRESH = 5000, STALE = 120_000, PATIENCE = 3 * 3600_000, ASPECTS = ['9:16', '4:5', '1:1', '4:3', '16:9'];
export const isFilmModel = (id: string) => id.startsWith('local-film/');
const way = (task: Task) => (task === 'image-to-video' ? 'image' : 'text');
const suits = (r: Recipe, task: Task) => (r.makes === 'picture' ? task === 'text-to-image' : task === 'text-to-video' || task === 'image-to-video');

const Stats = z.object({ system: z.object({ ram_total: z.number().catch(0), comfyui_version: z.string().catch('') }).loose(), devices: z.array(z.object({ name: z.string().catch(''), type: z.string().catch(''), vram_total: z.number().catch(0) })).catch([]) });
const Folders = z.array(z.object({ name: z.string(), folders: z.array(z.string()) }));
const History = z.record(z.string(), z.object({
  outputs: z.record(z.string(), z.record(z.string(), z.unknown())).catch({}),
  status: z.object({ status_str: z.string(), messages: z.array(z.tuple([z.string(), z.record(z.string(), z.unknown())])).catch([]) }).optional(),
}));
const Saved = z.object({ filename: z.string(), subfolder: z.string().catch(''), type: z.string().catch('output') });

export interface Found { url: string; version: string; card: string; vram: number; ram: number; /** What is in each model folder, as ComfyUI lists it. */ files: Map<string, string[]>; folders: Map<string, string[]>; /** Nodes this version does not know. */ unknown: Set<string> }
const NODES = [...new Set(RECIPES.flatMap((r) => r.nodes))], PLACES = [...new Set(RECIPES.flatMap((r) => [...r.files('text'), ...r.files('image')]).map((f) => f.folder))];
const last = (name: string) => name.replace(/^.*[\\/]/, '');

export function createFilmer(urls: string[]) {
  const read = async <T>(address: string, shape: z.ZodType<T>, signal: AbortSignal): Promise<T | null> => {
    const { status, text } = await callLocal(address, { signal });
    if (status !== 200) return null;
    try { return shape.parse(JSON.parse(text)); } catch { return null; }
  };
  const visit = async (url: string): Promise<Found | null> => {
    const signal = AbortSignal.timeout(LOOK), stats = await read(`${url}/api/system_stats`, Stats, signal);
    if (!stats?.system.comfyui_version) return null;
    const [folders, lists, nodes] = await Promise.all([
      read(`${url}/api/experiment/models`, Folders, signal).catch(() => null), Promise.all(PLACES.map(async (p) => [p, (await read(`${url}/api/models/${p}`, z.array(z.string()), signal)) ?? []] as const)),
      Promise.all(NODES.map(async (n) => ((await read(`${url}/api/object_info/${n}`, z.record(z.string(), z.unknown()), signal))?.[n] ? null : n))),
    ]);
    const card = stats.devices.find((d) => d.type !== 'cpu') ?? stats.devices[0];
    return { url, version: stats.system.comfyui_version, card: (card?.name ?? '').replace(/^cuda:\d+ /, '').replace(/ : .*$/, ''), vram: card && card.type !== 'cpu' ? card.vram_total : 0, ram: stats.system.ram_total, files: new Map(lists), folders: new Map((folders ?? []).map((f) => [f.name, f.folders])), unknown: new Set(nodes.filter((n) => n !== null)) };
  };
  let known: { at: number; found: Found | null } | null = null, looking: Promise<Found | null> | null = null;
  const find = (): Promise<Found | null> => {
    if (known && Date.now() - known.at < FRESH) return Promise.resolve(known.found);
    return (looking ??= (async () => {
      let busy = false;
      const answers = await Promise.all(urls.map((url) => visit(url).catch((error: Error) => { if (error.name === 'TimeoutError' && url === known?.found?.url) busy = true; return null; }))), first = answers.find((a) => a !== null);
      if (first) return first;
      // Loading a model of thirty gigabytes can keep it from answering. That does not mean it is gone.
      return busy && known?.found && Date.now() - known.at < STALE ? known.found : null;
    })().then((found) => { if (found !== known?.found || !found) known = { at: Date.now(), found }; return found; }).finally(() => { looking = null; }));
  };
  const nameIn = (found: Found, f: ModelFile) => found.files.get(f.folder)?.find((n) => last(n) === f.name) ?? null;
  const missing = (found: Found, r: Recipe, task: Task) => r.files(way(task)).filter((f) => !nameIn(found, f));
  const old = (found: Found, r: Recipe) => r.nodes.some((n) => found.unknown.has(n));
  const able = (found: Found | null, r: Recipe, task: Task) => !!found && suits(r, task) && !old(found, r) && !missing(found, r, task).length;
  const recipe = (id: string) => { const r = RECIPES.find((one) => one.id === id); if (!r) throw new Problem(404, 'Keygrip does not know this video model. Choose another one.'); return r; };
  const need = async (id: string, task: Task) => {
    const r = recipe(id), found = await find();
    if (!found) throw new Problem(409, 'ComfyUI is not running on this computer. Start it, then try again.');
    if (old(found, r)) throw new Problem(409, `This version of ComfyUI (${found.version}) is too old for ${r.name}. Update ComfyUI, start it again, then try once more.`);
    if (missing(found, r, task).length) throw new Problem(409, `${r.name} is not complete yet. Download its files in Generate first.`);
    return { r, found };
  };
  const summary = (r: Recipe, task: Task): ModelSummary => ({ id: r.id, name: r.name, task, description: `Free. Runs on this computer. ${r.about}`, thumbnail: null, date: '', maker: 'This computer' });

  const refused = (said: string, r: Recipe): Problem => {
    if (/paging file|DefaultCPUAllocator|os error 1455/i.test(said)) return new Problem(503, 'The computer ran out of memory while loading the model. Close other programs, or let Windows manage the size of the page file, then try again.');
    if (/out ?of ?memory|not enough memory|allocation on device/i.test(said)) return new Problem(503, `The graphics card ran out of memory with ${r.name}. Choose a smaller resolution${r.makes === 'video' ? ' or a shorter clip' : ''}, and close games and other programs that use the card.`);
    if (/safetensor|deserializing header|incomplete metadata|PytorchStreamReader/i.test(said)) return new Problem(502, `A file of ${r.name} is damaged. Delete it in the models folder of ComfyUI, then download it again in Generate.`);
    return new Problem(502, `ComfyUI could not make this ${r.makes === 'video' ? 'clip' : 'picture'}. It says: ${tidy(said, 240)}`);
  };
  const send = async (url: string, route: string, body: unknown, signal: AbortSignal) => { const { status, text } = await callLocal(url + route, { body, signal }); let data: unknown = null; try { data = JSON.parse(text); } catch { /* an error page */ } return { status, data, text }; };
  const upload = async (url: string, file: string, name: string, signal: AbortSignal): Promise<string> => {
    const form = new FormData(); form.set('image', await openAsBlob(file), name); form.set('subfolder', 'keygrip'); form.set('overwrite', 'true');
    const response = await fetch(`${url}/api/upload/image`, { method: 'POST', body: form, signal }), got = z.object({ name: z.string(), subfolder: z.string().catch('') }).safeParse(await response.json().catch(() => null));
    if (!response.ok || !got.success) throw new Problem(502, 'ComfyUI did not take the picture.');
    return got.data.subfolder ? `${got.data.subfolder}/${got.data.name}` : got.data.name;
  };
  const stop = async (url: string, id: string) => {
    const signal = AbortSignal.timeout(5000);
    try {
      if ((await send(url, `/api/jobs/${id}/cancel`, {}, signal)).status === 200) return;
      await send(url, '/api/queue', { delete: [id] }, signal); await send(url, '/api/interrupt', { prompt_id: id }, signal);
    } catch { /* it is gone, and the job with it */ }
  };

  /** Listens to how many steps are done. Without this everything works the same, only silently. */
  const listen = (url: string, client: string, id: string, r: Recipe, onProgress: (share: number, what: string) => void): (() => void) => {
    const total = Object.values(r.steps).reduce((a, b) => a + b, 0), done = new Map<string, number>();
    let socket: WebSocket | null = null;
    try { socket = new WebSocket(`${url.replace(/^http/, 'ws')}/ws?clientId=${client}`); } catch { return () => {}; }
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      let m: { type?: string; data?: Record<string, unknown> }; try { m = JSON.parse(event.data); } catch { return; }
      const d = m.data ?? {}; if (d.prompt_id !== id) return;
      if (m.type === 'progress' && typeof d.node === 'string' && d.node in r.steps && typeof d.value === 'number' && typeof d.max === 'number' && d.max > 0) { done.set(d.node, (d.value / d.max) * r.steps[d.node]); const share = [...done.values()].reduce((a, b) => a + b, 0) / total; onProgress(Math.min(1, share), 'filming'); }
      if (m.type === 'executing' && typeof d.node === 'string') { if (['images', 'smooth', 'video', 'save'].includes(d.node)) onProgress(1, 'finishing'); else if (!done.size) onProgress(0, d.node === 'fuller' ? 'describing' : 'loading'); }
    });
    socket.addEventListener('error', () => {});
    return () => socket.close();
  };

  return {
    find, missing, able, old,
    async models(task: Task, search = ''): Promise<ModelSummary[]> {
      const found = await find(), words = search.toLowerCase().split(/\s+/).filter(Boolean);
      return RECIPES.filter((r) => able(found, r, task)).map((r) => summary(r, task)).filter((m) => words.every((w) => `${m.name} ${m.id} ${m.maker}`.toLowerCase().includes(w)));
    },
    async detail(id: string): Promise<ModelDetail & DetailExtras> {
      const r = recipe(id);
      return {
        ...summary(r, r.makes === 'picture' ? 'text-to-image' : 'image-to-video'), accepts: { prompt: true, image: r.makes === 'video', endImage: r.endImage, references: false, negative: false, seed: true }, durations: r.durations, aspects: ASPECTS, resolutions: r.resolutions, hasAudio: r.sound,
        params: r.sound ? [{ name: 'fuller', label: 'Write my description out in detail', help: 'The model first turns a short description into a full one. Takes a little longer.', type: 'boolean', default: true }] : [],
        defaults: { ...(r.makes === 'video' ? { duration: '5' } : {}), aspect: '9:16', resolution: r.resolution, ...(r.sound ? { audio: true } : {}) }, needs: ['prompt'], maxReferences: 0,
      };
    },
    /** Reports a mistake now and not after minutes of work. */
    async check({ model, task, prompt, aspect, resolution, duration, image, endImage }: GenerateRequest): Promise<ModelSummary> {
      if (recipe(model).makes === 'picture' ? task !== 'text-to-image' : task !== 'text-to-video' && task !== 'image-to-video') throw new Problem(400, recipe(model).makes === 'picture' ? 'This model makes pictures from words.' : 'This model makes videos.');
      const now: Task = task === 'text-to-image' ? task : image ? 'image-to-video' : 'text-to-video', { r } = await need(model, now);
      if (!prompt.trim()) throw new Problem(400, r.makes === 'picture' ? 'Describe the picture first.' : 'Describe what happens first.');
      if (endImage && !image) throw new Problem(400, 'A last frame needs a first frame too.');
      if (endImage && !r.endImage) throw new Problem(400, `${r.name} does not take a last frame. Remove it, or choose Wan 2.2.`);
      if (aspect && !/^\d{1,2}:\d{1,2}$/.test(aspect)) throw new Problem(400, `This model works in ${ASPECTS.join(', ')}.`);
      if (resolution && !r.resolutions.includes(resolution)) throw new Problem(400, `This model works in ${r.resolutions.join(', ')}.`);
      if (duration && r.makes === 'video' && !r.durations.includes(duration)) throw new Problem(400, `This model makes clips of ${r.durations.join(', ')} seconds.`);
      return summary(r, now);
    },
    seed: () => randomInt(2 ** 31),

    async film(request: GenerateRequest, files: { image?: string; endImage?: string; size?: { width: number; height: number } }, onProgress: (share: number, what: string) => void, signal: AbortSignal): Promise<{ body: AsyncIterable<Uint8Array>; hint: { width: number; height: number; duration: number } }> {
      const { r, found } = await need(request.model, request.task === 'text-to-image' ? request.task : request.image ? 'image-to-video' : 'text-to-video'), { url } = found, id = randomUUID(), client = randomUUID(), limit = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]);
      let sent = false, quiet = () => {};
      try {
        const put = async (file: string | undefined) => (file ? upload(url, file, `${path.basename(file)}`, limit) : undefined), [image, endImage] = await Promise.all([put(files.image), put(files.endImage)]);
        const clip = { ...clipOf(r, request, `keygrip/${id.slice(0, 8)}`, request.seed ?? randomInt(2 ** 31), { image, endImage }), crop: files.size && request.focus ? cropOf(files.size, request.focus, request.aspect ?? '9:16') : undefined, fuller: r.sound && request.params?.fuller !== false };
        quiet = listen(url, client, id, r, onProgress);
        const { status, data, text } = await send(url, '/api/prompt', { prompt: r.graph(clip, (f) => nameIn(found, f) ?? f.name), prompt_id: id, client_id: client }, limit);
        const answer = z.object({ prompt_id: z.string().optional(), error: z.union([z.string(), z.object({ message: z.string(), details: z.string().catch('') })]).optional(), node_errors: z.record(z.string(), z.object({ errors: z.array(z.object({ message: z.string(), details: z.string().catch('') })) })).catch({}) }).safeParse(data);
        if (status !== 200 || !answer.success || !answer.data.prompt_id) {
          known = null;
          const first = answer.success ? Object.values(answer.data.node_errors)[0]?.errors[0] : null, error = answer.success ? answer.data.error : null;
          throw refused(first ? `${first.message}: ${first.details}` : typeof error === 'string' ? error : error ? `${error.message} ${error.details}` : text, r);
        }
        sent = true;
        const number = answer.data.prompt_id; let silent = 0;
        for (let round = 0; ; round++) {
          await sleep(round < 5 ? 400 : 1500, limit);
          let entry: z.infer<typeof History>[string] | undefined;
          try { entry = (await read(`${url}/api/history/${number}`, History, AbortSignal.any([limit, AbortSignal.timeout(30_000)])))?.[number]; silent = 0; } catch (error) {
            limit.throwIfAborted(); known = null;
            // It may be too busy to answer for a while, but a closed door is a closed door.
            if (++silent > (/ECONNREFUSED|ECONNRESET/.test(String((error as NodeJS.ErrnoException).code)) ? 3 : 20)) throw new Problem(503, 'ComfyUI stopped while it was filming. Start it again, then try once more. If it keeps stopping, choose a smaller resolution.');
            continue;
          }
          if (!entry) {
            if (round % 10 === 9) { const queue = await read(`${url}/api/queue`, z.object({ queue_running: z.array(z.array(z.unknown())), queue_pending: z.array(z.array(z.unknown())) }), AbortSignal.any([limit, AbortSignal.timeout(30_000)])).catch(() => null); if (queue && ![...queue.queue_running, ...queue.queue_pending].some((q) => q[1] === number) && !(await read(`${url}/api/history/${number}`, History, limit))?.[number]) throw new Problem(503, 'ComfyUI was started again while it was filming, so this clip is lost. Try once more.'); }
            continue;
          }
          const failed = entry.status?.messages.find(([name]) => name === 'execution_error')?.[1];
          if (failed) throw refused(`${String(failed.exception_type ?? '')} ${String(failed.exception_message ?? '')}`.trim(), r);
          if (entry.status && entry.status.status_str !== 'success') throw new Problem(499, 'The clip was stopped in ComfyUI.');
          const out = Object.values(entry.outputs).flatMap((o) => Object.values(o)).flatMap((v) => (Array.isArray(v) ? v : [])).flatMap((v) => { const s = Saved.safeParse(v); return s.success && (r.makes === 'picture' ? /\.(png|jpe?g|webp)$/i : /\.(mp4|webm|mov)$/i).test(s.data.filename) ? [s.data] : []; })[0];
          if (!out) throw new Problem(502, 'ComfyUI finished without a result. Look at its own window for the reason.');
          const response = await fetch(`${url}/api/view?${new URLSearchParams(out)}`, { signal: limit });
          if (!response.ok || !response.body) throw new Problem(502, 'The clip is ready in ComfyUI but could not be read.');
          sent = false;
          return { body: response.body, hint: { width: clip.width, height: clip.height, duration: clip.frames / clip.fps } };
        }
      } catch (error) {
        if (sent && limit.aborted) await stop(url, id);
        if (error instanceof Problem || signal.aborted) throw error;
        throw limit.aborted ? new Problem(504, 'The clip took more than three hours, so Keygrip stopped it. Choose a smaller resolution.') : new Problem(503, 'ComfyUI stopped answering. Start it again, then try once more.');
      } finally { quiet(); }
    },
    sizeOf: (id: string, aspect: string, resolution: string) => sizeOf(aspect, resolution, recipe(id).grid),
    /** Forgets what was found, so that new files are seen at once. */
    again: () => { known = null; },
    /** The folder for a file, when ComfyUI runs on this very computer. */
    async folderFor(f: ModelFile): Promise<string | null> {
      const found = await find(), list = found && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(found.url).hostname) ? [...(found.folders.get(f.folder) ?? [])] : [];
      // Some kinds have an old and a new name for their folder. The new one is where people look.
      list.sort((a, b) => Number(path.basename(b) === f.folder) - Number(path.basename(a) === f.folder));
      for (const folder of list) if (path.isAbsolute(folder) && !/[\\/]output[\\/]/.test(folder) && await stat(folder).then((s) => s.isDirectory(), () => false)) return folder;
      // A fresh installation has no folder yet for kinds of models it never held.
      for (const folder of list) if (path.isAbsolute(folder) && path.basename(folder) === f.folder && await stat(path.dirname(folder)).then((s) => s.isDirectory(), () => false)) return folder;
      return null;
    },
  };
}
export type Filmer = ReturnType<typeof createFilmer>;
