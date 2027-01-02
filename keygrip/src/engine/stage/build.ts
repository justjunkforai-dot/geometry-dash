import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Group, IcosahedronGeometry, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { noise } from './poses.ts';

/** Everything that stands still is poured into a few large meshes, one for each kind of surface. That keeps a whole town at a handful of draw calls. */
export type Surface = 'matte' | 'gloss' | 'glow' | 'glass' | 'water' | 'metal';
const made: Partial<Record<Surface, Material>> = {};
export function surface(s: Surface): Material {
  return (made[s] ??= s === 'glow' ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 })
    : s === 'glass' ? new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.08, transmission: 0, transparent: true, opacity: 0.5, metalness: 0, clearcoat: 1 })
    : s === 'water' ? new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.05, clearcoat: 1, transparent: true, opacity: 0.9 })
    : s === 'metal' ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.85 })
    : s === 'gloss' ? new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.35 })
    : new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
}
/** Vertex colours give the light of windows and lamps, so the whole surface is lit by its own colour. */
export function prepareGlow() {
  const m = surface('glow') as MeshStandardMaterial; if (m.userData.done) return; m.userData.done = true;
  m.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;'); };
}

const shapes = new Map<string, BufferGeometry>();
const shape = (key: string, make: () => BufferGeometry) => { let g = shapes.get(key); if (!g) { g = make(); if (g.index) g = g.toNonIndexed(); g.deleteAttribute('uv'); shapes.set(key, g); } return g; };
/** A box of size 1 whose corners are cut. The cut keeps its width when the box is stretched, so it is made for each proportion. */
function cut(w: number, h: number, d: number, c: number): BufferGeometry {
  const X = w / 2, Y = h / 2, Z = d / 2, k = Math.min(c, X * 0.98, Y * 0.98, Z * 0.98), pos: number[] = [], nor: number[] = [], a = new Vector3(), b = new Vector3();
  const face = (...p: [number, number, number][]) => { a.set(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]); b.set(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]); a.cross(b).normalize(); const c0 = [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2, (p[0][2] + p[2][2]) / 2], flip = a.x * c0[0] + a.y * c0[1] + a.z * c0[2] < 0, q = flip ? p.slice().reverse() : p; if (flip) a.negate(); for (let i = 1; i < q.length - 1; i++) for (const v of [q[0], q[i], q[i + 1]]) { pos.push(...v); nor.push(a.x, a.y, a.z); } };
  for (const s of [-1, 1]) {
    face([s * X, -Y + k, -Z + k], [s * X, Y - k, -Z + k], [s * X, Y - k, Z - k], [s * X, -Y + k, Z - k]); face([-X + k, s * Y, -Z + k], [X - k, s * Y, -Z + k], [X - k, s * Y, Z - k], [-X + k, s * Y, Z - k]); face([-X + k, -Y + k, s * Z], [X - k, -Y + k, s * Z], [X - k, Y - k, s * Z], [-X + k, Y - k, s * Z]);
    for (const r of [-1, 1]) { face([s * X, r * (Y - k), -Z + k], [s * X, r * (Y - k), Z - k], [s * (X - k), r * Y, Z - k], [s * (X - k), r * Y, -Z + k]); face([s * X, -Y + k, r * (Z - k)], [s * X, Y - k, r * (Z - k)], [s * (X - k), Y - k, r * Z], [s * (X - k), -Y + k, r * Z]); face([-X + k, s * Y, r * (Z - k)], [X - k, s * Y, r * (Z - k)], [X - k, s * (Y - k), r * Z], [-X + k, s * (Y - k), r * Z]); for (const q of [-1, 1]) face([s * X, r * (Y - k), q * (Z - k)], [s * (X - k), r * Y, q * (Z - k)], [s * (X - k), r * (Y - k), q * Z]); }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); return g;
}
/** A roof: a prism with its ridge along x. */
const prism = () => { const g = new BufferGeometry(), p = [[-.5, 0, .5], [.5, 0, .5], [.5, 1, 0], [-.5, 0, .5], [.5, 1, 0], [-.5, 1, 0], [.5, 0, -.5], [-.5, 0, -.5], [-.5, 1, 0], [.5, 0, -.5], [-.5, 1, 0], [.5, 1, 0], [-.5, 0, -.5], [-.5, 0, .5], [-.5, 1, 0], [.5, 0, .5], [.5, 0, -.5], [.5, 1, 0], [-.5, 0, -.5], [.5, 0, -.5], [.5, 0, .5], [-.5, 0, -.5], [.5, 0, .5], [-.5, 0, .5]].flat(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.computeVertexNormals(); return g; };

export interface Put { ry?: number; rx?: number; rz?: number; s?: Surface; c?: number; /** How much the colour varies from piece to piece. */ v?: number }
export class Build {
  private parts = new Map<Surface, { pos: number[]; nor: number[]; col: number[] }>();
  private m = new Matrix4(); private q = new Quaternion(); private e = new Euler(); private p = new Vector3(); private one = new Vector3(1, 1, 1); private n = new Vector3(); private col = new Color(); private hsl = { h: 0, s: 0, l: 0 }; private count = 0;
  /** Moves everything that follows, for building a house once and placing it anywhere. */
  base: { x: number; y: number; z: number; ry: number; k: number } = { x: 0, y: 0, z: 0, ry: 0, k: 1 };
  at(x: number, y: number, z: number, ry: number, f: () => void, k = 1) { const was = this.base, c = Math.cos(was.ry), s = Math.sin(was.ry); this.base = { x: was.x + (x * c + z * s) * was.k, y: was.y + y * was.k, z: was.z + (z * c - x * s) * was.k, ry: was.ry + ry, k: was.k * k }; f(); this.base = was; }
  private add(g: BufferGeometry, x: number, y: number, z: number, scale: Vector3, colour: string | number, o: Put) {
    const surf = o.s ?? 'matte'; let t = this.parts.get(surf); if (!t) this.parts.set(surf, (t = { pos: [], nor: [], col: [] }));
    const b = this.base, c = Math.cos(b.ry), s = Math.sin(b.ry); this.e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0); this.q.setFromEuler(this.e); this.q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), b.ry));
    this.m.compose(this.p.set(b.x + (x * c + z * s) * b.k, b.y + y * b.k, b.z + (z * c - x * s) * b.k), this.q, scale.multiplyScalar(b.k));
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), v = o.v ?? 0.03; this.col.set(colour); this.col.getHSL(this.hsl); this.col.setHSL(this.hsl.h, this.hsl.s, Math.max(0, Math.min(1, this.hsl.l + (noise(++this.count * 1.37) - 0.5) * 2 * v)));
    for (let i = 0; i < pos.count; i++) { this.p.fromBufferAttribute(pos, i).applyMatrix4(this.m); t.pos.push(this.p.x, this.p.y, this.p.z); this.n.fromBufferAttribute(nor, i).divide(scale).applyQuaternion(this.q).normalize(); t.nor.push(this.n.x, this.n.y, this.n.z); t.col.push(this.col.r, this.col.g, this.col.b); }
    return this;
  }
  /** A box standing at `y`, centred over x and z. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: string | number, o: Put = {}) { const c = o.c ?? Math.min(0.05, Math.min(w, h, d) * 0.16), key = `b${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${c.toFixed(3)}`; return this.add(c ? shape(key, () => cut(w, h, d, c)) : shape('b', () => cut(1, 1, 1, 0.0001)), x, y + h / 2, z, c ? this.one.clone() : new Vector3(w, h, d), colour, o); }
  cyl(x: number, y: number, z: number, r: number, h: number, colour: string | number, o: Put & { top?: number; sides?: number } = {}) { const n = o.sides ?? 16, top = o.top ?? 1; return this.add(shape(`c${n},${top}`, () => new CylinderGeometry(top, 1, 1, n)), x, y + h / 2, z, new Vector3(r, h, r), colour, o); }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, colour: string | number, o: Put & { fine?: number } = {}) { const f = o.fine ?? 0; return this.add(f ? shape(`s${f}`, () => new SphereGeometry(1, f * 2, f)) : shape('i', () => { const g = new IcosahedronGeometry(1, 1); g.computeVertexNormals(); return g; }), x, y, z, new Vector3(rx, ry, rz), colour, o); }
  /** `y` is the eaves, `h` how far the ridge is above them. */
  roof(x: number, y: number, z: number, w: number, h: number, d: number, colour: string | number, o: Put = {}) { return this.add(shape('r', prism), x, y, z, new Vector3(w, h, d), colour, o); }
  done(): Group {
    const g = new Group(); prepareGlow();
    for (const [s, t] of this.parts) { const b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(new Float32Array(t.pos), 3)); b.setAttribute('normal', new BufferAttribute(new Float32Array(t.nor), 3)); b.setAttribute('color', new BufferAttribute(new Float32Array(t.col), 3)); b.computeBoundingSphere(); const m = new Mesh(b, surface(s)); m.castShadow = s !== 'glass' && s !== 'water'; m.receiveShadow = true; m.userData.surface = s; g.add(m); }
    return g;
  }
}

/* ---- Moving parts ---- */

const soft = new Map<string, BufferGeometry>();
/** A box with round edges, for figures. */
export function soap(w: number, h: number, d: number, r: number, fine = 3): BufferGeometry { const key = [w, h, d, r, fine].map((v) => v.toFixed(3)).join(); let g = soft.get(key); if (!g) { g = new RoundedBoxGeometry(w, h, d, fine, Math.min(r, w / 2.01, h / 2.01, d / 2.01)); soft.set(key, g); } return g; }
const paints = new Map<string, MeshPhysicalMaterial>();
/** The plastic a figure is made of. */
export function paint(colour: string, o: { rough?: number; metal?: number; glow?: number; clear?: number; opacity?: number } = {}): MeshPhysicalMaterial {
  const key = `${colour}|${o.rough ?? ''}|${o.metal ?? ''}|${o.glow ?? ''}|${o.clear ?? ''}|${o.opacity ?? ''}`; let m = paints.get(key);
  if (!m) { m = new MeshPhysicalMaterial({ color: colour, roughness: o.rough ?? 0.46, metalness: o.metal ?? 0, clearcoat: o.clear ?? 0.35, clearcoatRoughness: 0.4, ...(o.glow ? { emissive: colour, emissiveIntensity: o.glow } : null), ...(o.opacity ? { transparent: true, opacity: o.opacity } : null) }); paints.set(key, m); }
  return m;
}
export const solid = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0): Mesh => { const o = new Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
export const shade = (colour: string, by: number): string => { const c = new Color(colour), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); c.setHSL(h.h, h.s, Math.max(0, Math.min(1, h.l + by))); return `#${c.getHexString()}`; };
