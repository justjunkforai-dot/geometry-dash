import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Asset, Job } from '../../src/engine/types.ts';
import { cleanUp, fakeFal, KEY, PNG, start, type FakeFal } from './helpers.ts';

type Server = Awaited<ReturnType<typeof start>>;
let fal: FakeFal, server: Server;
beforeEach(async () => { fal = await fakeFal(); server = await start({ fal }); });
afterEach(async () => { await server.stop(); await fal.close(); });
afterAll(cleanUp);

const picture = { model: 'google/nano-banana-3', task: 'text-to-image', prompt: 'A lighthouse at dusk, waves breaking over the rocks below it' };
const generate = async (request: object): Promise<Job> => {
  const response = await server.json('POST', '/api/generate', request);
  expect(response.status, await response.clone().text()).toBe(202);
  return await response.json() as Job;
};
const refusal = async (request: object) => { const r = await server.json('POST', '/api/generate', request); return [r.status, (await r.json() as { error: string }).error] as const; };

describe('a generation', () => {
  it('goes through the queue and lands in the library', async () => {
    const seen: string[] = [];
    fal.polls = 4;
    const stream = (await server.call('/api/events')).body!.pipeThrough(new TextDecoderStream()).getReader();
    void (async () => { for (;;) { const { done, value } = await stream.read(); if (done) return; seen.push(value); } })().catch(() => {});

    const first = await generate({ ...picture, seed: 5, aspect: '16:9' });
    expect(first).toMatchObject({ status: 'queued', modelName: 'Nano Banana 3', assets: [], error: null, finishedAt: null });
    const job = await server.until(first.id);
    expect(job).toMatchObject({ status: 'done', error: null, position: null });
    expect(job.finishedAt).toBeGreaterThanOrEqual(job.createdAt);
    expect(job.assets[0]).toMatchObject({ kind: 'image', origin: 'generated', width: 3, height: 2, name: 'A lighthouse at dusk, waves breaking over the rocks below it', recipe: { ...picture, seed: 5, aspect: '16:9' } });
    expect(Buffer.from(await (await server.call(job.assets[0].url)).arrayBuffer())).toEqual(PNG);
    expect(fal.requests[0].input).toMatchObject({ prompt: picture.prompt, seed: 5, aspect_ratio: '16:9' });

    const events = seen.join('').split('\n\n').filter((e) => e.startsWith('event: job\n')).map((e) => JSON.parse(e.split('data: ')[1]) as Job);
    expect(events.map((e) => e.status)).toEqual(expect.arrayContaining(['queued', 'running', 'saving', 'done']));
    expect(events.some((e) => e.position === 3)).toBe(true);
    expect(events.some((e) => e.log.includes('4/10'))).toBe(true);
    expect((await (await server.call('/api/jobs')).json() as { jobs: Job[] }).jobs.map((j) => j.id)).toEqual([job.id]);
    await stream.cancel();
  });

  it('sends the key to fal only, never with a result, an upload or an event', async () => {
    const source = await (await server.upload(PNG)).json() as Asset;
    const job = await server.until((await generate({ model: 'kling/v4/image-to-video', task: 'image-to-video', prompt: 'Push in', image: source.id })).id);
    expect(job.status).toBe('done');
    expect(fal.requests[0].input.start_image_url ?? fal.requests[0].input.image_url).toBe(`${fal.url}/files/${source.id}.png`);
    expect(fal.files.get(`/files/${source.id}.png`)).toEqual(PNG);
    for (const call of fal.calls) {
      const keyed = /^\/(storage|google|kling)/.test(call.url);
      expect(call.auth, call.url).toBe(keyed ? `Key ${KEY}` : undefined);
    }
    for (const route of ['/api/jobs', '/api/keys', '/api/status', '/api/assets']) expect(await (await server.call(route)).text()).not.toContain('SECRET');
  });

  it('does not trust addresses outside the queue with the key', async () => {
    fal.statusOrigin = 'http://127.0.0.1:1';
    const job = await server.until((await generate(picture)).id);
    expect(job.status).toBe('done');
    expect(fal.calls.some((c) => c.url.startsWith('/google/nano-banana-3/requests/req-1/status'))).toBe(true);
  });

  it('asks several times when a model makes one at a time', async () => {
    const job = await server.until((await generate({ model: 'kling/v4/text-to-video', task: 'text-to-video', prompt: 'Waves', count: 3 })).id);
    expect(job.assets).toHaveLength(3);
    expect(job.assets.map((a) => a.name).sort()).toEqual(['Waves', 'Waves 2', 'Waves 3']);
    expect(fal.requests).toHaveLength(3);
  });

  it('keeps what worked when a part of it fails', async () => {
    fal.result = (r) => (r.id === 'req-2' ? { status: 422, body: { detail: [{ loc: ['body', 'prompt'], msg: 'The content could not be processed because it contained material flagged by a content checker.', type: 'content_policy_violation' }] } } : { body: { video: { url: `${fal.url}/files/out.png` } } });
    const job = await server.until((await generate({ model: 'kling/v4/text-to-video', task: 'text-to-video', prompt: 'Waves', count: 2 })).id);
    expect(job).toMatchObject({ status: 'done', error: expect.stringMatching(/^Only part of this worked\. .*safety filter/) });
    expect(job.assets).toHaveLength(1);
  });

  it('runs a limited number at once', async () => {
    await server.stop();
    server = await start({ fal, env: { KEYGRIP_CONCURRENCY: '1' } });
    fal.polls = 4;
    const jobs = [await generate(picture), await generate(picture), await generate(picture)];
    await server.until(jobs[0].id);
    expect(fal.requests.length).toBeLessThanOrEqual(2);
    for (const { id } of jobs) expect((await server.until(id)).status).toBe('done');
  });

  it('rides out a shaky connection', async () => {
    let hiccups = 3;
    fal.onStatus = () => (hiccups-- > 0 ? { status: 502, body: '<html>Bad gateway</html>' } : null);
    expect((await server.until((await generate(picture)).id)).status).toBe('done');
  });
});

describe('problems are explained', () => {
  it.each([
    ['a used-up balance', { status: 403, body: { detail: 'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.' } }, /balance is used up/],
    ['a rejected setting', { status: 422, body: { detail: [{ loc: ['body', 'aspect_ratio'], msg: 'Input should be 16:9 or 9:16', type: 'literal_error' }] } }, /Aspect ratio: Input should be 16:9 or 9:16/],
    ['a retired model', { status: 404, body: { detail: 'Application not found' } }, /retired/],
    ['an outage', { status: 500, body: 'oops' }, /fal\.ai's side/],
    ['a key quoted back', { status: 400, body: { detail: `Bad header Key ${KEY}` } }, /\[key\]/],
  ])('%s', async (_name, answer, expected) => {
    fal.onSubmit = () => answer;
    const job = await server.until((await generate(picture)).id);
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(expected);
    expect(job.error).not.toContain('SECRET');
    expect(fal.requests).toHaveLength(1);
  });

  it('a request that failed while running', async () => {
    fal.result = () => ({ status: 504, body: { detail: 'Generation timed out', error_type: 'generation_timeout' } });
    fal.onStatus = (r) => (++r.polls > 1 ? { body: { status: 'COMPLETED', error: 'timed out', error_type: 'generation_timeout' } } : null);
    expect(await server.until((await generate(picture)).id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/took too long/) });
  });

  it('a result that is not media, or not there', async () => {
    fal.result = () => ({ body: { images: [{ url: `${fal.url}/files/page.html` }] } });
    expect((await server.until((await generate(picture)).id)).error).toMatch(/not a picture or video/);
    fal.result = () => ({ body: { images: [] } });
    expect((await server.until((await generate(picture)).id)).error).toMatch(/without returning/);
    fal.result = () => ({ body: { images: [{ url: 'file:///etc/passwd' }] } });
    expect((await server.until((await generate(picture)).id)).status).toBe('failed');
    expect((await (await server.call('/api/assets')).json() as { assets: Asset[] }).assets).toEqual([]);
  });

  it('before anything is sent', async () => {
    const other = await (await server.upload(PNG)).json() as Asset;
    await server.call(`/api/assets/${other.id}`, { method: 'DELETE' });
    expect(await refusal({ ...picture, prompt: '' })).toEqual([400, expect.stringMatching(/prompt|describe/i)]);
    expect(await refusal({ model: 'kling/v4/image-to-video', task: 'image-to-video', prompt: 'x' })).toEqual([400, expect.stringMatching(/image/)]);
    expect(await refusal({ model: 'kling/v4/image-to-video', task: 'image-to-video', prompt: 'x', image: other.id })).toEqual([400, expect.stringMatching(/no longer in the library/)]);
    expect(await refusal({ ...picture, model: '../../etc' })).toEqual([400, expect.any(String)]);
    expect(await refusal({ ...picture, model: 'some/unknown-model' })).toEqual([404, expect.any(String)]);
    expect(await refusal({ ...picture, count: 50 })).toEqual([400, expect.stringMatching(/up to 8/)]);
    expect(fal.requests).toEqual([]);
  });

  it('a missing key', async () => {
    await server.stop();
    server = await start({ fal, env: { FAL_KEY: '' } });
    expect(await refusal(picture)).toEqual([409, expect.stringMatching(/fal\.ai key in Settings/)]);
  });
});

describe('cancel and delete', () => {
  it('cancels at fal and stops following', async () => {
    fal.polls = Infinity;
    const { id } = await generate(picture);
    await server.until(id, (j) => j.status === 'running');
    const response = await server.call(`/api/jobs/${id}/cancel`, { method: 'POST' });
    expect(await response.json()).toMatchObject({ status: 'cancelled', error: null });
    expect(fal.requests[0].cancelled).toBe(true);
    const polls = fal.requests[0].polls;
    await new Promise((next) => setTimeout(next, 120));
    expect(fal.requests[0].polls).toBe(polls);
  });

  it('cancels a job that is still waiting its turn without sending it', async () => {
    await server.stop();
    server = await start({ fal, env: { KEYGRIP_CONCURRENCY: '1' } });
    fal.polls = Infinity;
    const first = await generate(picture), second = await generate(picture);
    expect(await (await server.call(`/api/jobs/${second.id}/cancel`, { method: 'POST' })).json()).toMatchObject({ status: 'cancelled' });
    await server.call(`/api/jobs/${first.id}/cancel`, { method: 'POST' });
    expect(fal.requests).toHaveLength(1);
  });

  it('keeps a result that was finished before the cancel arrived', async () => {
    fal.polls = Infinity;
    const { id } = await generate(picture);
    await server.until(id, (j) => j.status === 'running');
    fal.polls = 1;
    await server.call(`/api/jobs/${id}/cancel`, { method: 'POST' });
    expect((await server.until(id)).assets).toHaveLength(1);
  });

  it('removes a running job, and leaves the library alone', async () => {
    const done = await server.until((await generate(picture)).id);
    fal.polls = Infinity;
    const { id } = await generate(picture);
    await server.until(id, (j) => j.status === 'running');
    for (const each of [id, done.id]) expect((await server.call(`/api/jobs/${each}`, { method: 'DELETE' })).status).toBe(204);
    expect(fal.requests[1].cancelled).toBe(true);
    expect((await server.call(`/api/jobs/${id}`)).status).toBe(404);
    expect((await server.call(done.assets[0].url)).status).toBe(200);
  });
});

describe('after a restart', () => {
  const restart = async (meanwhile: () => void = () => {}) => {
    await server.stop();
    meanwhile();
    server = await start({ fal, data: server.data });
  };

  it('continues a running request without paying twice', async () => {
    fal.polls = Infinity;
    const { id } = await generate(picture);
    await server.until(id, (j) => j.status === 'running');
    await restart(() => { fal.polls = 2; });
    const job = await server.until(id);
    expect(job).toMatchObject({ status: 'done', error: null });
    expect(job.assets).toHaveLength(1);
    expect(fal.requests).toHaveLength(1);
  });

  it('sends what was still waiting', async () => {
    await server.stop();
    server = await start({ fal, data: server.data, env: { KEYGRIP_CONCURRENCY: '1' } });
    fal.polls = Infinity;
    const first = await generate(picture), second = await generate(picture);
    await server.until(first.id, (j) => j.status === 'running');
    await restart(() => { fal.polls = 2; });
    for (const { id } of [first, second]) expect((await server.until(id)).status).toBe('done');
    expect(fal.requests).toHaveLength(2);
  });

  it('does not repeat a request when it cannot know whether it was sent', async () => {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const { id } = await server.until((await generate(picture)).id);
    await restart(() => {
      const db = new DatabaseSync(`${server.data}/keygrip.db`);
      const runs = JSON.stringify([{ count: 1, state: 'sending', ticket: null, saved: 0, error: null }]);
      db.prepare(`UPDATE jobs SET status = 'queued', assets = '[]', finished = NULL, runs = ? WHERE id = ?`).run(runs, id);
      db.close();
    });
    expect(await server.until(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/may or may not have been charged/) });
    expect(fal.requests).toHaveLength(1);
  });

  it('opens with the saved model list when fal is down', async () => {
    const models = async () => (await (await server.call('/api/models?task=text-to-image')).json() as { models: unknown[] }).models;
    const before = await models();
    expect(before.length).toBeGreaterThan(0);
    await server.stop();
    server = await start({ data: server.data, env: { FAL_API_URL: fal.url } });
    await fal.close();
    expect(await models()).toEqual(before);
    fal = await fakeFal();
  });
});
