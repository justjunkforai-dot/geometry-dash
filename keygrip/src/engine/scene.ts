import type { Maps } from './prep/geometry.ts';

/** Everything the renderer needs to treat a photo as a place. */
export interface Scene {
  /** The photo at full working resolution. */
  front: ImageBitmap | HTMLCanvasElement | OffscreenCanvas;
  /** Painted-in background on the padded canvas, RGBA. */
  back: { w: number; h: number; data: Uint8ClampedArray } | ImageBitmap;
  maps: Maps;
  width: number; height: number;
  /** Subject position (0..1 in the photo) and disparity. */
  subject: { x: number; y: number; disparity: number; found: boolean };
}

/* ---- Compact file format for prepared scenes, so bundled samples open instantly. ---- */

const MAGIC = 0x4b475335;

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

/** Disparity is kept at 12 bits and stored as row deltas, which deflate very well. */
export async function packMaps(m: Maps, subject: Scene['subject']): Promise<Uint8Array> {
  const n = m.w * m.h, head = new Float64Array([MAGIC, m.w, m.h, m.padX, m.padY, subject.x, subject.y, subject.disparity, subject.found ? 1 : 0]);
  const body = new Uint8Array(n * 12), plane = (src: Float32Array, at: number) => {
    let prev = 0;
    for (let i = 0; i < n; i++) { const v = Math.round(src[i] * 4095), d = (v - prev) & 0xffff; prev = v; body[at + i] = d & 255; body[at + n + i] = d >> 8; }
  };
  plane(m.front, 0); plane(m.back, n * 2);
  body.set(m.cut, n * 4);
  for (let i = 0; i < n; i++) body[n * 5 + i] = m.subject[i] & 0xfc;
  // The middle sheet matters in few places; everywhere else it is stored as zero.
  plane(m.mid.map((v, i) => (m.midOn[i] || m.mid[i] !== m.front[i] ? Math.max(v, 1 / 4095) : 0)), n * 6); body.set(m.midOn, n * 8); body.set(m.hole, n * 9);
  body.set(new Uint8Array(m.shiftX.buffer, m.shiftX.byteOffset, n), n * 10); body.set(new Uint8Array(m.shiftY.buffer, m.shiftY.byteOffset, n), n * 11);
  const all = new Uint8Array(head.byteLength + body.length);
  all.set(new Uint8Array(head.buffer), 0); all.set(body, head.byteLength);
  return pipe(all, new CompressionStream('deflate'));
}

export async function unpackMaps(bytes: Uint8Array): Promise<{ maps: Maps; subject: Scene['subject'] }> {
  const all = await pipe(bytes, new DecompressionStream('deflate')), head = new Float64Array(all.slice(0, 72).buffer);
  if (head[0] !== MAGIC) throw new Error('This scene file was made by a different version of Keygrip.');
  const [, w, h, padX, padY, x, y, disparity, found] = head, n = w * h, body = all.subarray(72);
  const plane = (at: number) => { const o = new Float32Array(n); let prev = 0; for (let i = 0; i < n; i++) { prev = (prev + (body[at + i] | (body[at + n + i] << 8))) & 0xffff; o[i] = prev / 4095; } return o; };
  const front = plane(0), mid = plane(n * 6);
  for (let i = 0; i < n; i++) if (!mid[i]) mid[i] = front[i];
  return { maps: { w, h, padX, padY, front, back: plane(n * 2), mid, midOn: body.slice(n * 8, n * 9), shiftX: new Int8Array(body.slice(n * 10, n * 11).buffer), shiftY: new Int8Array(body.slice(n * 11, n * 12).buffer), cut: body.slice(n * 4, n * 5), hole: body.slice(n * 9, n * 10), subject: body.slice(n * 5, n * 6) }, subject: { x, y, disparity, found: !!found } };
}

/** Rebuilds a scene from its three files: the photo, the painted background, and the packed maps. */
export async function openScene(photo: Blob, painted: Blob, packed: Uint8Array): Promise<Scene> {
  const [{ maps, subject }, front, back] = await Promise.all([unpackMaps(packed), createImageBitmap(photo), createImageBitmap(painted)]);
  const c = new OffscreenCanvas(maps.w, maps.h), g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(back, 0, 0, maps.w, maps.h); back.close();
  const { data } = g.getImageData(0, 0, maps.w, maps.h);
  for (let i = 0; i < maps.hole.length; i++) data[i * 4 + 3] = maps.hole[i];
  return { front, back: { w: maps.w, h: maps.h, data }, maps, width: front.width, height: front.height, subject };
}

/** The painted background as an opaque picture, for saving next to the packed maps. */
export async function backImage(scene: Scene, quality = 0.86): Promise<Blob> {
  const c = new OffscreenCanvas(scene.maps.w, scene.maps.h), g = c.getContext('2d')!;
  if ('data' in scene.back) { const d = new Uint8ClampedArray(scene.back.data); for (let i = 3; i < d.length; i += 4) d[i] = 255; g.putImageData(new ImageData(d, c.width, c.height), 0, 0); }
  else g.drawImage(scene.back, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality });
}
