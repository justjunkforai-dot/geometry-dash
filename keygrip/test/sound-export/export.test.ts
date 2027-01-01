import { afterEach, describe, expect, it, vi } from 'vitest';
import { codecStrings, even, planVideo, preference, videoBitrate } from '../../src/engine/export/config.ts';

const h264 = (w: number, h: number, fps: number, quality: 'draft' | 'high' | 'master' = 'high') => codecStrings('h264', w, h, fps, videoBitrate('h264', w, h, fps, quality))[0];

/** A browser that says yes to the codecs whose name starts with one of these. */
function browser(...supported: string[]) {
  const asked: VideoEncoderConfig[] = [];
  vi.stubGlobal('VideoEncoder', { isConfigSupported: async (config: VideoEncoderConfig) => {
    asked.push(config);
    if (config.codec.startsWith('hvc1') && !supported.some((s) => s.startsWith('hvc1'))) throw new TypeError('Unknown codec');
    return { supported: supported.some((s) => config.codec.startsWith(s)), config };
  } });
  return asked;
}
const plan = (o: Partial<Parameters<typeof planVideo>[0]> = {}) => planVideo({ width: 1920, height: 1080, fps: 30, quality: 'high', ...o });

afterEach(() => { vi.unstubAllGlobals(); });

describe('levels', () => {
  it('asks for exactly the H.264 level the picture needs', () => {
    expect(h264(1280, 720, 30)).toBe('avc1.64001f');
    expect(h264(1920, 1080, 30)).toBe('avc1.640028');
    expect(h264(1080, 1920, 24)).toBe('avc1.640028');
    expect(h264(1920, 1080, 30, 'master')).toBe('avc1.640029');
    expect(h264(1920, 1080, 60)).toBe('avc1.64002a');
    expect(h264(3840, 2160, 30)).toBe('avc1.640033');
    expect(h264(3840, 2160, 60)).toBe('avc1.640034');
    expect(h264(7680, 4320, 30)).toBe('avc1.64003c');
  });
  it('raises the tier of the newer codecs only for high bitrates', () => {
    expect(codecStrings('av1', 1920, 1080, 30, 9e6)).toEqual(['av01.0.08M.08']);
    expect(codecStrings('av1', 1920, 1080, 30, 22e6)).toEqual(['av01.0.08H.08']);
    expect(codecStrings('hevc', 3840, 2160, 60, 50e6)).toEqual(['hvc1.1.6.L156.B0']);
    expect(codecStrings('vp9', 3840, 2160, 60, 70e6)).toEqual(['vp09.00.51.08']);
  });
});

describe('bitrates', () => {
  it('scale with size, speed, codec and quality', () => {
    expect(videoBitrate('h264', 1920, 1080, 30, 'high')).toBe(16e6);
    expect(videoBitrate('h264', 3840, 2160, 30, 'high')).toBe(64e6);
    expect(videoBitrate('h264', 1920, 1080, 60, 'high')).toBeCloseTo(16e6 * 2 ** 0.75, -1);
    expect(videoBitrate('h264', 1920, 1080, 30, 'draft')).toBeCloseTo(16e6 / 3, -1);
    expect(videoBitrate('h264', 1920, 1080, 30, 'master')).toBe(40e6);
    expect(videoBitrate('av1', 1920, 1080, 30, 'high')).toBeLessThan(videoBitrate('hevc', 1920, 1080, 30, 'high'));
    expect(videoBitrate('av1', 16, 16, 1, 'draft')).toBe(400_000);
  });
  it('sizes become even', () => expect([1921, 1080, 1].map(even)).toEqual([1920, 1080, 2]));
});

describe('choosing a format', () => {
  it('takes H.264 High in MP4 when the browser has it', async () => {
    const asked = browser('avc1', 'vp09', 'av01'), [first] = await plan();
    expect(first).toEqual({ container: 'mp4', codec: 'h264', codecString: 'avc1.640028', bitrate: 16e6 });
    expect(asked[0]).toMatchObject({ width: 1920, height: 1080, framerate: 30, bitrate: 16e6, avc: { format: 'avc' } });
  });
  it('steps down to a lower profile before leaving H.264', async () => {
    browser('avc1.42e0', 'av01');
    expect((await plan())[0].codecString).toBe('avc1.42e028');
  });
  it('gives Safari constrained baseline, whose High encoder can hang', async () => {
    browser('avc1');
    expect((await plan({ webkit: true }))[0].codecString).toBe('avc1.424028');
  });
  it('falls back to AV1, then VP9, then HEVC, and keeps WebM for last', async () => {
    browser('av01', 'vp09', 'hvc1');
    expect((await plan()).map((p) => `${p.container} ${p.codec}`)).toEqual(['mp4 av1', 'mp4 vp9', 'mp4 hevc', 'webm vp9', 'webm av1']);
  });
  it('honours a wish for WebM and asks about each codec once', async () => {
    const asked = browser('avc1', 'vp09');
    expect((await plan({ prefer: 'webm' }))[0]).toMatchObject({ container: 'webm', codec: 'vp9' });
    expect(asked.filter((c) => c.codec.startsWith('vp09'))).toHaveLength(1);
    expect(preference('webm')[0]).toEqual({ container: 'webm', codec: 'vp9' });
  });
  it('comes back empty when nothing works', async () => {
    browser();
    expect(await plan()).toEqual([]);
  });
});
