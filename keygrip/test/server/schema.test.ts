import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GenerateRequest, ModelSummary, Task } from '../../src/engine/types.ts';
import { buildInput, collectOutputs, describe as describeModel, splitCount, type OpenApi } from '../../server/fal/schema.ts';
import { inputOf, problems } from './validate.ts';

const folder = new URL('./fixtures/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.includes('__'));
const load = (id: string): OpenApi => JSON.parse(readFileSync(new URL(`${id.replaceAll('/', '__')}.json`, folder), 'utf8'));

const models = files.map((file) => {
  const id = file.slice(0, -5).replaceAll('__', '/'), doc = load(id);
  const task = doc.info['x-fal-metadata'].category as Task;
  const summary: ModelSummary = { id, name: id, task, description: '', thumbnail: null, date: '', maker: '' };
  return { id, doc, task, detail: describeModel(doc, summary) };
});
const model = (id: string) => models.find((m) => m.id === id)!;
const build = (id: string, request: Partial<GenerateRequest>, pictures = {}) => {
  const { doc, task } = model(id);
  return buildInput(doc, { model: id, task, prompt: 'A lighthouse at dusk', ...request }, pictures);
};
const picture = { image: 'https://fal.media/start.png' };

describe('the schema adapter on published schemas', () => {
  it('covers at least 14 real models across all tasks', () => {
    expect(models.length).toBeGreaterThanOrEqual(14);
    expect(new Set(models.map((m) => m.task)).size).toBe(4);
  });

  describe.each(models)('$id', ({ id, doc, task, detail }) => {
    const pictures = detail.accepts.image ? { image: 'https://fal.media/a.png', ...(detail.accepts.endImage ? { endImage: 'https://fal.media/b.png' } : {}), ...(detail.accepts.references ? { references: ['https://fal.media/c.png'] } : {}) } : {};
    const check = (request: Partial<GenerateRequest>, given: object = detail.accepts.image ? picture : {}) => {
      const body = buildInput(doc, { model: id, task, prompt: 'A lighthouse at dusk', ...request }, given);
      expect(problems(doc, inputOf(doc), body)).toEqual([]);
      return body;
    };

    it('describes something usable', () => {
      expect(detail.accepts.prompt).toBe(true);
      if (task.startsWith('image-')) expect(detail.accepts.image).toBe(true);
      if (task.endsWith('-video')) expect(detail.durations.length).toBeGreaterThan(0);
      if (task.endsWith('-image')) expect(detail.durations).toEqual([]);
      for (const d of detail.durations) expect(d).toMatch(/^(auto|\d+(\.\d+)?)$/);
      for (const p of detail.params) {
        expect(p.label).toMatch(/^[A-Z0-9]/);
        expect(p.help + p.label).not.toMatch(/\u2014/);
        if (p.type === 'enum') expect(p.options!.length).toBeGreaterThan(1);
      }
      expect(detail.params.map((p) => p.name).filter((n) => /safety|webhook|sync_mode|url/.test(n))).toEqual([]);
    });

    it('builds a valid body from the prompt alone', () => { check({}); });
    it('builds a valid body with every picture, a seed and sound', () => {
      const body = check({ negative: 'blur', seed: 7, audio: true }, pictures);
      for (const url of Object.values(pictures).flat()) expect(JSON.stringify(body)).toContain(url);
    });
    it('accepts every length, shape and size it offers', () => {
      for (const duration of detail.durations) check({ duration });
      for (const aspect of detail.aspects) for (const resolution of detail.resolutions.length ? detail.resolutions : [undefined]) check({ aspect, resolution });
      for (const resolution of detail.resolutions) check({ resolution });
    });
    it('accepts every extra control it offers', () => {
      for (const p of detail.params) {
        for (const value of p.options ?? (p.type === 'boolean' ? [true, false] : [p.min, p.max, p.default].filter((v) => v !== undefined))) check({ params: { [p.name]: value } });
      }
    });
    it('ignores what the model does not know', () => {
      expect(check({ duration: '999', aspect: '7:5000', resolution: 'huge', params: { nonsense: true } })).not.toHaveProperty('nonsense');
    });
  });

  it('writes lengths the way each model wants them', () => {
    expect(build('fal-ai/veo3.1/image-to-video', { duration: '8' }, picture).duration).toBe('8s');
    expect(build('minimax/h3-max/image-to-video', { duration: '6' }, picture).duration).toBe(6);
    const frames = build('fal-ai/wan/v2.2-a14b/image-to-video', { duration: '5' }, picture).num_frames as number;
    expect(frames).toBeGreaterThanOrEqual(80);
    expect(frames).toBeLessThanOrEqual(82);
  });

  it('puts the start picture first when a model takes one list of pictures', () => {
    const body = build('google/nano-banana-3/edit', {}, { image: 'https://fal.media/start.png', references: ['https://fal.media/r1.png', 'https://fal.media/r2.png'] });
    expect(body.image_urls).toEqual(['https://fal.media/start.png', 'https://fal.media/r1.png', 'https://fal.media/r2.png']);
  });

  it('says what is missing', () => {
    expect(() => build('kling/v4/image-to-video', {})).toThrow(/image/i);
    expect(() => build('google/nano-banana-3', { prompt: ' ' })).toThrow(/prompt|describe/i);
  });

  it('splits a count the model cannot make in one go', () => {
    expect(splitCount(model('kling/v4/text-to-video').doc, 'text-to-video', 3)).toEqual([1, 1, 1]);
    expect(splitCount(model('fal-ai/flux/dev').doc, 'text-to-image', 6)).toEqual([4, 2]);
  });
});

describe('collectOutputs', () => {
  const url = 'https://v3b.fal.media/files/x';
  it.each([
    ['one video', { video: { url: `${url}/a.mp4`, content_type: 'video/mp4' }, seed: 1 }, [`${url}/a.mp4`]],
    ['a list of videos', { videos: [{ url: `${url}/a.mp4` }, { url: `${url}/b.mp4` }] }, [`${url}/a.mp4`, `${url}/b.mp4`]],
    ['pictures with their size', { images: [{ url: `${url}/a.png`, width: 64, height: 32 }], prompt: 'https://not.media/' }, [`${url}/a.png`]],
    ['a picture listed twice', { image: { url: `${url}/a.png` }, images: [{ url: `${url}/a.png` }] }, [`${url}/a.png`]],
    ['a bare address', { video_url: `${url}/a.mp4` }, [`${url}/a.mp4`]],
    ['a nested answer', { output: { video: { url: `${url}/a.webm` } } }, [`${url}/a.webm`]],
    ['a video next to its thumbnail', { video: { url: `${url}/a.mp4` }, thumbnail: { url: `${url}/t.png` } }, [`${url}/a.mp4`]],
    ['nothing', { seed: 3, has_nsfw_concepts: [false] }, []],
    ['not even an object', null, []],
  ])('finds %s', (_name, answer, expected) => {
    expect(collectOutputs(answer).map((o) => o.url)).toEqual(expected);
  });
});
