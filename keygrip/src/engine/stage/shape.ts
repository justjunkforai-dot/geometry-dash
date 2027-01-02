import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Mesh, MeshPhysicalMaterial, Vector3, type Material } from 'three';
import { weather } from './air.ts';
import { cloth } from './texture.ts';

/**
 * Nearly every part of a figure is a loft: a row of rounded outlines, one above the other, joined by a skin. `n` says how square an
 * outline is: 2 is an ellipse, 4 a soft square. Texture lengths are in metres, so wool has the same stitches on a sleeve and on a hat.
 */
export interface Ring { y: number; w: number; d: number; n?: number; x?: number; z?: number }
export function loft(rings: Ring[], o: { seg?: number; open?: boolean; bulge?: (a: number, v: number) => number } = {}): BufferGeometry {
  const seg = o.seg ?? 40, pos: number[] = [], uv: number[] = [], idx: number[] = [], sgn = Math.sign, rows = rings.length;
  const all = o.open ? rings : [{ ...rings[0], w: 1e-4, d: 1e-4 }, ...rings, { ...rings[rows - 1], w: 1e-4, d: 1e-4 }]; let run = 0;
  all.forEach((r, j) => {
    const n = r.n ?? 3.2, around: [number, number][] = []; if (j) { const q = all[j - 1]; run += Math.hypot(r.y - q.y, (r.w - q.w) / 2, (r.x ?? 0) - (q.x ?? 0), (r.z ?? 0) - (q.z ?? 0)); }
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = o.bulge ? 1 + o.bulge(a, j / (all.length - 1)) : 1; around.push([(sgn(s) * Math.abs(s) ** (2 / n) * r.w * k) / 2, (sgn(c) * Math.abs(c) ** (2 / n) * r.d * k) / 2]); }
    let u = 0; around.forEach(([x, z], i) => { if (i) u += Math.hypot(x - around[i - 1][0], z - around[i - 1][1]); pos.push(x + (r.x ?? 0), r.y, z + (r.z ?? 0)); uv.push(u, run); });
  });
  const w = seg + 1; for (let j = 0; j < all.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; idx.push(a, b, d, a, d, c); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals();
  const nor = g.getAttribute('normal'); for (let j = 0; j < all.length; j++) { const a = j * w, b = a + seg, x = nor.getX(a) + nor.getX(b), y = nor.getY(a) + nor.getY(b), z = nor.getZ(a) + nor.getZ(b), l = Math.hypot(x, y, z) || 1; nor.setXYZ(a, x / l, y / l, z / l); nor.setXYZ(b, x / l, y / l, z / l); }
  return g;
}
/** Rings for a body with round ends: `r` is how far the rounding reaches. */
export function rounded(h: number, w: number, d: number, r: number, n = 3.6, o: { top?: number; bottom?: number } = {}): Ring[] {
  const out: Ring[] = [], S = 6, tw = o.top ?? 1, bw = o.bottom ?? 1;
  for (let i = 0; i <= S; i++) { const a = (i / S) * Math.PI / 2, k = r * (1 - Math.sin(a)); out.push({ y: r * (1 - Math.cos(a)), w: Math.max(1e-3, w * bw - 2 * k), d: Math.max(1e-3, d * bw - 2 * k), n }); }
  for (let i = S; i >= 0; i--) { const a = (i / S) * Math.PI / 2, k = r * (1 - Math.sin(a)); out.push({ y: h - r * (1 - Math.cos(a)), w: Math.max(1e-3, w * tw - 2 * k), d: Math.max(1e-3, d * tw - 2 * k), n }); }
  return out;
}
/** A tube along points, with its own thickness at each of them. For locks of hair, rope, tails and handles. */
export function lock(points: [number, number, number][], radius: (k: number) => number, o: { seg?: number; steps?: number; flat?: number } = {}): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p))), steps = o.steps ?? 14, seg = o.seg ?? 10, f = curve.computeFrenetFrames(steps, false), pos: number[] = [], uv: number[] = [], idx: number[] = [], p = new Vector3(), len = curve.getLength();
  for (let j = 0; j <= steps; j++) { const k = j / steps; curve.getPointAt(k, p); const r = Math.max(1e-4, radius(k)), N = f.normals[j], B = f.binormals[j]; for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r * (o.flat ?? 1); pos.push(p.x + N.x * c + B.x * s, p.y + N.y * c + B.y * s, p.z + N.z * c + B.z * s); uv.push((i / seg) * r * 6.28, k * len); } }
  const w = seg + 1; for (let j = 0; j < steps; j++) for (let i = 0; i < seg; i++) { const a = j * w + i; idx.push(a, a + 1, a + w + 1, a, a + w + 1, a + w); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

const skins = new Map<string, MeshPhysicalMaterial>();
export interface Skin { rough?: number; metal?: number; clear?: number; glow?: number; sheen?: number; bump?: number; opacity?: number }
/** A coloured surface with a texture from `texture.ts`. */
export function stuff(colour: string, kind: string | null = null, o: Skin = {}): MeshPhysicalMaterial {
  const key = JSON.stringify([colour, kind, o]); let m = skins.get(key); if (m) return m; const t = kind ? cloth(kind) : null;
  m = new MeshPhysicalMaterial({ color: colour, roughness: o.rough ?? (t ? 1 : 0.5), metalness: o.metal ?? 0, clearcoat: o.clear ?? 0, clearcoatRoughness: 0.25, ...(t ? { map: t.tone, normalMap: t.normal, roughnessMap: t.rough } : null), ...(o.sheen ? { sheen: o.sheen, sheenRoughness: 0.6, sheenColor: colour } : null), ...(o.glow ? { emissive: colour, emissiveIntensity: o.glow } : null), ...(o.opacity ? { transparent: true, opacity: o.opacity } : null) });
  if (t) m.normalScale.setScalar(o.bump ?? 1); weather(m, { soak: kind && !['rubber', 'skin'].includes(kind) ? 1 : 0 }); m.name = kind ?? ''; skins.set(key, m); return m;
}
export const part = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0): Mesh => { const o = new Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
