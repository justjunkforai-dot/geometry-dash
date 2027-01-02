import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clipOf, cropOf, RECIPES, sizeOf } from '../../server/film/recipes.ts';
import type { Asset, FilmStatus, GenerateRequest, Job, ServerStatus } from '../../src/engine/types.ts';
import { fakeComfy, type FakeComfy } from './comfy.ts';
import { cleanUp, folder, hasFfmpeg, PNG, start, video } from './helpers.ts';

type Server = Awaited<ReturnType<typeof start>>;
const clip = hasFfmpeg ? video('clip.mp4', '-pix_fmt', 'yuv420p') : Buffer.alloc(0);
let comfy: FakeComfy, server: Server;
beforeEach(async () => { comfy = await fakeComfy(clip, folder()); server = await start({ env: { KEYGRIP_COMFY_URL: comfy.url } }); });
afterEach(async () => { await server.stop(); await comfy.close(); });
afterAll(cleanUp);

const words = { model: 'local-film/wan-2.2', task: 'text-to-video', prompt: 'A lion turns to dust in the wind' };
const ask = async (request: object) => { const r = await server.json('POST', '/api/generate', request); return [r.status, await r.json() as Job & { error: string }] as const; };
const run = async (request: object) => { const [status, job] = await ask(request); expect(status, JSON.stringify(job)).toBe(202); return server.until(job.id); };
const picture = async () => (await (await server.upload(PNG)).json() as Asset).id;

describe('the shape of a clip', () => {
  it('keeps the format and roughly the number of pixels', () => {
    expect(sizeOf('9:16', '480p', 16)).toEqual({ width: 480, height: 848 }); expect(sizeOf('9:16', '480p', 64)).toEqual({ width: 512, height: 896 }); expect(sizeOf('9:16', '720p', 64)).toEqual({ width: 704, height: 1280 }); expect(sizeOf('16:9', '1080p', 64)).toEqual({ width: 1920, height: 1088 });
    for (const r of RECIPES) for (const aspect of ['9:16', '4:5', '1:1', '16:9']) for (const resolution of r.resolutions) { const s = sizeOf(aspect, resolution, r.grid); expect(s.width % r.grid + s.height % r.grid).toBe(0); const [w, h] = aspect.split(':').map(Number); expect(Math.abs(s.width / s.height / (w / h) - 1)).toBeLessThan(0.05); }
  });
  it('has the number of frames that each model needs', () => { for (const r of RECIPES.filter((x) => x.makes === 'video')) for (const duration of r.durations) { const c = clipOf(r, { ...words, duration } as GenerateRequest, 'x', 1, {}); expect((c.frames - 1) % (r.sound ? 8 : 4)).toBe(0); expect(Math.abs(c.frames / c.fps - Number(duration))).toBeLessThan(0.2); } });
  it('is cut out of a picture around what matters', () => {
    expect(cropOf({ width: 1600, height: 900 }, { x: 0.9, y: 0.5 }, '9:16')).toEqual({ x: 1094, y: 0, width: 506, height: 900 }); expect(cropOf({ width: 1600, height: 900 }, { x: 0, y: 0 }, '9:16')).toMatchObject({ x: 0 }); expect(cropOf({ width: 900, height: 1600 }, { x: 0.5, y: 0.5 }, '9:16')).toEqual({ x: 0, y: 0, width: 900, height: 1600 });
    expect(cropOf({ width: 3, height: 2 }, { x: 0.5, y: 0.5 }, '9:16')).toBeUndefined();
  });
  it('points every connection at a part that exists', () => {
    for (const r of RECIPES) for (const image of r.makes === 'video' ? [undefined, 'keygrip/a.png'] : [undefined]) for (const sound of ['on', 'off']) for (const fuller of [true, false]) {
      const c = { ...clipOf(r, { ...words, audio: sound === 'on' } as GenerateRequest, 'keygrip/x', 7, { image }), fuller, crop: image ? { x: 0, y: 0, width: 90, height: 160 } : undefined }, g = r.graph(c, (f) => f.name);
      for (const [name, node] of Object.entries(g)) for (const [input, v] of Object.entries(node.inputs)) if (Array.isArray(v)) expect(g[String(v[0])], `${r.name} ${name}.${input}`).toBeDefined();
      expect(Object.values(g).filter((n) => n.class_type === 'LoadImage').length).toBe(image ? 1 : 0);
    }
  });
  it('comes from files that are pinned to one version with their checksum', () => { for (const r of RECIPES) for (const f of [...r.files('image'), ...r.files('text')]) { expect(f.commit).toMatch(/^[0-9a-f]{40}$/); expect(f.sha256).toMatch(/^[0-9a-f]{64}$/); expect(f.bytes).toBeGreaterThan(1e6); expect(f.name).toMatch(/\.safetensors$/); } });
});

describe('ComfyUI on this computer', () => {
  it('is described with its card, its memory and what it can do', async () => {
    const film = await (await server.call('/api/film')).json() as FilmStatus; expect(film).toMatchObject({ running: true, version: '0.50.0', card: 'NVIDIA GeForce RTX 5070 Ti', vram: 16 * 1024 ** 3, here: true }); expect(film.free).toBeGreaterThan(0);
    for (const m of film.models) expect(m).toMatchObject({ missing: 0, ready: m.makes === 'picture' ? ['text'] : ['image', 'text'], files: [], old: false, download: null });
    expect((await (await server.call('/api/status')).json() as ServerStatus).local).toEqual({ writer: null, painter: 'Z-Image Turbo', filmer: 'local-film/ltx-2.3' });
    const { models } = await (await server.call('/api/models?task=image-to-video')).json() as { models: { id: string }[] }; expect(models.map((m) => m.id)).toEqual(['local-film/ltx-2.3', 'local-film/wan-2.2']);
    expect(await (await server.call('/api/models/detail?id=local-film/wan-2.2')).json()).toMatchObject({ accepts: { image: true, endImage: true }, hasAudio: false, durations: ['3', '5'] });
  });
  it('can film pictures before the files for words alone are there', async () => {
    comfy.files.set('diffusion_models', comfy.files.get('diffusion_models')!.filter((n) => !/t2v/.test(n))); const wan = (await (await server.call('/api/film')).json() as FilmStatus).models[1]; expect(wan.ready).toEqual(['image']); expect(wan.files.length).toBeGreaterThan(0); expect(wan.files.every((f) => /t2v/.test(f.name))).toBe(true);
    const [status, { error }] = await ask(words); expect(status).toBe(409); expect(error).toContain('not complete');
  });
  it('says so when it is too old, or not there at all', async () => {
    comfy.unknown.add('FrameInterpolate'); expect((await (await server.call('/api/film')).json() as FilmStatus).models.map((m) => m.old)).toEqual([false, true, false]); expect((await ask(words))[1].error).toContain('too old');
    const alone = await start(); try { expect(await (await alone.call('/api/film')).json()).toMatchObject({ running: false, here: false }); const r = await alone.json('POST', '/api/generate', words); expect(r.status).toBe(409); expect((await r.json() as { error: string }).error).toContain('not running'); } finally { await alone.stop(); }
  });
});

describe('a picture made on this computer', () => {
  const still = { model: 'local-film/z-image-turbo', task: 'text-to-image', prompt: 'A lighthouse at dusk' };
  it('needs no key and lands in the library', async () => {
    const job = await run({ ...still, aspect: '9:16', seed: 3 }); expect(job).toMatchObject({ status: 'done', modelName: 'Z-Image Turbo' }); expect(job.assets[0]).toMatchObject({ kind: 'image', width: 3, height: 2, recipe: { task: 'text-to-image' } });
    const g = comfy.prompts[0].graph; expect(g.start.inputs).toMatchObject({ width: 768, height: 1360 }); expect(g.first.inputs).toMatchObject({ seed: 3, steps: 8, cfg: 1 });
  });
  it('is offered for pictures only', async () => {
    const list = async (task: string) => (await (await server.call(`/api/models?task=${task}`)).json() as { models: { id: string }[] }).models.map((m) => m.id); expect(await list('text-to-image')).toEqual([still.model]); expect(await list('text-to-video')).not.toContain(still.model); expect(await (await server.call(`/api/models/detail?id=${still.model}`)).json()).toMatchObject({ task: 'text-to-image', accepts: { image: false }, durations: [] });
    expect((await ask({ ...still, task: 'text-to-video' }))[1].error).toContain('makes pictures'); expect((await ask({ ...still, model: 'local-film/wan-2.2' }))[1].error).toContain('makes videos');
  });
  it('speaks of a picture when something goes wrong', async () => { comfy.breaks = { exception_type: 'ValueError', exception_message: 'x' }; expect((await run(still)).error).toContain('could not make this picture'); });
});

describe.skipIf(!hasFfmpeg)('a clip made on this computer', () => {
  it('is made from words without any key and lands in the library', async () => {
    const job = await run({ ...words, duration: '3', aspect: '9:16', seed: 11, for: { film: 'f', shot: 's', source: 'sample:lake' } }); expect(job).toMatchObject({ status: 'done', modelName: 'Wan 2.2', error: null, request: { for: { film: 'f', shot: 's' } } }); expect(job.assets[0]).toMatchObject({ kind: 'video', width: 64, height: 48, origin: 'generated' });
    const g = comfy.prompts[0].graph; expect(g.words.inputs.text).toBe(words.prompt); expect(g.start.inputs).toMatchObject({ width: 480, height: 848, length: 49 }); expect(g.first.inputs.noise_seed).toBe(11); expect(g.high.inputs.unet_name).toContain('t2v_high');
  });
  it('starts from a picture, cut around what matters', async () => {
    const image = await picture(), job = await run({ ...words, task: 'image-to-video', image, focus: { x: 0.9, y: 0.5 } }); expect(job.status).toBe('done'); expect(comfy.uploads).toEqual([expect.stringContaining('.png')]); const g = comfy.prompts[0].graph; expect(g.start.class_type).toBe('WanImageToVideo'); expect(g.high.inputs.unet_name).toContain('i2v_high');
    expect(Object.values(g).some((n) => n.class_type === 'LoadImage' && String(n.inputs.image).startsWith('keygrip/'))).toBe(true);
  });
  it('tells how far it is while it is made', async () => {
    comfy.looks = 6; const seen = new Set<string>(), [, job] = await ask(words); await server.until(job.id, (j) => { seen.add(j.log); return j.status === 'done' || j.status === 'failed'; }); expect([...seen].some((l) => /\d+%/.test(l)), [...seen].join()).toBe(true);
  });
  it('is made one at a time', async () => {
    comfy.looks = Infinity; const [, a] = await ask(words), [, b] = await ask(words); await server.until(a.id, (j) => j.status === 'running' && comfy.prompts.length === 1); await new Promise((r) => setTimeout(r, 120)); expect((await (await server.call(`/api/jobs/${b.id}`)).json() as Job).status).toBe('queued'); expect(comfy.prompts.length).toBe(1);
    await server.call(`/api/jobs/${b.id}/cancel`, { method: 'POST' }); await server.call(`/api/jobs/${a.id}/cancel`, { method: 'POST' }); expect((await server.until(a.id)).status).toBe('cancelled'); for (let i = 0; i < 100 && !comfy.prompts[0].stopped; i++) await new Promise((r) => setTimeout(r, 10)); expect(comfy.prompts[0].stopped).toBe(true);
  });
  it.each([
    [{ exception_type: 'torch.OutOfMemoryError', exception_message: 'Allocation on device 0 would exceed allowed memory.' }, 'graphics card ran out of memory'],
    [{ exception_type: 'RuntimeError', exception_message: '[enforce fail] DefaultCPUAllocator: not enough memory: you tried to allocate 123 bytes.' }, 'The computer ran out of memory'],
    [{ exception_type: 'OSError', exception_message: 'The paging file is too small for this operation to complete. (os error 1455)' }, 'page file'],
    [{ exception_type: 'safetensors_rust.SafetensorError', exception_message: 'Error while deserializing header: header too small' }, 'damaged'],
    [{ exception_type: 'ValueError', exception_message: 'strange things' }, 'It says: ValueError strange things'],
  ])('explains what went wrong: %o', async (breaks, said) => { comfy.breaks = breaks; const job = await run(words); expect(job.status).toBe('failed'); expect(job.error).toContain(said); });
  it('passes on why ComfyUI refused the work', async () => { comfy.refuses = { status: 400, body: { error: { type: 'x', message: 'Prompt outputs failed validation', details: '' }, node_errors: { start: { errors: [{ type: 'v', message: 'Value not in list', details: 'unet_name' }] } } } }; expect((await run(words)).error).toContain('Value not in list: unet_name'); });
  it.each([[{ ...words, prompt: ' ' }, 'Describe'], [{ ...words, duration: '9' }, '3, 5 seconds'], [{ ...words, resolution: '4k' }, '480p, 720p'], [{ ...words, endImage: 'x' }, ''], [{ ...words, model: 'local-film/other' }, 'does not know']])('refuses at once what cannot work', async (request, said) => { const [status, { error }] = await ask(request); expect(status).toBeGreaterThanOrEqual(400); expect(status).toBeLessThan(500); expect(error).toContain(said); expect(comfy.prompts.length).toBe(0); });
});
