import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, type Ring } from './shape.ts';

/** Everything that stands still is poured into one mesh for each material. That keeps a whole town at a handful of draw calls. */
export interface Turn { rx?: number; ry?: number; rz?: number; /** Radius of the edges. */ r?: number }
const shapes = new Map<string, BufferGeometry>();
/** Only what every material needs, with shared corners: a corner that is worked out once instead of six times is most of the speed of a town. */
export const plain = (g: BufferGeometry) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.clearGroups(); return g.index ? g : mergeVertices(g, 1e-5); };
/** Lays the texture on from the side a surface faces, in metres. */
export function wrap(g: BufferGeometry): BufferGeometry { const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i)), [a, b] = y > x && y > z ? [p.getX(i), p.getZ(i)] : x > z ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)]; uv[i * 2] = a; uv[i * 2 + 1] = b; } g.setAttribute('uv', new BufferAttribute(uv, 2)); return g; }
export const boxGeo = (w: number, h: number, d: number, r = 0.03) => { const q = Math.min(r, w * 0.49, h * 0.49, d * 0.49), key = `b${[w, h, d, q].map((v) => v.toFixed(3)).join()}`; let g = shapes.get(key); if (!g) { g = wrap(plain(q < 0.0135 ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, q))); shapes.set(key, g); } return g; };
export const tubeGeo = (r1: number, r2: number, h: number, n = 20) => { const key = `c${[r1, r2, h, n].map((v) => v.toFixed(3)).join()}`; let g = shapes.get(key); if (!g) { g = plain(new CylinderGeometry(r1, r2, h, n)); const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r2 * 6.28, uv.getY(i) * h); shapes.set(key, g); } return g; };
export const ballGeo = (n = 16) => { const key = `s${n}`; let g = shapes.get(key); if (!g) { g = plain(new SphereGeometry(1, n * 2, n)); shapes.set(key, g); } return g; };

export class Kit {
  private parts = new Map<Material, BufferGeometry[]>(); private stack: Matrix4[] = [new Matrix4()]; private q = new Quaternion(); private e = new Euler();
  /** Everything inside `f` is placed relative to this spot. */
  at(x: number, y: number, z: number, ry: number, f: () => void, o: Turn & { k?: number } = {}) { const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(o.rx ?? 0, ry, o.rz ?? 0, 'YXZ')), new Vector3(1, 1, 1).multiplyScalar(o.k ?? 1)); this.stack.push(this.stack.at(-1)!.clone().multiply(m)); f(); this.stack.pop(); }
  add(g: BufferGeometry, m: Material, x = 0, y = 0, z = 0, o: Turn & { s?: [number, number, number] } = {}) {
    const t = this.stack.at(-1)!.clone().multiply(new Matrix4().compose(new Vector3(x, y, z), this.q.setFromEuler(this.e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new Vector3(...(o.s ?? [1, 1, 1])))), c = plain(g.clone()).applyMatrix4(t); let l = this.parts.get(m); if (!l) this.parts.set(m, (l = [])); l.push(c); return this;
  }
  /** Stands at `y`, centred over x and z. */
  box(m: Material, x: number, y: number, z: number, w: number, h: number, d: number, o: Turn = {}) { return this.add(boxGeo(w, h, d, o.r), m, x, y + h / 2, z, o); }
  tube(m: Material, x: number, y: number, z: number, r: number, h: number, o: Turn & { top?: number; n?: number } = {}) { return this.add(tubeGeo(o.top ?? r, r, h, o.n), m, x, y + h / 2, z, o); }
  ball(m: Material, x: number, y: number, z: number, rx: number, ry = rx, rz = rx, n = 12) { return this.add(ballGeo(n), m, x, y, z, { s: [rx, ry, rz] }); }
  loft(m: Material, rings: Ring[], x = 0, y = 0, z = 0, o: Turn & { seg?: number; open?: boolean } = {}) { return this.add(loft(rings, o), m, x, y, z, o); }
  /** With `cell`, in metres, the mesh is cut into blocks. What is behind the camera or outside a shadow is then skipped as a whole. */
  done(cell = 0): Group {
    const g = new Group(), c = new Vector3(); for (const [m, list] of this.parts) {
      const blocks = new Map<string, BufferGeometry[]>(); for (const b of list) { let key = ''; if (cell) { b.computeBoundingBox(); b.boundingBox!.getCenter(c); key = `${Math.floor(c.x / cell)},${Math.floor(c.z / cell)}`; } const l = blocks.get(key); if (l) l.push(b); else blocks.set(key, [b]); }
      for (const l of blocks.values()) { const b = mergeGeometries(l, false)!; b.computeBoundingSphere(); const mesh = new Mesh(b, m); mesh.castShadow = !(m as { emissiveIntensity?: number }).emissiveIntensity || !m.userData.lamp; mesh.receiveShadow = true; g.add(mesh); }
    } return g;
  }
}
