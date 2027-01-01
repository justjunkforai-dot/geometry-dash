import * as ort from 'onnxruntime-web/wasm';
import { buildLayers, calmPaint, findSubject, mirrored, normalise, padLayers, pushPull, refineSubject, resize, smoothSurfaces, snapEdges, type Maps } from './geometry.ts';

export type Stage = 'download' | 'depth' | 'subject' | 'layers' | 'paint';
export interface PrepRequest { id: number; bitmap: ImageBitmap; base: string }
export type PrepReply =
  | { id: number; type: 'progress'; stage: Stage; value: number }
  | { id: number; type: 'done'; maps: Maps; back: { w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> }; subject: { x: number; y: number; disparity: number; found: boolean } }
  | { id: number; type: 'error'; message: string };

const MODELS = { depth: ['depth.onnx', 27258801], subject: ['u2netp.onnx', 4574861], paint: ['migan.onnx', 28079181] } as const;
type ModelName = keyof typeof MODELS;
const PAD = 0.14, DETAIL = 1024;

const post = (m: PrepReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const sessions = new Map<ModelName, Promise<ort.InferenceSession>>();
const received: Record<ModelName, number> = { depth: 0, subject: 0, paint: 0 };
let report: (stage: Stage, value: number) => void = () => {};

async function fetchModel(base: string, name: ModelName): Promise<Uint8Array> {
  const [file, size] = MODELS[name], url = new URL(`models/${file}`, base).href;
  const cache = await globalThis.caches?.open('keygrip-models-1').catch(() => null);
  const hit = await cache?.match(url).catch(() => undefined);
  const res = hit ?? (await fetch(url));
  if (!res.ok || !res.body) throw new Error(`The ${name} model could not be loaded (${res.status}). Run "npm run setup" on the server to download it.`);
  const copy = !hit && cache ? res.clone() : null;
  const out = new Uint8Array(size), reader = res.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error(`The ${name} model file has the wrong size. Run "npm run setup" again.`);
    out.set(value, at); at += value.length; received[name] = at;
    const total = MODELS.depth[1] + MODELS.subject[1] + MODELS.paint[1];
    report('download', (received.depth + received.subject + received.paint) / total);
  }
  if (copy) cache!.put(url, copy).catch(() => {});
  return out;
}

function session(base: string, name: ModelName): Promise<ort.InferenceSession> {
  let s = sessions.get(name);
  if (!s) {
    ort.env.wasm.wasmPaths = new URL('ort/', base).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, navigator.hardwareConcurrency || 1) : 1;
    ort.env.logLevel = 'error';
    s = fetchModel(base, name).then((bytes) => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
    s.catch(() => sessions.delete(name));
    sessions.set(name, s);
  }
  return s;
}

function pixels(source: CanvasImageSource, w: number, h: number): ImageData {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

function tensor({ data, width: w, height: h }: ImageData): ort.Tensor {
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) out[c * w * h + i] = (data[i * 4 + c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', out, [1, 3, h, w]);
}

/** Replaces every masked pixel with what the painter imagines behind it. */
async function paint(s: ort.InferenceSession, rgba: Uint8ClampedArray, hole: Uint8Array, w: number, h: number) {
  const run = async (x0: number, y0: number, cw: number, ch: number, src: Uint8ClampedArray) => {
    const image = new Uint8Array(cw * ch * 3), mask = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const i = (y + y0) * w + x + x0, j = y * cw + x;
      mask[j] = hole[i] ? 0 : 255;
      for (let c = 0; c < 3; c++) image[c * cw * ch + j] = src[i * 4 + c];
    }
    const out = await s.run({ image: new ort.Tensor('uint8', image, [1, 3, ch, cw]), mask: new ort.Tensor('uint8', mask, [1, 1, ch, cw]) });
    return out.result.data as Uint8Array;
  };
  const full = await run(0, 0, w, h, rgba), n = w * h;
  for (let i = 0; i < n; i++) if (hole[i]) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = full[c * n + i];
}

async function prepare({ id, bitmap, base }: PrepRequest) {
  report = (stage, value) => post({ id, type: 'progress', stage, value });
  const W = bitmap.width, H = bitmap.height, long = Math.max(W, H), short = Math.min(W, H);
  const depthSession = session(base, 'depth'), subjectSession = session(base, 'subject'), paintSession = session(base, 'paint');
  paintSession.catch(() => {}); subjectSession.catch(() => {});

  const dNet = await depthSession;
  report('depth', 0);
  const side = Math.min(518, Math.round(short / 14) * 14), k = Math.min(side / short, 924 / long);
  const dw = Math.max(14, Math.round((W * k) / 14) * 14), dh = Math.max(14, Math.round((H * k) / 14) * 14);
  const raw = (await dNet.run({ pixel_values: tensor(pixels(bitmap, dw, dh)) })).predicted_depth;

  report('subject', 0);
  const iw = Math.round((W / long) * DETAIL), ih = Math.round((H / long) * DETAIL);
  let mask: Float32Array = new Float32Array(iw * ih);
  try {
    const sNet = await subjectSession, out = await sNet.run({ [sNet.inputNames[0]]: tensor(pixels(bitmap, 320, 320)) });
    const sal = out[sNet.outputNames[0]].data as Float32Array;
    let lo = Infinity, hi = -Infinity; for (const v of sal) { if (v < lo) lo = v; if (v > hi) hi = v; }
    mask = resize({ w: 320, h: 320, data: sal.map((v) => (v - lo) / (hi - lo || 1)) as Float32Array }, iw, ih).data;
  } catch { /* Without a subject the camera aims at the centre, which is still a usable shot. */ }

  report('layers', 0);
  const rgb = pixels(bitmap, iw, ih);
  const up = resize({ w: dw, h: dh, data: normalise(raw.data as Float32Array) }, iw, ih);
  const disparity = smoothSurfaces(snapEdges(up.data, rgb.data, iw, ih), iw, ih);
  const subject = findSubject(disparity, mask, iw, ih);
  if (subject.found) mask = refineSubject(mask, disparity, subject.disparity, iw, ih);
  const layers = buildLayers(disparity, mask, iw, ih, rgb.data);

  report('paint', 0);
  const plate = new Uint8ClampedArray(rgb.data);
  try {
    await paint(await paintSession, plate, layers.hole, iw, ih);
    calmPaint(plate, layers.hole, iw, ih);
  } catch (e) {
    console.warn('Painter unavailable, filling smoothly instead', e);
    plate.set(pushPull(Float32Array.from(plate), layers.hole.map((v) => (v ? 0 : 1)), iw, ih, 4));
  }
  // Opacity of the plate says how much of it was painted; elsewhere the renderer can use the sharper photo.
  for (let i = 0; i < layers.hole.length; i++) plate[i * 4 + 3] = layers.hole[i];
  const maps = padLayers(layers, PAD), back = new Uint8ClampedArray(maps.w * maps.h * 4), from = new Uint32Array(plate.buffer), to = new Uint32Array(back.buffer);
  for (let y = 0; y < maps.h; y++) for (let x = 0; x < maps.w; x++) to[y * maps.w + x] = from[mirrored(y - maps.padY, ih) * iw + mirrored(x - maps.padX, iw)];
  bitmap.close();
  post({ id, type: 'done', maps, back: { w: maps.w, h: maps.h, data: back }, subject }, [maps.front.buffer, maps.back.buffer, maps.mid.buffer, maps.midOn.buffer, maps.shiftX.buffer, maps.shiftY.buffer, maps.cut.buffer, maps.hole.buffer, maps.subject.buffer, back.buffer]);
}

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<PrepRequest>) => {
  queue = queue.then(() => prepare(e.data)).catch((err) => post({ id: e.data.id, type: 'error', message: err instanceof Error ? err.message : String(err) }));
};
