import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, TorusGeometry, Vector3 } from 'three';
import { Kit, wrap } from './kit.ts';
import { clamp, mix } from './poses.ts';
import { loft, part, rounded, stuff } from './shape.ts';

const { sin, abs, max, min, hypot, PI } = Math;
/**
 * A hand as large as the sky. It is one piece of skin: soft shapes flow into each other, a net is laid over them once, and bones bend
 * it afterwards. It is a right hand, the wrist at the origin, fingers down, the palm towards +z. Wrist to fingertip is about two and a half.
 */
interface Bone { a: Vector3; b: Vector3; ra: number; rb: number; up: number; finger: number }
const LEN = [[0.5, 0.33, 0.25], [0.56, 0.37, 0.26], [0.52, 0.35, 0.25], [0.4, 0.26, 0.22]], X = [-0.345, -0.118, 0.108, 0.318], Y = [-1.0, -1.05, -1.02, -0.93], R = [0.11, 0.114, 0.109, 0.094];
const BONES: Bone[] = (() => {
  const out: Bone[] = []; for (let f = 0; f < 4; f++) { let y = Y[f], up = -1; for (let j = 0; j < 3; j++) { const l = LEN[f][j], r = R[f]; out.push({ a: new Vector3(X[f] * (1 + j * 0.2), y, 0), b: new Vector3(X[f] * (1 + (j + 1) * 0.2), y - l, 0), ra: r * (1 - j * 0.07), rb: r * (0.95 - j * 0.09), up, finger: f }); up = out.length - 1; y -= l; } }
  const t = [new Vector3(-0.26, -0.3, 0.1), new Vector3(-0.56, -0.62, 0.2), new Vector3(-0.72, -0.98, 0.24), new Vector3(-0.79, -1.26, 0.25)], r = [0.19, 0.145, 0.13, 0.105]; for (let j = 0; j < 3; j++) out.push({ a: t[j], b: t[j + 1], ra: r[j], rb: r[j + 1], up: j ? out.length - 1 : -1, finger: 4 }); return out;
})();
const smin = (a: number, b: number, k: number) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const along = (x: number, y: number, z: number, b: Bone): [number, number] => { const ux = b.b.x - b.a.x, uy = b.b.y - b.a.y, uz = b.b.z - b.a.z, t = clamp(((x - b.a.x) * ux + (y - b.a.y) * uy + (z - b.a.z) * uz) / (ux * ux + uy * uy + uz * uz)); return [hypot(x - b.a.x - ux * t, y - b.a.y - uy * t, z - b.a.z - uz * t), t]; };
const ball = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) => { const q = hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz); return (q - 1) * min(rx, ry, rz); };
function skin(x: number, y: number, z: number): number {
  const q = (w: number, h: number, d: number, r: number, cx: number, cy: number, cz: number) => { const a = abs(x - cx) - w + r, b = abs(y - cy) - h + r, c = abs(z - cz) - d + r; return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r; }; let d = q(0.43 - 0.05 * clamp(-y - 0.1), 0.5, 0.165, 0.15, -0.01, -0.58, -0.01);
  d = smin(d, q(0.3, 0.9, 0.2, 0.19, 0, 0.6, 0), 0.34); d = smin(d, ball(x, y, z, 0.27, -0.45, 0.1, 0.17, 0.4, 0.14), 0.16); for (let f = 0; f < 4; f++) d = smin(d, ball(x, y, z, X[f] * 0.98, Y[f] + 0.03, 0.09, 0.12, 0.11, 0.1), 0.12);
  // Knuckles and tendons, just enough to be seen when light falls across them.
  for (let f = 0; f < 4; f++) { d = smin(d, ball(x, y, z, X[f], Y[f] + 0.04, -0.07, 0.105, 0.12, 0.125), 0.12); const k = clamp((-y - 0.15) / 0.8), tx = mix(X[f] * 0.45, X[f], k); d = smin(d, hypot(x - tx, z + 0.128) - 0.026 + (y > -0.15 || y < Y[f] ? 0.3 : 0), 0.085); }
  let g = 9; for (let f = 0; f < 5; f++) { let e = 9; for (const b of BONES) if (b.finger === f) { const [l, t] = along(x, y, z, b); e = smin(e, l - mix(b.ra, b.rb, t) - 0.008 * sin(PI * t) * (z > 0 ? 1.4 : 0), 0.035); } g = f === 4 ? smin(g, e, 0.02) : smin(g, e, 0.022); if (f === 4) d = smin(d, e, 0.2); } return smin(d, g, 0.075);
}
/** A net over the surface where `f` is zero. */
function net(f: (x: number, y: number, z: number) => number, lo: number[], hi: number[], s: number): { pos: number[]; idx: number[] } {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / s) + 1), at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k), v = new Float32Array(n[0] * n[1] * n[2]), id = new Int32Array(v.length).fill(-1), pos: number[] = [], idx: number[] = []; for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) v[at(i, j, k)] = f(lo[0] + i * s, lo[1] + j * s, lo[2] + k * s);
  const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]]; for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) { const c = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => v[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]); let m = 0, x = 0, y = 0, z = 0; for (const [a, b] of E) if (c[a] < 0 !== c[b] < 0) { const t = c[a] / (c[a] - c[b]); x += mix(a & 1, b & 1, t); y += mix((a >> 1) & 1, (b >> 1) & 1, t); z += mix(a >> 2, b >> 2, t); m++; } if (!m) continue; id[at(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / m) * s, lo[1] + (j + y / m) * s, lo[2] + (k + z / m) * s); }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const a = v[at(i, j, k)] < 0; if (a !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !a); if (a !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !a); if (a !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !a); } return { pos, idx };
}
/** The net and how much each bone pulls at each point of it. Worked out once for all hands. */
let made: { pos: Float32Array; idx: number[]; who: Int16Array; how: Float32Array; uv: Float32Array } | null = null;
function rest() {
  if (made) return made; const { pos, idx } = net(skin, [-1.0, -2.4, -0.42], [0.6, 1.0, 0.5], 0.03), n = pos.length / 3, who = new Int16Array(n * 3), how = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const [x, y, z] = pos.slice(i * 3, i * 3 + 3), w: [number, number][] = []; let near = 9, mine = -1; BONES.forEach((b) => { const q = along(x, y, z, b)[0]; if (q < near) { near = q; mine = b.finger; } }); const palm = mine === 4 ? max(0.02, hypot(max(abs(x) - 0.3, 0), max(abs(y + 0.45) - 0.5, 0), z * 0.4)) : max(0.02, y - Y[max(0, mine)] > 0 ? 0.02 : Y[max(0, mine)] - y); w.push([-1, palm]); BONES.forEach((b, j) => { if (b.finger !== mine) return; const [q, t] = along(x, y, z, b), L = b.a.distanceTo(b.b), past = max(0, -((x - b.a.x) * (b.b.x - b.a.x) + (y - b.a.y) * (b.b.y - b.a.y) + (z - b.a.z) * (b.b.z - b.a.z)) / L); w.push([j, max(0.02, (t <= 0 ? past : t >= 1 ? q - b.rb * 0.5 : 0.02))]); }); const s = w.map(([j, q]): [number, number] => [j, q ** -3]).sort((a, b) => b[1] - a[1]).slice(0, 3), sum = s.reduce((m, q) => m + q[1], 0); s.forEach(([j, q], m) => { who[i * 3 + m] = j; how[i * 3 + m] = q / sum; }); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals(); wrap(g); return (made = { pos: new Float32Array(pos), idx, who, how, uv: (g.getAttribute('uv') as BufferAttribute).array as Float32Array });
}
export class Giant {
  readonly root = new Group(); private mesh: Mesh; private bones: Group[] = []; private key = '';
  constructor(o: { skin: string; rings?: boolean; sleeve: string; kind: string; trim?: string }) {
    const r = rest(), g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(r.pos.slice(), 3)); g.setAttribute('uv', new BufferAttribute(r.uv, 2)); g.setIndex(r.idx); g.computeVertexNormals(); this.mesh = new Mesh(g, stuff(o.skin, 'skin', { sheen: 0.3, clear: 0.05, bump: 1.3, glow: 0.2 })); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.root.add(this.mesh);
    for (const b of BONES) { const q = new Group(), p = b.up < 0 ? null : BONES[b.up]; q.position.copy(b.a); if (p) q.position.sub(p.a); (p ? this.bones[b.up] : this.root).add(q); this.bones.push(q); }
    const nail = stuff('#dcae94', null, { rough: 0.22, clear: 0.9 }), steel = stuff('#dfe3ea', null, { rough: 0.16, metal: 1 }); BONES.forEach((b, i) => { if (i % 3 !== 2) return; const d = b.b.clone().sub(b.a), w = b.rb, n = part(loft(rounded(w * 1.85, w * 1.36, 0.05, 0.023, 2.5), { seg: 26 }), nail), h = new Group(); h.position.copy(d).multiplyScalar(0.62); h.rotation.z = Math.atan2(d.x, -d.y); if (b.finger === 4) h.rotation.y = 0.9; n.position.set(0, -w * 0.9, -w * 0.97); n.rotation.x = 0.1; h.add(n); this.bones[i].add(h); });
    if (o.rings) for (const [f, k] of [[0, 1.25], [2, 2.1], [3, 1.25]] as const) { const t = new Mesh(new TorusGeometry(R[f] * 1.07, 0.034, 14, 44), steel); t.rotation.x = PI / 2; t.position.y = -LEN[f][0] * 0.5; t.scale.z = k; t.castShadow = t.receiveShadow = true; this.bones[f * 3].add(t); }
    // The sleeve it comes out of.
    const k = new Kit(), m = stuff(o.sleeve, o.kind, { clear: o.kind === 'rubber' ? 0.5 : 0.22, bump: 1.3, sheen: 0.4 }), fold = (a: number, v: number) => 0.03 * sin(a * 3 + v * 9) + 0.016 * sin(a * 7 - v * 14); k.add(loft([{ y: 0.5, w: 0.7, d: 0.56, n: 2.5 }, { y: 0.34, w: 0.94, d: 0.8, n: 2.5 }, { y: 0.3, w: 1.04, d: 0.92, n: 2.5 }, { y: 0.34, w: 1.12, d: 1.0, n: 2.5 }, { y: 0.8, w: 1.14, d: 1.02, n: 2.5 }, { y: 1.6, w: 1.2, d: 1.08, n: 2.5 }, { y: 2.6, w: 1.32, d: 1.2, n: 2.5 }, { y: 4, w: 1.5, d: 1.36, n: 2.5 }, { y: 7, w: 1.8, d: 1.6, n: 2.5 }], { seg: 64, bulge: fold }), m);
    if (o.trim) { const t = stuff(o.trim, null, { rough: 0.2, metal: 1 }); for (const y of [0.4, 0.92]) k.add(loft([{ y: y - 0.02, w: 1.12, d: 1, n: 2.5 }, { y, w: 1.19, d: 1.07, n: 2.5 }, { y: y + 0.03, w: 1.12, d: 1, n: 2.5 }], { seg: 64, open: true, bulge: fold }), t); } this.root.add(k.done()); this.root.visible = false; this.pinch(0);
  }
  /** 0 is an open hand, 1 holds something small between thumb and first finger. `spread` opens the fingers like a fan. */
  pinch(k: number, spread = 0) {
    const key = `${k.toFixed(3)} ${spread.toFixed(3)}`; if (key === this.key) return; this.key = key; const set = (i: number, x: number, z: number, y = 0) => this.bones[i].rotation.set(x, y, z);
    for (let f = 0; f < 4; f++) { const a = [0.72, 0.2, 0.02, -0.1][f] * k + 0.1, b = [0.8, 0.32, 0.18, 0.12][f] * k + 0.14; set(f * 3, -a, (f - 1.45) * (-0.07 + 0.15 * spread) + (f ? 0 : -0.06 * k)); set(f * 3 + 1, -b, 0); set(f * 3 + 2, -b * 0.62, 0); } set(12, -0.3 * k, 0.1 * k - 0.15 * spread, 0.85 * k); set(13, -0.12 - 0.22 * k, 0.28 * k); set(14, -0.12 - 0.3 * k, 0.16 * k);
    const r = rest(), m: Matrix4[] = []; BONES.forEach((b, i) => { const q = this.bones[i]; q.updateMatrix(); m.push(b.up < 0 ? q.matrix.clone() : m[b.up].clone().multiply(q.matrix)); }); const e = m.map((q, i) => q.clone().multiply(new Matrix4().makeTranslation(-BONES[i].a.x, -BONES[i].a.y, -BONES[i].a.z)).elements), p = this.mesh.geometry.getAttribute('position') as BufferAttribute, to = p.array as Float32Array;
    for (let i = 0; i < p.count; i++) { const x = r.pos[i * 3], y = r.pos[i * 3 + 1], z = r.pos[i * 3 + 2]; let a = 0, b = 0, c = 0; for (let j = 0; j < 3; j++) { const w = r.how[i * 3 + j], q = r.who[i * 3 + j]; if (!w) continue; if (q < 0) { a += x * w; b += y * w; c += z * w; } else { const t = e[q]; a += (t[0] * x + t[4] * y + t[8] * z + t[12]) * w; b += (t[1] * x + t[5] * y + t[9] * z + t[13]) * w; c += (t[2] * x + t[6] * y + t[10] * z + t[14]) * w; } } to[i * 3] = a; to[i * 3 + 1] = b; to[i * 3 + 2] = c; } p.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
  }
  /** Between the fingertips, in the world. */
  tip(): Vector3 { this.root.updateMatrixWorld(true); const end = (i: number) => this.bones[i].localToWorld(BONES[i].b.clone().sub(BONES[i].a)); return end(2).lerp(end(14), 0.5); }
}

