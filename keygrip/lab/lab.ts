/** Test bench driven from scripts: prepares scenes and renders single frames. Not part of the app. */
import { prepareScene } from '../src/engine/prep/client.ts';
import { backImage, openScene, packMaps, unpackMaps, type Scene } from '../src/engine/scene.ts';
import { createRig, motionTrack } from '../src/engine/moves/rig.ts';
import { QUALITY, Renderer, type Quality } from '../src/engine/gl/renderer.ts';
import { defaultShot } from '../src/engine/shot.ts';
import type { Shot } from '../src/engine/types.ts';

const canvas = document.createElement('canvas'); document.body.append(canvas);
const renderer = new Renderer(canvas), scenes = new Map<string, Scene>();
const png = (c: HTMLCanvasElement, type = 'image/jpeg', q = 0.92) => c.toDataURL(type, q);
type Patch = { [K in keyof Shot]?: Shot[K] extends object ? Partial<Shot[K]> | Shot[K] : Shot[K] };

async function load(name: string, url: string, cached?: string) {
  if (scenes.has(name)) return 'loaded';
  if (cached) { const get = async (u: string) => (await fetch(u)).blob(); scenes.set(name, await openScene(await get(url), await get(`${cached}.back.jpg`), new Uint8Array(await (await get(`${cached}.maps`)).arrayBuffer()))); return 'from cache'; }
  const t = performance.now(), log: string[] = [];
  const scene = await prepareScene(await (await fetch(url)).blob(), (stage) => { if (log.at(-1)?.split(' ')[0] !== stage) log.push(`${stage} ${Math.round(performance.now() - t)}`); });
  scenes.set(name, scene);
  return `${Math.round(performance.now() - t)} ms (${log.join(', ')}) subject ${JSON.stringify(scene.subject)}`;
}
function shotFor(name: string, patch: Patch): Shot {
  const s = scenes.get(name)!, base = defaultShot('x', s);
  const out = { ...base, ...patch } as Shot;
  for (const k of ['lens', 'adjust', 'look', 'focus'] as const) Object.assign(out, { [k]: { ...base[k], ...(patch[k] as object) } });
  return out;
}
/** Renders frames side by side and returns a JPEG. */
function strip(name: string, patch: Patch, times: number[], w: number, tier: keyof typeof QUALITY = 'live', extra: Partial<Quality> = {}) {
  const scene = scenes.get(name)!, shot = shotFor(name, patch), rig = createRig(scene, shot), h = Math.round(w / rig.aspect / 2) * 2;
  const out = document.createElement('canvas'); out.width = w * times.length; out.height = h; const g = out.getContext('2d')!;
  canvas.width = w; canvas.height = h;
  times.forEach((t, i) => { renderer.render({ scene, shot, rig, t, width: w, height: h, quality: { ...QUALITY[tier], ...extra }, frameTime: 1 / 24 }); g.drawImage(canvas, i * w, 0); });
  return { image: png(out), guard: rig.guard };
}
/** Small frames as numbers, for tests: is there a picture, and is it the same one every time? */
function probe(name: string, patch: Patch, times: number[], titled: boolean) {
  const scene = scenes.get(name)!, shot = shotFor(name, patch), rig = createRig(scene, shot), w = 160, h = Math.round(w / rig.aspect / 2) * 2, c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!;
  const words = new OffscreenCanvas(w, h), t2 = words.getContext('2d')!; t2.fillStyle = '#fff'; t2.font = '700 30px sans-serif'; t2.fillText('KEYGRIP', 6, h / 2);
  canvas.width = w; canvas.height = h;
  let first: Uint8ClampedArray | null = null;
  const grab = (t: number) => { renderer.render({ scene, shot, rig, t, width: w, height: h, quality: QUALITY.tile, frameTime: 1 / 24, title: titled ? { canvas: words, version: 1 } : null }); g.drawImage(canvas, 0, 0); return g.getImageData(0, 0, w, h).data; };
  const frames = times.map((t) => { const d = grab(t); first ??= d; let sum = 0, sq = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] * 2 + d[i + 2]) / 4; sum += v; sq += v * v; } const n = d.length / 4, mean = sum / n; return { mean, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)) }; });
  const again = grab(times[0]); let apart = 0; for (let i = 0; i < again.length; i++) apart = Math.max(apart, Math.abs(again[i] - first![i]));
  return { frames, steady: apart <= 2 };
}
function maps(name: string) {
  const s = scenes.get(name)!, m = s.maps, c = document.createElement('canvas'), pad = 4; c.width = m.w * 2 + pad; c.height = m.h * 2 + pad; const g = c.getContext('2d')!;
  const gray = (f: (i: number) => number) => { const d = new ImageData(m.w, m.h); for (let i = 0; i < m.w * m.h; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = f(i); d.data[i * 4 + 3] = 255; } return d; };
  g.putImageData(gray((i) => m.front[i] * 255), 0, 0); g.putImageData(gray((i) => m.back[i] * 255), m.w + pad, 0);
  if ('data' in s.back) { const d = new Uint8ClampedArray(s.back.data); for (let i = 3; i < d.length; i += 4) d[i] = 255; g.putImageData(new ImageData(d, m.w, m.h), 0, m.h + pad); }
  g.putImageData(gray((i) => (m.cut[i] >> 1) + (m.hole[i] ? 40 : 0) + (m.midOn[i] ? 60 : 0) + (m.subject[i] >> 3)), m.w + pad, m.h + pad);
  return png(c, 'image/jpeg', 0.8);
}
async function pack(name: string) {
  const s = scenes.get(name)!, bytes = await packMaps(s.maps, s.subject), again = await unpackMaps(bytes);
  let err = 0; for (let i = 0; i < s.maps.front.length; i++) err = Math.max(err, Math.abs(s.maps.front[i] - again.maps.front[i]), Math.abs(s.maps.back[i] - again.maps.back[i]), s.maps.midOn[i] ? Math.abs(s.maps.mid[i] - again.maps.mid[i]) : 0);
  const b64 = (b: Uint8Array) => { let bin = ''; for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(bin); };
  return { maps: b64(bytes), back: b64(new Uint8Array(await (await backImage(s)).arrayBuffer())), err, w: s.width, h: s.height };
}
Object.assign(window, { lab: { load, strip, probe, maps, pack, scenes, motion: (n: string, p: Patch) => { const s = scenes.get(n)!, shot = shotFor(n, p), m = motionTrack(createRig(s, shot), shot); return { speed: [...m.speed].map((v) => +v.toFixed(2)), shake: Math.max(...m.shake) }; } } });
document.title = 'ready';
