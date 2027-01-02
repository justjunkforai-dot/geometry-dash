import { encodeVideo, supportedFormats } from '../../src/engine/export/index.ts';
import type { EncodeOptions } from '../../src/engine/export/index.ts';
import { SCORES, detectBeats, renderScore, renderSound, scheduleShot } from '../../src/engine/sound/index.ts';
import type { Music, SoundSpec } from '../../src/engine/sound/index.ts';
import { RECIPES } from '../../src/engine/sound/effects.ts';
import type { Cue } from '../../src/engine/sound/score.ts';

/** Everything browser.mjs drives from the outside. Results travel as raw bytes through the dev server. */

const save = (name: string, body: BodyInit) => fetch(`/save/${name}`, { method: 'POST', body }).then(() => undefined);

async function saveSound(name: string, buffer: AudioBuffer) {
  const interleaved = new Float32Array(buffer.length * 2);
  for (let c = 0; c < 2; c++) { const x = buffer.getChannelData(c); for (let i = 0; i < x.length; i++) interleaved[i * 2 + c] = x[i]; }
  await save(name, interleaved);
}

type Kind = 'still' | 'slow' | 'ease' | 'snap' | 'whip' | 'linear' | 'shake';
/** Speed curves like the ones real moves produce. */
export function motion(kind: Kind, duration: number): SoundSpec['motion'] {
  const n = Math.round(duration * 60), speed = new Float32Array(n), pan = new Float32Array(n), shake = new Float32Array(n);
  const bump = (t: number, at: number, width: number) => Math.exp(-(((t - at) / width) ** 2));
  for (let i = 0; i < n; i++) {
    const t = i / 60, p = t / duration;
    speed[i] = { still: 0, slow: 0.1 * Math.sin(Math.PI * p), ease: 1.1 * Math.sin(Math.PI * p) ** 2, snap: 0, whip: 4 * bump(t, duration * 0.5, 0.12), linear: 0.9, shake: 0.25 }[kind];
    if (kind === 'snap') { const a = duration * 0.35, b = duration * 0.6; speed[i] = t < a ? 0.05 : t < b ? 2.2 * Math.min(1, (t - a) / 0.12) * Math.min(1, (b - t) / 0.08) : 0; }
    pan[i] = kind === 'whip' ? speed[i] : kind === 'ease' ? speed[i] * (p < 0.5 ? -0.8 : 0.8) : speed[i] * 0.3;
    shake[i] = kind === 'shake' ? 0.4 + 0.5 * bump(t, duration * 0.5, 0.5) : 0;
  }
  return { duration, speed, pan, shake };
}

const spec = (kind: Kind, duration: number, effects: SoundSpec['effects'] = [], seed = 7): SoundSpec => ({ motion: motion(kind, duration), effects, volume: 1, seed });

function toneMusic(seconds: number): AudioBuffer {
  const rate = 44100, buffer = new AudioBuffer({ length: seconds * rate, numberOfChannels: 2, sampleRate: rate });
  for (let c = 0; c < 2; c++) { const x = buffer.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * (220 + c * 110) * i / rate); }
  return buffer;
}

/** A picture whose content says which frame it is: grey steps, pure colours and the frame number in binary. */
function pattern(canvas: OffscreenCanvas, i: number) {
  const g = canvas.getContext('2d')!, { width: w, height: h } = canvas, cell = w / 8;
  g.fillStyle = `hsl(${i * 3} 60% 40%)`; g.fillRect(0, 0, w, h);
  [0, 32, 64, 96, 128, 160, 192, 255].forEach((v, k) => { g.fillStyle = `rgb(${v} ${v} ${v})`; g.fillRect(k * cell, 0, cell, h / 4); });
  ['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f', '#c86432', '#3264c8'].forEach((v, k) => { g.fillStyle = v; g.fillRect(k * cell, h / 4, cell, h / 4); });
  for (let k = 0; k < 8; k++) { g.fillStyle = (i >> k) & 1 ? '#fff' : '#000'; g.fillRect(k * cell, h * 3 / 4, cell, h / 4); }
}

const api = {
  recipes: RECIPES,
  ids: () => Object.keys(RECIPES),
  async sound(name: string, kind: Kind, duration: number, effects: SoundSpec['effects'], o: { length?: number; seed?: number; music?: Partial<Music> } = {}) {
    const t = performance.now();
    const music = o.music && { buffer: toneMusic(duration + 4), volume: 0.6, offset: 0, fadeOut: 1, duck: 0.7, ...o.music };
    const buffer = await renderSound([{ spec: spec(kind, duration, effects, o.seed), at: 0 }], o.length ?? duration + 1.6, music);
    const ms = performance.now() - t;
    await saveSound(name, buffer);
    return ms;
  },
  /** The second half played from the middle must be the second half of the whole. */
  async offset(name: string, kind: Kind, duration: number, effects: SoundSpec['effects'], offset: number) {
    const ctx = new OfflineAudioContext(2, Math.round((duration + 1.6 - offset) * 48000), 48000);
    scheduleShot(ctx, ctx.destination, spec(kind, duration, effects), 0, offset);
    await saveSound(name, await ctx.startRendering());
  },
  /** Several renders at once, which is how the whole library stays under a minute. */
  async library(ids: string[], duration: number, suffix: string) {
    const queue = [...ids];
    await Promise.all([1, 2, 3, 4].map(async () => { for (let id = queue.shift(); id; id = queue.shift()) await api.sound(`${id}${suffix}.f32`, 'still', duration, [{ id, amount: 1 }]); }));
  },
  async live(effects: SoundSpec['effects']) {
    const ctx = new AudioContext(), meter = ctx.createAnalyser();
    meter.connect(ctx.destination);
    await ctx.resume();
    const t = performance.now(), playing = scheduleShot(ctx, meter, spec('ease', 4, effects), ctx.currentTime + 0.05, 1), took = performance.now() - t;
    const loudest = () => { const x = new Float32Array(2048); meter.getFloatTimeDomainData(x); return Math.max(...x.map(Math.abs)); };
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await wait(600); const during = loudest();
    playing.stop(); playing.stop(); await wait(300); const after = loudest();
    await ctx.close();
    return { took, during, after };
  },
  async video(name: string, o: Partial<EncodeOptions> & { width: number; height: number; fps: number; frames: number }, withSound: boolean) {
    const canvas = new OffscreenCanvas(o.width, o.height), seconds = o.frames / o.fps, progress: number[] = [];
    const audio = withSound ? await renderSound([{ spec: spec('ease', seconds, [{ id: 'lightning', amount: 1 }]), at: 0 }], seconds) : null;
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10), t = performance.now();
    const { blob, ...result } = await encodeVideo({ canvas, quality: 'high', audio, draw: (i) => pattern(canvas, i), onProgress: (done) => progress.push(done), ...o });
    clearInterval(timer);
    await save(name, blob);
    return { ...result, bytes: blob.size, ms: performance.now() - t, ticks, progress };
  },
  /** Runs `work` while H.264 is missing, or while its encoder breaks although support was promised. */
  async without(kind: 'support' | 'luck', name: string) {
    const ask = VideoEncoder.isConfigSupported, configure = VideoEncoder.prototype.configure;
    if (kind === 'support') VideoEncoder.isConfigSupported = (c) => (c.codec.startsWith('avc1') ? Promise.resolve({ supported: false, config: c }) : ask.call(VideoEncoder, c));
    else VideoEncoder.prototype.configure = function (c) { if (c.codec.startsWith('avc1')) throw new DOMException('The driver gave up.', 'OperationError'); configure.call(this, c); };
    try { return await api.video(name, { width: 640, height: 360, fps: 25, frames: 50 }, true); } finally { VideoEncoder.isConfigSupported = ask; VideoEncoder.prototype.configure = configure; }
  },
  async cancel() {
    const canvas = new OffscreenCanvas(640, 360), stop = new AbortController(); canvas.getContext('2d');
    let drawn = 0;
    const t = performance.now();
    try {
      await encodeVideo({ width: 640, height: 360, fps: 30, frames: 3000, canvas, quality: 'draft', signal: stop.signal, draw: () => { if (++drawn === 20) stop.abort(); } });
      return { name: 'finished', drawn, ms: performance.now() - t };
    } catch (e) { return { name: (e as Error).name, drawn, ms: performance.now() - t }; }
  },
  async drawError() {
    const canvas = new OffscreenCanvas(640, 360); canvas.getContext('2d');
    try { await encodeVideo({ width: 640, height: 360, fps: 30, frames: 30, canvas, quality: 'draft', draw: (i) => { if (i === 5) throw new Error('boom'); } }); return 'finished'; } catch (e) { return (e as Error).message; }
  },
  async unsupported() {
    const known = globalThis.VideoEncoder;
    Reflect.deleteProperty(globalThis, 'VideoEncoder');
    try { await encodeVideo({ width: 64, height: 64, fps: 30, frames: 1, canvas: new OffscreenCanvas(64, 64), quality: 'draft', draw() {} }); return 'finished'; } catch (e) { return `${(e as Error).name}: ${(e as Error).message}`; } finally { globalThis.VideoEncoder = known; }
  },
  scores: () => SCORES,
  async score(id: string, duration: number, seed: number, name: string, cues?: Cue[]) {
    const t = performance.now(), buffer = await renderScore(id, duration, seed, 48000, cues), ms = performance.now() - t;
    await saveSound(name, buffer);
    return { ms, ...detectBeats(buffer) };
  },
  formats: supportedFormats,
  beats(bpm: number) {
    const rate = 48000, buffer = new AudioBuffer({ length: rate * 12, numberOfChannels: 2, sampleRate: rate });
    for (let c = 0; c < 2; c++) { const x = buffer.getChannelData(c); for (let t = 0.2; t < 11.9; t += 60 / bpm) for (let i = 0; i < 1200; i++) x[Math.round(t * rate) + i] = Math.exp(-i / 200) * Math.sin(i / 6); }
    return detectBeats(buffer).bpm;
  },
};
export type Api = typeof api;
Object.assign(window, { api });
