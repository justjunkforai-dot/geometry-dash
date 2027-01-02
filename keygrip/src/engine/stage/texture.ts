import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType, type Texture } from 'three';

/** Surfaces made from numbers: wool, planks, stone. Every one repeats without a seam, and sizes are in metres of cloth or wall. */
const { floor, sin, cos, sqrt, abs, max, min, PI, exp } = Math;
const hash = (x: number, y: number, s = 0) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 974711)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const fade = (t: number) => t * t * (3 - 2 * t), wrap = (v: number, n: number) => ((v % n) + n) % n;
/** Smooth noise that repeats after `n` cells. */
function value(x: number, y: number, n: number, s = 0): number { const X = floor(x), Y = floor(y), u = fade(x - X), v = fade(y - Y), h = (a: number, b: number) => hash(wrap(X + a, n), wrap(Y + b, n), s); return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v; }
const fbm = (x: number, y: number, n: number, octaves = 4, s = 0) => { let a = 0.5, v = 0, k = 1; for (let i = 0; i < octaves; i++) { v += a * value(x * k, y * k, n * k, s + i); a *= 0.5; k *= 2; } return v; };
/** Cells like paving stones: distance to the edge, and a number for each stone. */
function cells(x: number, y: number, n: number, s = 0): { edge: number; id: number } {
  const X = floor(x), Y = floor(y); let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = wrap(X + i, n), cy = wrap(Y + j, n), px = X + i + 0.5 + (hash(cx, cy, s) - 0.5) * 0.5, py = Y + j + 0.5 + (hash(cx, cy, s + 1) - 0.5) * 0.5, d = sqrt((px - x) ** 2 + (py - y) ** 2); if (d < a) { b = a; a = d; id = hash(cx, cy, s + 2); } else if (d < b) b = d; }
  return { edge: b - a, id };
}

export interface Cloth { normal: Texture; /** Light and dark of the surface, to multiply the colour with. */ tone: Texture; rough: Texture; /** Width of one repeat in metres. */ size: number }
function weave(size: number, n: number, steep: number, f: (u: number, v: number) => [height: number, tone: number, rough: number]): Cloth {
  const h = new Float32Array(n * n), tone = new Uint8Array(n * n * 4), rough = new Uint8Array(n * n * 4), normal = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, [a, b, c] = f(x / n, y / n); h[i] = a; tone.fill(max(0, min(255, b * 255)), i * 4, i * 4 + 3); tone[i * 4 + 3] = 255; rough.fill(max(0, min(255, c * 255)), i * 4, i * 4 + 3); rough[i * 4 + 3] = 255; }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4, at = (a: number, b: number) => h[wrap(y + b, n) * n + wrap(x + a, n)], dx = (at(-1, 0) - at(1, 0)) * steep, dy = (at(0, -1) - at(0, 1)) * steep, l = sqrt(dx * dx + dy * dy + 1); normal[i] = (dx / l * 0.5 + 0.5) * 255; normal[i + 1] = (dy / l * 0.5 + 0.5) * 255; normal[i + 2] = (1 / l * 0.5 + 0.5) * 255; normal[i + 3] = 255; }
  const tex = (d: Uint8Array, colour: boolean) => { const t = new DataTexture(d as Uint8Array<ArrayBuffer>, n, n, RGBAFormat, UnsignedByteType); t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.repeat.set(1 / size, 1 / size); if (colour) t.colorSpace = SRGBColorSpace; t.needsUpdate = true; return t; };
  return { normal: tex(normal, false), tone: tex(tone, true), rough: tex(rough, false), size };
}

const made = new Map<string, Cloth>();
const MAKE: Record<string, () => Cloth> = {
  /** Stitches in columns, each a pair of slanted strands. */
  knit: () => weave(0.14, 512, 5, (u, v) => {
    const N = 8, M = 10, x = u * N, y = v * M; let h = 0, t = 0;
    for (let j = -1; j <= 1; j++) for (const s of [-1, 1]) {
      const cx = floor(x) + 0.5 + s * 0.24, cy = floor(y) + j + 0.5, dx = x - cx, dy = y - cy, a = s * 0.5, px = dx * cos(a) + dy * sin(a) * (N / M) * 1.1, py = -dx * sin(a) + dy * cos(a), r = (px / 0.25) ** 2 + (py / 0.78) ** 2;
      if (r < 1) { const q = sqrt(1 - r), strand = 0.5 + 0.5 * sin((py * 1.5 + px * 3.2 * s) * 14); if (q > h) { h = q; t = strand; } }
    }
    const fuzz = value(u * 150, v * 150, 150, 3); return [h * 0.9 + t * 0.07 * h + fuzz * 0.05, 0.56 + h * 0.38 + t * 0.05 + (fuzz - 0.5) * 0.08, 0.95];
  }),
  /** Thick wool in ribs, for collars and cuffs. */
  rib: () => weave(0.1, 256, 4, (u, v) => { const x = abs(sin(u * 8 * PI)), y = 0.5 + 0.5 * sin(v * 24 * PI * 2 + sin(u * 16 * PI) * 1.4), f = value(u * 90, v * 90, 90, 5); return [x * 0.85 + y * 0.12 * x + f * 0.05, 0.55 + x * 0.4 + y * 0.04, 0.95]; }),
  cloth: () => weave(0.05, 256, 1.6, (u, v) => { const a = sin(u * 32 * PI), b = sin(v * 32 * PI), c = (floor(u * 32) + floor(v * 32)) % 2 ? a : b, f = value(u * 40, v * 40, 40, 2); return [abs(c) * 0.6 + f * 0.25, 0.84 + abs(c) * 0.1 + f * 0.06, 0.92]; }),
  /** Coated fabric: smooth with faint creases. */
  rubber: () => weave(0.6, 256, 2.2, (u, v) => { const a = fbm(u * 5, v * 5, 5, 4, 7), b = value(u * 120, v * 120, 120, 9); return [a * 1.3 + b * 0.02, 0.93 + a * 0.1, 0.32 + a * 0.22]; }),
  skin: () => weave(0.3, 256, 0.5, (u, v) => { const a = value(u * 110, v * 110, 110, 4), b = fbm(u * 6, v * 6, 6, 3, 2); return [a * 0.3 + b * 0.3, 0.95 + b * 0.07, 0.55 + b * 0.1]; }),
  wood: () => weave(1.2, 512, 2.6, (u, v) => { const w = fbm(u * 4, v * 2, 4, 3, 1), g = 0.5 + 0.5 * sin((u * 22 + w * 7) * PI * 2), f = value(u * 200, v * 8, 200, 3); return [g * 0.35 + f * 0.45, 0.66 + g * 0.16 + f * 0.18, 0.78 - f * 0.12]; }),
  plaster: () => weave(1.6, 512, 2.4, (u, v) => { const a = fbm(u * 8, v * 8, 8, 5, 4), b = fbm(u * 40, v * 40, 40, 2, 8); return [a * 1.1 + b * 0.4, 0.8 + a * 0.22 + b * 0.05, 0.9]; }),
  stone: () => weave(2.4, 512, 7, (u, v) => { const wx = fbm(u * 6, v * 6, 6, 3, 1) * 0.22, c = cells((u + wx * 0.1) * 8, (v + wx * 0.1) * 8, 8, 5), k = min(1, c.edge * 3.4), a = fbm(u * 24, v * 24, 24, 3, 2); return [k ** 0.5 * 0.9 + a * 0.22 + c.id * 0.12, (0.42 + 0.46 * k ** 0.5) * (0.82 + c.id * 0.3) + (a - 0.5) * 0.12, 0.62 + a * 0.3]; }),
  cotton: () => weave(3, 512, 6, (u, v) => { const a = fbm(u * 8, v * 8, 8, 6, 3), b = abs(fbm(u * 16, v * 16, 16, 4, 6) - 0.5) * 2; return [a * 1.4 + b * 0.4, 0.84 + a * 0.2, 1]; }),
  sand: () => weave(1, 256, 3, (u, v) => { const a = fbm(u * 10, v * 10, 10, 5, 3), b = value(u * 128, v * 128, 128, 1); return [a * 0.8 + b * 0.25, 0.86 + a * 0.12 + (b - 0.5) * 0.08, 0.95]; }),
};
export function cloth(id: keyof typeof MAKE | string): Cloth { let c = made.get(id); if (!c) { c = MAKE[id](); made.set(id, c); } return c; }
export { exp };
