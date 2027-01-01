import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { curate, type RawModel } from '../../server/fal/catalogue.ts';

/** The real list as published on 1 January 2027, with shortened descriptions. */
const raw = JSON.parse(readFileSync(new URL('./fixtures/catalogue.json', import.meta.url), 'utf8')) as Record<'image-to-video' | 'text-to-image', RawModel[]>;
const now = Date.parse('2027-01-01T12:00:00Z');
const model = (endpoint_id: string, date: string, extra: Partial<RawModel> = {}): RawModel => ({ endpoint_id, metadata: { display_name: '', date, status: 'active' }, ...extra });

describe('curate', () => {
  it('opens with the newest main edition of each known family', () => {
    const { models, featured } = curate(raw['image-to-video'], 'image-to-video', '', now);
    const first = models.slice(0, featured).map((m) => m.id);
    expect(first.slice(0, 6)).toEqual(['kling/v4/image-to-video', 'bytedance/seedance-2.6/image-to-video', 'fal-ai/veo3.1/image-to-video', 'alibaba/wan-3.0/image-to-video', 'minimax/h3-max/image-to-video', 'google/gemini-omni-flash/v1.2/image-to-video']);
    expect(first.filter((id) => /turbo|lite|\/us\/|preview|draft/.test(id))).toEqual([]);
    expect(new Set(models.map((m) => m.id)).size).toBe(models.length);
  });

  it('leads with picture models for pictures', () => {
    const { models } = curate(raw['text-to-image'], 'text-to-image', '', now);
    expect(models.slice(0, 5).map((m) => m.maker)).toEqual(['Google', 'OpenAI', 'Black Forest Labs', 'ByteDance', 'Ideogram']);
  });

  it('leaves out models that do another job', () => {
    for (const query of ['', 'video']) {
      const ids = curate(raw['image-to-video'], 'image-to-video', query, now).models.map((m) => m.id);
      expect(ids.filter((id) => /lipsync|lip-sync|avatar|upscal|ffmpeg|background|segment|depth|trainer/.test(id))).toEqual([]);
    }
  });

  it('shows reference models only to those who search for them', () => {
    const ids = (q: string) => curate(raw['image-to-video'], 'image-to-video', q, now).models.map((m) => m.id);
    expect(ids('').filter((id) => id.includes('reference-to-video'))).toEqual([]);
    expect(ids('seedance reference')).toContain('bytedance/seedance-2.6/reference-to-video');
  });

  it('names models so that they can be told apart', () => {
    const { models } = curate(raw['image-to-video'], 'image-to-video', '', now);
    const name = (id: string) => models.find((m) => m.id === id)?.name;
    expect(name('kling/v4/image-to-video')).toBe('Kling 4.0');
    expect(name('fal-ai/veo3.1/image-to-video')).toBe('Veo 3.1');
    expect(name('minimax/h3-max/image-to-video')).toBe('MiniMax H3 Max');
    for (const m of models) expect(m.name).not.toMatch(/image.to.video|^\s*$|\[|\]/i);
  });

  it('moves to a new release without a code change', () => {
    const list = [...raw['image-to-video'], model('kling/v9/image-to-video', '2027-06-01'), model('kling/v9/turbo/image-to-video', '2027-07-01')];
    expect(curate(list, 'image-to-video', '', now).models[0].id).toBe('kling/v9/image-to-video');
  });

  it('drops retired models and does not feature ones about to go', () => {
    const list = [model('kling/v9/image-to-video', '2027-01-01', { retires_at: '2027-01-10T00:00:00Z' }), model('kling/v8/image-to-video', '2026-12-01'), model('kling/v7/image-to-video', '2026-11-01', { retires_at: '2026-12-31T00:00:00Z' })];
    expect(curate(list, 'image-to-video', '', now).models.map((m) => m.id)).toEqual(['kling/v8/image-to-video', 'kling/v9/image-to-video']);
  });

  it('sends thumbnails through the proxy and ignores ids that could climb out of the address', () => {
    const { models } = curate([...raw['image-to-video'], model('kling/../../admin', '2027-01-01')], 'image-to-video', '', now);
    for (const m of models) expect(m.thumbnail ?? '/api/thumb?url=https%3A').toMatch(/^\/api\/thumb\?url=https%3A/);
    expect(models.some((m) => m.id.includes('..'))).toBe(false);
  });
});
