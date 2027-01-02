import { BackSide, BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Mesh, Quaternion, Vector3, SphereGeometry, type Material, type Object3D } from 'three';
import { Drip, Mane } from './drip.ts';
import { Face, FACE, type FaceKind, type FaceState } from './face.ts';
import { babble, blink, type Limb, type Pose } from './poses.ts';
import { plain, wrap } from './kit.ts';
import { lock, loft, part, rounded, stuff, type Ring } from './shape.ts';

/** How one person is built and dressed. Lengths in metres. */
export interface Build {
  leg: number; torso: number; head: { w: number; h: number; d: number; n: number };
  /** Width and depth at the shoulders and at the hips. */
  chest: [number, number]; hips: [number, number];
  arm: number; thick: number;
  skin: string; hair: string; hairStyle: 'bangs' | 'short' | 'bun' | 'long' | 'curly' | 'mane' | 'none';
  outfit: 'raincoat' | 'sweater' | 'coat' | 'dress' | 'overalls' | 'longcoat'; top: string; bottom: string; boots: string; accent: string;
  hat: 'none' | 'hood' | 'beanie' | 'cap' | 'sou' | 'wide' | 'bandana'; hatColour: string;
  scarf?: string; beard?: string; face: FaceKind; fine?: boolean; /** Pixels along the side of the drawn face, for pictures that go very close. */ sharp?: number; /** A baker's apron. */ apron?: string;
}
export const KID: Pick<Build, 'leg' | 'torso' | 'head' | 'chest' | 'hips' | 'arm' | 'thick'> = { leg: 0.34, torso: 0.4, head: { w: 0.44, h: 0.4, d: 0.4, n: 3.4 }, chest: [0.34, 0.24], hips: [0.36, 0.27], arm: 0.37, thick: 0.115 };
export const ADULT: typeof KID = { leg: 0.66, torso: 0.6, head: { w: 0.42, h: 0.42, d: 0.39, n: 3.6 }, chest: [0.52, 0.3], hips: [0.44, 0.3], arm: 0.6, thick: 0.15 };

const DARK = '#15161c', BACK = new Vector3(0.3, 0, -1);
interface Arm { root: Group; fore: Group; hand: Hand }
interface Leg { root: Group; shin: Group; thigh: number; calf: number }

/** A hand with fingers that close. Hands carry half of the acting, so every figure near the camera gets real ones. */
export class Hand {
  readonly root = new Group(); readonly grip = new Group(); readonly joints: Group[] = []; private tips: Group[] = []; private thumb = new Group(); private thumbTip = new Group();
  constructor(size: number, skin: Material, side: number, fine: boolean) {
    const s = size, palm = part(loft(rounded(s * 0.95, s * 0.95, s * 0.5, s * 0.2, 3), { seg: 20 }), skin, 0, -s * 0.95, 0); this.root.add(palm); this.grip.position.set(0, -s * 0.95, s * 0.3); this.root.add(this.grip);
    const finger = (len: number, r: number) => loft(rounded(len, r * 2, r * 2, r * 0.95, 2.2), { seg: fine ? 14 : 8 });
    for (let i = 0; i < 4; i++) { const r = s * (i === 3 ? 0.105 : 0.125), len = s * [0.44, 0.5, 0.47, 0.36][i], j = new Group(), t = new Group(); j.position.set((i - 1.5) * s * 0.235 * -side, -s * 0.88, 0); const a = part(finger(len + r, r), skin); a.rotation.x = Math.PI; j.add(a); t.position.y = -len; const b = part(finger(len * 0.85 + r, r * 0.95), skin); b.rotation.x = Math.PI; t.add(b); j.add(t); this.root.add(j); this.joints.push(j); this.tips.push(t); }
    const r = s * 0.145, a = part(finger(s * 0.48, r), skin), b = part(finger(s * 0.42, r * 0.95), skin); a.rotation.x = b.rotation.x = Math.PI; this.thumb.position.set(side * s * 0.4, -s * 0.3, s * 0.12); this.thumb.rotation.set(-0.5, 0, side * 0.75); this.thumbTip.position.y = -s * 0.38; this.thumb.add(a); this.thumbTip.add(b); this.thumb.add(this.thumbTip); this.root.add(this.thumb);
  }
  /** 0 is flat, 1 a fist. */
  curl(k: number, thumb = k, ahead = 0) { this.joints.forEach((j, i) => { j.rotation.x = -(0.12 + k * 1.35 + i * 0.03); }); this.tips.forEach((t) => { t.rotation.x = -(0.14 + k * 1.5); }); this.thumb.rotation.x = -0.5 - thumb * 0.5; this.thumbTip.rotation.x = -thumb * 0.8; this.thumb.rotation.y = ahead; }
}

export class Figure {
  readonly root = new Group(); readonly body = new Group(); readonly hips = new Group(); readonly chest = new Group(); readonly neck = new Group(); readonly head = new Group();
  readonly armL: Arm; readonly armR: Arm; readonly legL: Leg; readonly legR: Leg; /** Coat, chains, glasses and hair of somebody who dresses up. */ readonly drip: Drip | null = null; private mane: Mane | null = null; readonly face: Face; readonly height: number; private coat: Group | null = null; private tail: Object3D | null = null;
  readonly b: Build; readonly seed: number;
  constructor(b: Build, seed = 1) {
    this.b = b; this.seed = seed; this.height = b.leg + b.torso + b.head.h + 0.02; this.root.add(this.body); this.body.add(this.hips); this.hips.add(this.chest); this.chest.add(this.neck); this.neck.position.y = b.torso + 0.01; this.neck.add(this.head);
    const skin = stuff(b.skin, 'skin', { sheen: 0.25, clear: 0.12, bump: b.outfit === 'longcoat' ? 0.35 : 1 }), seg = b.fine ? 64 : 32; this.face = new Face(b.face, b.head, b.sharp);
    this.torso(seg); this.headOf(skin, seg); this.armL = this.arm(1, skin); this.armR = this.arm(-1, skin); this.legL = this.leg(1); this.legR = this.leg(-1); if (b.outfit === 'longcoat') this.drip = new Drip(this);
  }
  private cloth(): { colour: string; kind: string; o: Parameters<typeof stuff>[2] } { const { b } = this; return b.outfit === 'longcoat' ? { colour: '#1d2028', kind: 'cloth', o: { clear: 0.22, bump: 1.1, rough: 0.82, sheen: 0.55 } } : b.outfit === 'raincoat' ? { colour: b.top, kind: 'rubber', o: { clear: 0.55, bump: 1.2 } } : b.outfit === 'sweater' || b.outfit === 'overalls' ? { colour: b.top, kind: 'knit', o: { sheen: 0.5, bump: 1.3 } } : { colour: b.top, kind: 'cloth', o: { sheen: 0.3 } }; }
  private torso(seg: number) {
    const { b } = this, [cw, cd] = b.chest, [hw, hd] = b.hips, c = b.outfit === 'longcoat' ? { colour: b.top, kind: 'rib', o: { sheen: 0.5, bump: 1.2 } } : this.cloth(), m = stuff(c.colour, c.kind, c.o), T = b.torso, long = b.outfit === 'raincoat' ? 0.17 : b.outfit === 'coat' ? 0.34 : b.outfit === 'dress' ? b.leg * 0.72 : 0, flare = b.outfit === 'raincoat' ? 1.42 : b.outfit === 'dress' ? 1.5 : 1.16, rings: Ring[] = [];
    const end = -long * (T / 0.4);
    if (long) { rings.push({ y: end, w: hw * flare * 0.96, d: hd * flare * 0.96 }, { y: end - 0.004, w: hw * flare, d: hd * flare }, { y: end + 0.012, w: hw * flare * 1.012, d: hd * flare * 1.012 }); for (let i = 1; i <= 5; i++) { const k = i / 6; rings.push({ y: end * (1 - k), w: hw * (flare + (1.06 - flare) * k ** 0.9), d: hd * (flare + (1.06 - flare) * k ** 0.9) }); } } else rings.push({ y: -0.012, w: hw * 0.92, d: hd * 0.92 }, { y: -0.02, w: hw * 1.0, d: hd * 1.0 }, { y: 0.01, w: hw * 1.06, d: hd * 1.07 });
    for (let i = 1; i <= 8; i++) { const k = i / 8, puff = Math.sin(k * Math.PI) * 0.06; rings.push({ y: T * 0.8 * k, w: hw * 1.06 + (cw - hw * 1.06) * k + cw * puff * 0.5, d: hd * 1.06 + (cd - hd * 1.06) * k + cd * puff, n: 3.2 }); }
    for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI / 2; rings.push({ y: T * (0.8 + 0.2 * Math.sin(a)), w: cw * (0.48 + 0.52 * Math.cos(a) ** 0.8), d: cd * (0.66 + 0.34 * Math.cos(a) ** 0.8), n: 3 - i * 0.1 }); }
    const coat = new Group(), body = part(loft(rings, { seg, open: !!long }), m); coat.add(body); this.chest.add(coat); this.coat = coat;
    if (long) { const inside = part(loft(rings.slice(1, 10).map((r) => ({ ...r, w: r.w * 0.965, d: r.d * 0.965 })), { seg, open: true }), lining(b.top)); coat.add(inside); }
    const button = (x: number, y: number, z: number, r: number, col: string, metal = 0) => { const g = part(loft(rounded(r * 0.7, r * 2, r * 2, r * 0.3, 2), { seg: 18 }), stuff(col, null, { rough: 0.25, metal, clear: 0.6 }), x, y, z); g.rotation.x = Math.PI / 2 - 0.02; coat.add(g); return g; };
    if (b.outfit === 'raincoat') {
      // The flap in front, its snaps, and two pockets with lids.
      const front = (y: number) => { const k = y < 0 ? y / end : 0; return (hd * (y < 0 ? 1.06 + (flare - 1.06) * k ** 1.1 : 1.1)) / 2; };
      const flap = part(loft([0, 1, 2, 3, 4, 5, 6].map((i) => { const y = end + 0.02 + ((T * 0.84 - end) * i) / 6; return { y, w: 0.075, d: 0.012, n: 5, z: y > T * 0.6 ? cd * 0.5 + 0.004 - (y - T * 0.6) * 0.12 : front(y) + 0.004 }; }), { seg: 20 }), m); coat.add(flap);
      for (let i = 0; i < 4; i++) { const y = T * 0.66 - i * T * 0.27; button(0.012, y, (y > T * 0.6 ? cd * 0.5 : front(y)) + 0.01, 0.0135, '#20242c', 0.1); }
      for (const s of [-1, 1]) { const y = -0.015, z = front(y) - 0.012, p = part(loft(rounded(0.095, 0.115, 0.03, 0.012, 5), { seg: 24 }), m, s * hw * 0.37, y - 0.07, z); p.rotation.y = s * 0.26; p.rotation.x = -0.1; coat.add(p); const lid = part(loft(rounded(0.036, 0.126, 0.036, 0.01, 5), { seg: 24 }), m, s * hw * 0.37, y + 0.012, z + 0.001); lid.rotation.y = s * 0.26; lid.rotation.x = -0.1; coat.add(lid); }
      const hem = part(loft([{ y: end + 0.02, w: hw * flare * 1.0, d: hd * flare * 1.0 }, { y: end + 0.022, w: hw * flare * 1.016, d: hd * flare * 1.016 }, { y: end + 0.03, w: hw * flare * 1.0, d: hd * flare * 1.0 }], { seg, open: true }), m); coat.add(hem);
    }
    if (b.outfit === 'overalls') { const o = stuff(b.bottom, 'cloth', { sheen: 0.2 }); coat.add(part(loft([{ y: -0.02, w: hw * 1.09, d: hd * 1.1 }, { y: T * 0.34, w: hw * 1.1, d: hd * 1.14 }, { y: T * 0.37, w: hw * 1.08, d: hd * 1.12 }], { seg, open: true }), o)); const bib = part(loft(rounded(T * 0.36, cw * 0.56, 0.03, 0.02, 5), { seg: 28 }), o, 0, T * 0.34, cd * 0.52); bib.rotation.x = -0.05; coat.add(bib); for (const s of [-1, 1]) { coat.add(part(lock([[s * cw * 0.22, T * 0.68, cd * 0.53], [s * cw * 0.25, T * 0.96, cd * 0.3], [s * cw * 0.2, T * 0.95, -cd * 0.3], [s * cw * 0.1, T * 0.5, -cd * 0.56]], () => 0.02, { flat: 0.4 }), o)); button(s * cw * 0.22, T * 0.68, cd * 0.56, 0.018, '#c9a24a', 0.9); } }
    if (b.outfit === 'coat') for (const s of [-1, 1]) for (let i = 0; i < 3; i++) button(s * cw * 0.14, T * (0.62 - i * 0.24), cd * 0.56, 0.018, '#c9a24a', 0.9);
    if (b.outfit === 'sweater') { const hem = part(loft([{ y: -0.03, w: hw * 1.04, d: hd * 1.04 }, { y: -0.02, w: hw * 1.09, d: hd * 1.1 }, { y: 0.03, w: hw * 1.1, d: hd * 1.11 }, { y: 0.045, w: hw * 1.06, d: hd * 1.07 }], { seg, open: true }), stuff(b.top, 'rib', { sheen: 0.5 })); coat.add(hem); }
    if (b.apron) { const o = stuff(b.apron, 'cloth', { sheen: 0.3 }), bib = part(loft(rounded(T * 0.5, cw * 0.62, 0.018, 0.008, 6), { seg: 32 }), o, 0, T * 0.3, cd * 0.545); bib.rotation.x = -0.04; coat.add(bib); coat.add(part(loft([{ y: -b.leg * 0.46, w: hw * 1.24, d: hd * 1.34, n: 3 }, { y: -b.leg * 0.2, w: hw * 1.16, d: hd * 1.24, n: 3 }, { y: T * 0.3, w: hw * 1.13, d: hd * 1.16, n: 3.2 }, { y: T * 0.33, w: hw * 1.1, d: hd * 1.12, n: 3.2 }], { seg, open: true }), twoSided(o))); for (const s of [-1, 1]) coat.add(part(lock([[s * cw * 0.27, T * 0.78, cd * 0.56], [s * cw * 0.27, T * 0.98, cd * 0.34], [s * cw * 0.2, T * 1.0, -cd * 0.1]], () => 0.012, { flat: 0.35 }), o)); }
    if (b.outfit === 'longcoat') coat.add(part(loft([{ y: T * 0.9, w: cw * 0.56, d: cd * 0.94, n: 2.4 }, { y: T * 1.02, w: cw * 0.5, d: cd * 0.86, n: 2.4 }, { y: T * 1.05, w: cw * 0.46, d: cd * 0.8, n: 2.4 }], { seg: 40 }), stuff(b.top, 'rib', { sheen: 0.5, bump: 1.4 }))); if (b.scarf) this.scarf(b.scarf, seg);
  }
  private scarf(colour: string, seg: number) {
    const { b } = this, m = stuff(colour, 'knit', { sheen: 0.6, bump: 1.5 }), w = Math.max(b.chest[0] * 0.74, b.head.w * 0.74), d = Math.max(b.chest[1] * 0.98, b.head.d * 0.74), y = b.torso * 0.93, r = b.thick * 0.42;
    for (const [dy, k, t] of [[0, 1, 0.05], [r * 1.25, 0.92, -0.07]] as const) { const pts: [number, number, number][] = []; for (let i = 0; i <= 16; i++) { const a = (i / 16) * 6.283; pts.push([Math.sin(a) * w * 0.5 * k, y + dy + Math.sin(a + 1) * t * 0.3, Math.cos(a) * d * 0.5 * k]); } this.chest.add(part(lock(pts, () => r, { steps: 56, seg: 16 }), m)); }
    const knot = part(loft(rounded(r * 2.3, r * 2.7, r * 1.9, r * 0.7, 2.8), { seg: 24 }), m, b.chest[0] * 0.2, y - r * 0.9, d * 0.5 + r * 0.25); knot.rotation.z = 0.16; this.chest.add(knot); const end = new Group(); end.position.set(b.chest[0] * 0.2, y - r * 0.2, d * 0.5 + r * 0.6); const h = b.torso * 0.56, piece = part(loft(rounded(h, r * 2.5, r * 0.95, r * 0.3, 4), { seg: 24 }), m, 0, -h, 0); end.add(piece);
    for (let i = 0; i < 6; i++) end.add(part(lock([[(i - 2.5) * r * 0.42, -h + 0.005, 0], [(i - 2.5) * r * 0.45, -h - r * 0.5, 0.002], [(i - 2.5) * r * 0.5, -h - r * 0.95, 0]], (k) => r * 0.17 * (1 - k * 0.4), { seg: 6, steps: 4 }), m));
    void seg; this.chest.add(end); this.tail = end;
  }
  private headOf(skin: Material, seg: number) {
    const { b } = this, { w, h, d, n } = b.head; this.head.add(part(loft(rounded(h, w, d, Math.min(w, d) * 0.26, n, { bottom: b.outfit === 'longcoat' ? 0.86 : 1 }), { seg }), skin)); this.head.add(this.face.mesh);
    const nose = part(loft(rounded(0.05 * w / 0.44, 0.06 * w / 0.44, 0.05 * w / 0.44, 0.02, 2.4), { seg: 20 }), skin, 0, h * 0.4, d * 0.5 - 0.004); nose.name = 'nose'; this.head.add(nose);
    if (b.hat !== 'hood') for (const s of [-1, 1]) { const ear = part(new SphereGeometry(1, 20, 14), skin, s * w * 0.5, h * 0.48, -0.01); ear.scale.set(0.028, 0.05, 0.036); this.head.add(ear); }
    this.hairOf(); this.hatOf(seg);
    if (b.beard) { const m = stuff(b.beard, null, { rough: 0.75, sheen: 0.5 }), R = h * 0.5; for (let i = 0; i < 15; i++) { const a = (i / 14 - 0.5) * 2.9, x = Math.sin(a) * w * 0.47, z = Math.cos(a) * d * 0.47, l = R * (0.5 + 0.55 * Math.cos(a * 0.8)); this.head.add(part(lock([[x, h * 0.28, z], [x * 1.08, h * 0.1, z * 1.1], [x * 0.9, h * 0.1 - l * 0.55, z * 1.08], [x * 0.6, h * 0.05 - l, z * 0.95]], (k) => 0.045 * (1 - k ** 2.2) + 0.006), m)); } for (const s of [-1, 1]) this.head.add(part(lock([[0, h * 0.3, d * 0.51], [s * w * 0.13, h * 0.29, d * 0.52], [s * w * 0.26, h * 0.2, d * 0.49]], (k) => 0.026 * (1 - k * 0.75)), m)); }
  }
  private hairOf() {
    const { b } = this, { w, h, d } = b.head; if (b.hairStyle === 'none') return; if (b.hairStyle === 'mane') { this.mane = new Mane(this.head, b.head, b.hair, shadeOf(b.hair, 0.7)); return; } const m = stuff(b.hair, null, { rough: 0.42, clear: 0.25, sheen: 0.4 }), under = b.hat === 'beanie' || b.hat === 'cap' || b.hat === 'sou' || b.hat === 'wide', add = (p: [number, number, number][], r: number, flat = 0.55) => this.head.add(part(lock(/* What is under a hat stays under it. */ under ? p.map(([x, y, z]): [number, number, number] => { const k = Math.max(0, Math.min(1, (y / h - 0.66) / 0.16)); return [x * (1 - 0.2 * k), Math.min(y, h * 0.98), z * (1 - 0.2 * k)]; }) : p, (k) => r * Math.sin(Math.PI * Math.min(1, 0.16 + k * 0.84)) ** 0.7 + 0.002, { flat, steps: 16, seg: 12 }), m));
    if (b.hairStyle === 'bangs') { for (let i = 0; i < 7; i++) { const x = (i / 6 - 0.5) * w * 0.86, z = d * 0.5 * (1 - Math.abs(2 * x / w) ** 3.4) ** 0.3; add([[x * 0.75 - 0.02, h * 1.0, d * 0.3], [x - 0.01, h * 0.96, z + 0.02], [x + 0.006, h * 0.84, z + 0.026], [x + 0.028, h * (0.74 - 0.035 * Math.abs(i - 2)), z + 0.014]], 0.044); } for (const s of [-1, 1]) add([[s * w * 0.4, h * 0.95, d * 0.3], [s * w * 0.49, h * 0.75, d * 0.36], [s * w * 0.485, h * 0.45, d * 0.38], [s * w * 0.44, h * 0.16, d * 0.37]], 0.036); return; }
    // A cap of hair under everything, and locks that fall over it.
    const cap = part(loft([{ y: h * 0.52, w: w * 1.05, d: d * 0.9, z: -d * 0.1 }, { y: h * 0.8, w: w * 1.08, d: d * 1.02, z: -d * 0.05 }, { y: h * 0.95, w: w * 1.04, d: d * 1.0, z: -d * 0.03 }, { y: h * 1.04, w: w * 0.9, d: d * 0.86 }, { y: h * 1.08, w: w * 0.5, d: d * 0.5 }], { seg: 40 }), m); this.head.add(cap);
    for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.3, x = Math.sin(a) * w * 0.5, z = Math.cos(a) * d * 0.52; add([[x * 0.2 - 0.03, h * 1.07, -d * 0.1], [x * 0.7, h * 1.1, z * 0.6], [x * 1.05, h * 0.98, z * 1.06], [x * 1.08 + 0.02, h * 0.8, z * 1.07]], 0.058, 0.6); }
    for (let i = 0; i < 9; i++) { const a = Math.PI + (i / 8 - 0.5) * 2.9, x = Math.sin(a) * w * 0.52, z = Math.cos(a) * d * 0.54, low = b.hairStyle === 'long' ? -0.35 : b.hairStyle === 'bun' ? 0.3 : 0.16; add([[x * 0.3, h * 1.05, z * 0.3], [x * 1.02, h * 0.9, z * 1.02], [x * 1.08, h * 0.5, z * 1.07], [x * 1.0, h * low, z * 1.02]], 0.062, 0.6); }
    if (b.hairStyle === 'bun') { const g = part(new SphereGeometry(1, 28, 20), m, 0, h * 1.12, -d * 0.3); g.scale.setScalar(w * 0.27); this.head.add(g); for (let i = 0; i < 5; i++) { const a = i * 1.257; add([[Math.cos(a) * w * 0.24, h * 1.02, -d * 0.3 + Math.sin(a) * w * 0.24], [Math.cos(a + 0.5) * w * 0.3, h * 1.14, -d * 0.3 + Math.sin(a + 0.5) * w * 0.3], [Math.cos(a + 1.1) * w * 0.12, h * 1.38, -d * 0.3 + Math.sin(a + 1.1) * w * 0.12]], 0.035); } }
    if (b.hairStyle === 'curly') for (let i = 0; i < 46; i++) { const a = i * 2.4, k = (i + 0.5) / 46, y = h * (0.45 + k * 0.72), r = Math.cos(Math.max(0, k - 0.25) * 1.9) * 0.56; if (Math.cos(a) > 0.35 && y < h * 0.86) continue; const g = part(new SphereGeometry(1, 14, 10), m, Math.sin(a) * w * r, y, Math.cos(a) * d * r - 0.01); g.scale.setScalar(w * (0.13 + 0.03 * Math.sin(i * 7))); this.head.add(g); }
  }
  private hatOf(seg: number) {
    const { b } = this, { w, h, d } = b.head, col = b.hatColour;
    if (b.hat === 'hood') {
      const m = stuff(col, 'rubber', { clear: 0.55, bump: 1.2 }), rings: Ring[] = [], W = w * 1.17, H = h * 1.24; for (let i = 0; i <= 4; i++) rings.push({ y: i * d * 0.2, w: W * (1 - 0.012 * i), d: H * (1 - 0.01 * i), n: 3 }); for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; rings.push({ y: d * 0.8 + Math.sin(a) * d * 0.36, w: W * 0.95 * Math.cos(a) ** 0.7 + 1e-3, d: H * 0.96 * Math.cos(a) ** 0.7 + 1e-3, n: 3 - i * 0.08, z: -Math.sin(a) * 0.03 }); }
      const shell = part(wrap(plain(loft(rings, { seg, open: true }))), m), inside = part(loft(rings.slice(0, 11).map((r) => ({ ...r, w: r.w * 0.955, d: r.d * 0.955 })), { seg, open: true }), lining(col)), g = new Group(); g.add(shell, inside); g.rotation.x = -Math.PI / 2; g.position.set(0, h * 0.5, d * 0.5); this.head.add(g);
      const rim: [number, number, number][] = []; for (let i = 0; i <= 40; i++) { const a = (i / 40) * 6.283, c = Math.cos(a), s = Math.sin(a), n = 3; rim.push([Math.sign(s) * Math.abs(s) ** (2 / n) * W * 0.49, h * 0.5 + Math.sign(c) * Math.abs(c) ** (2 / n) * H * 0.49, d * 0.5]); } this.head.add(part(lock(rim, () => 0.0135, { steps: 90, seg: 10 }), m));
      // A small peak keeps the rain off the eyes. It grows out of the rim.
      this.head.add(part(peak(W * 0.495, H * 0.495, d * 0.17), m, 0, h * 0.5, d * 0.5));
    } else if (b.hat === 'beanie') {
      const m = stuff(col, 'knit', { sheen: 0.6, bump: 1.5 }); this.head.add(part(loft([{ y: h * 0.7, w: w * 1.1, d: d * 1.12 }, { y: h * 0.98, w: w * 1.13, d: d * 1.14 }, { y: h * 1.14, w: w * 1.0, d: d * 1.0 }, { y: h * 1.25, w: w * 0.7, d: d * 0.7, n: 2.6 }, { y: h * 1.3, w: w * 0.3, d: d * 0.3, n: 2 }], { seg }), m), part(loft([{ y: h * 0.66, w: w * 1.1, d: d * 1.12 }, { y: h * 0.67, w: w * 1.17, d: d * 1.19 }, { y: h * 0.84, w: w * 1.18, d: d * 1.2 }, { y: h * 0.86, w: w * 1.1, d: d * 1.12 }], { seg, open: true }), stuff(col, 'rib', { sheen: 0.6 }))); const pom = new Group(); for (let i = 0; i < 70; i++) { const a = i * 2.399, y = 1 - (i + 0.5) / 35, r = Math.sqrt(Math.max(0, 1 - y * y)), R = w * 0.15; pom.add(part(lock([[0, 0, 0], [Math.cos(a) * r * R, y * R, Math.sin(a) * r * R]], (k) => 0.008 + k * 0.005, { seg: 5, steps: 2 }), stuff(b.accent, null, { rough: 0.9, sheen: 0.8 }))); } pom.position.y = h * 1.36; this.head.add(pom);
    } else if (b.hat === 'cap' || b.hat === 'sou' || b.hat === 'wide') {
      const m = stuff(col, b.hat === 'sou' ? 'rubber' : 'cloth', b.hat === 'sou' ? { clear: 0.5 } : { sheen: 0.3 }), brim = b.hat === 'wide' ? 1.85 : 1.5; this.head.add(part(loft([{ y: h * 0.8, w: w * 1.1, d: d * 1.12 }, { y: h * 1.02, w: w * 1.1, d: d * 1.1 }, { y: h * 1.2, w: w * 0.92, d: d * 0.92 }, { y: h * 1.28, w: w * 0.5, d: d * 0.5, n: 2.4 }], { seg }), m));
      if (b.hat === 'cap') { const p = part(loft([{ y: 0, w: w * 0.9, d: 0.022, n: 4 }, { y: 0.09, w: w * 0.84, d: 0.02, n: 4 }, { y: 0.13, w: w * 0.6, d: 0.016, n: 3 }], { seg: 32 }), stuff('#14161c', 'rubber', { clear: 0.7 }), 0, h * 0.84, d * 0.5); p.rotation.x = 1.75; this.head.add(p); } else this.head.add(part(loft([{ y: h * 0.815, w: w * 1.0, d: d * 1.0 }, { y: h * (b.hat === 'sou' ? 0.72 : 0.77), w: w * brim * 0.97, d: d * brim, z: b.hat === 'sou' ? -0.035 : 0 }, { y: h * (b.hat === 'sou' ? 0.735 : 0.785), w: w * brim, d: d * brim * (b.hat === 'sou' ? 1.08 : 1), z: b.hat === 'sou' ? -0.04 : 0 }, { y: h * (b.hat === 'sou' ? 0.755 : 0.8), w: w * brim * 0.98, d: d * brim * (b.hat === 'sou' ? 1.06 : 1), z: b.hat === 'sou' ? -0.035 : 0 }, { y: h * 0.87, w: w * 1.08, d: d * 1.08 }], { seg, open: true }), m));
    } else if (b.hat === 'bandana') this.head.add(part(loft([{ y: h * 0.72, w: w * 1.1, d: d * 1.12 }, { y: h * 0.96, w: w * 1.13, d: d * 1.14 }, { y: h * 1.12, w: w * 0.96, d: d * 0.96 }, { y: h * 1.17, w: w * 0.5, d: d * 0.5, n: 2.4 }], { seg }), stuff(col, 'cloth', { sheen: 0.3 })));
  }
  private arm(side: number, skin: Material): Arm {
    const { b } = this, c = this.cloth(), m = stuff(c.colour, c.kind, c.o), root = new Group(), fore = new Group(), t = b.thick, up = b.arm * 0.5, low = b.arm * 0.5; root.position.set(side * (b.chest[0] * 0.5 - t * 0.1), b.torso * 0.86, 0);
    root.add(part(loft(rounded(up + t * 0.75, t * 1.22, t * 1.22, t * 0.55, 2.7, { bottom: 0.86 }), { seg: 30 }), m, 0, -up - t * 0.2, 0)); fore.position.y = -up; root.add(fore);
    const wide = b.outfit === 'raincoat' || b.outfit === 'coat' || b.outfit === 'longcoat' ? 1.22 : 1.0, len = low * 0.92; fore.add(part(loft([{ y: -len - 0.004, w: t * 0.9 * wide, d: t * 0.9 * wide, n: 2.6 }, { y: -len - 0.01, w: t * 1.02 * wide, d: t * 1.02 * wide, n: 2.6 }, { y: -len + 0.012, w: t * 1.05 * wide, d: t * 1.05 * wide, n: 2.6 }, { y: -len * 0.5, w: t * 1.04, d: t * 1.04, n: 2.7 }, { y: 0, w: t * 1.06, d: t * 1.06, n: 2.7 }, { y: t * 0.3, w: t * 0.9, d: t * 0.9, n: 2.5 }, { y: t * 0.46, w: t * 0.45, d: t * 0.45, n: 2.2 }], { seg: 30 }), m));
    if (b.outfit === 'sweater' || b.outfit === 'overalls') fore.add(part(loft([{ y: -len - 0.02, w: t * 0.9, d: t * 0.9, n: 2.6 }, { y: -len - 0.016, w: t * 1.08, d: t * 1.08, n: 2.6 }, { y: -len + 0.03, w: t * 1.12, d: t * 1.12, n: 2.6 }, { y: -len + 0.04, w: t * 1.0, d: t * 1.0, n: 2.6 }], { seg: 30, open: true }), stuff(b.top, 'rib', { sheen: 0.5 })));
    const hand = new Hand(t * 0.74, skin, side, !!b.fine); hand.root.position.y = -len + 0.004; hand.root.rotation.y = -side * 1.2; hand.curl(0.3); fore.add(hand.root); this.chest.add(root); return { root, fore, hand };
  }
  private leg(side: number): Leg {
    const { b } = this, root = new Group(), shin = new Group(), t = b.thick * 1.12, thigh = b.leg * 0.5, calf = b.leg * 0.5, tr = stuff(b.bottom, 'cloth', { sheen: 0.2 }), boot = stuff(b.boots, 'rubber', { clear: 0.8, bump: 0.5 }); root.position.set(side * b.hips[0] * 0.25, 0, 0);
    root.add(part(loft(rounded(thigh + t * 0.7, t * 1.3, t * 1.36, t * 0.5, 2.8), { seg: 28 }), tr, 0, -thigh - t * 0.25, 0)); shin.position.y = -thigh; root.add(shin); const top = -calf * 0.18, sole = -calf;
    shin.add(part(loft(rounded(calf * 0.6, t * 1.16, t * 1.2, t * 0.4, 2.8), { seg: 28 }), tr, 0, -calf * 0.5, 0));
    // Boots: shaft with a rim, foot, sole.
    shin.add(part(loft([{ y: sole + 0.03, w: t * 1.26, d: t * 1.34, n: 2.8 }, { y: sole + t * 0.8, w: t * 1.22, d: t * 1.26, n: 2.7 }, { y: top - 0.02, w: t * 1.38, d: t * 1.4, n: 2.6 }, { y: top - 0.014, w: t * 1.48, d: t * 1.5, n: 2.6 }, { y: top + 0.008, w: t * 1.48, d: t * 1.5, n: 2.6 }, { y: top + 0.012, w: t * 1.3, d: t * 1.32, n: 2.6 }], { seg: 30 }), boot));
    const foot = part(loft(rounded(t * 0.84, t * 1.38, t * 2.05, t * 0.38, 2.7), { seg: 36 }), boot, 0, sole + 0.012, t * 0.34); shin.add(foot); shin.add(part(loft(rounded(0.03, t * 1.46, t * 2.14, 0.01, 2.8), { seg: 36 }), stuff(shadeOf(b.boots), null, { rough: 0.7 }), 0, sole, t * 0.34));
    this.hips.add(root); return { root, shin, thigh, calf };
  }
  /** Bends everything to a pose. `wind` lets loose ends fly. */
  pose(p: Pose, t: number, wind = 0.12) {
    if (this.rest) for (const a of [this.armL, this.armR]) { const r = this.rest.get(a.root); if (r) { a.root.position.copy(r); a.root.scale.setScalar(1); a.fore.visible = true; } }
    const { b } = this, set = (a: Arm, l: Limb, s: number) => { a.root.rotation.set(-l.f, 0, s * l.o, 'ZXY'); a.fore.rotation.set(-l.b, 0, 0); }, reach = (l: Leg, q: Limb, s: number) => { l.root.rotation.set(-q.f, 0, s * q.o, 'ZXY'); l.shin.rotation.set(q.b, 0, 0); const y1 = l.thigh * Math.cos(q.f), y2 = y1 + l.calf * Math.cos(q.b - q.f); return Math.max(y1 + b.thick * 0.55, y2); };
    set(this.armL, p.armL, 1); set(this.armR, p.armR, -1); const high = Math.max(reach(this.legL, p.legL, 1), reach(this.legR, p.legR, -1));
    this.hips.position.y = high + p.lift * this.height; this.chest.rotation.set(p.lean, p.twist, -p.side, 'YXZ'); this.neck.rotation.set(p.nod, p.look, p.tilt, 'YXZ'); this.chest.scale.set(1 - p.squash * 0.5, 1 + p.squash, 1 - p.squash * 0.5);
    this.body.rotation.x = -p.lie * Math.PI / 2; this.body.position.y = Math.abs(p.lie) * b.chest[1] * 0.6; this.root.scale.setScalar(p.scale);
    this.drip?.move(p, t, wind); this.mane?.move(t, wind, BACK);
    if (this.tail) { this.tail.rotation.x = -0.12 - wind * (0.8 + 0.5 * Math.sin(t * 5.1 + this.seed)) + Math.max(0, p.lean) * -0.6; this.tail.rotation.z = wind * (0.5 + 0.5 * Math.sin(t * 3.7 + this.seed * 2)); }
    if (this.coat && (b.outfit === 'raincoat' || b.outfit === 'coat')) this.coat.rotation.z = Math.sin(t * 2.3 + this.seed) * 0.008 * (1 + wind * 3);
  }
  /**
   * Brings a hand to `point` and closes it around a rod that runs along `axis`, both in world space. Call it after `pose`.
   * Elbow and shoulder follow. `out` is how far the elbow points away from the body.
   */
  /** Deeper than an arm is long: what is past `point` is somewhere else. `deep` is 0 at the elbow and 1 at the shoulder. */
  sink(side: 'L' | 'R', point: Vector3, deep: number) {
    const arm = side === 'L' ? this.armL : this.armR, up = this.b.arm * 0.5; this.root.updateMatrixWorld(true); const goal = point.clone().applyMatrix4(this.chest.matrixWorld.clone().invert()), from = arm.root.position; this.rest ??= new Map(); if (!this.rest.has(arm.root)) this.rest.set(arm.root, from.clone());
    from.z += this.b.chest[1] * (0.34 + 0.2 * deep); from.lerp(goal, 0.05 + 0.42 * deep); from.y += 0.03 * deep; const u = goal.clone().sub(from), l = u.length(); u.normalize(); const y = u.clone().multiplyScalar(-1), z = new Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize(); arm.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z)); arm.root.scale.set(1 + 0.12 * deep, l / up, 1 + 0.12 * deep); arm.fore.visible = false;
  }
  private rest?: Map<Group, Vector3>;
  hold(side: 'L' | 'R', point: Vector3, axis: Vector3, curl = 0.85, out = 0.5, rise = -1) {
    const arm = side === 'L' ? this.armL : this.armR, sg = side === 'L' ? 1 : -1, s = this.b.thick * 0.74, up = this.b.arm * 0.5, low = up * 0.92 - 0.004; this.root.updateMatrixWorld(true);
    const inv = this.chest.matrixWorld.clone().invert(), goal = point.clone().applyMatrix4(inv), rod = axis.clone().transformDirection(inv), from = arm.root.position, pole = new Vector3(sg * out, rise, rise > 0 ? 0.35 : -0.45).normalize(), turn = new Quaternion(), wrist = goal.clone(), u = new Vector3(), f = new Vector3(), m = new Matrix4();
    for (let i = 0; i < 4; i++) {
      const d = wrist.clone().sub(from), l = Math.min(d.length(), (up + low) * 0.999), dir = d.normalize(), a = Math.acos(Math.max(-1, Math.min(1, (up * up + l * l - low * low) / (2 * up * l)))), bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(); u.copy(dir).multiplyScalar(Math.cos(a)).addScaledVector(bend, Math.sin(a)); const elbow = from.clone().addScaledVector(u, up); f.copy(from).addScaledVector(dir, l).sub(elbow).normalize();
      // Fingers go around the rod, so the rod is the hand's own x axis.
      const x = rod.clone().multiplyScalar(-sg), y = f.clone().multiplyScalar(-1); y.addScaledVector(x, -y.dot(x)).normalize(); const z = x.clone().cross(y); turn.setFromRotationMatrix(m.makeBasis(x, y, z)); wrist.copy(goal).sub(new Vector3(0, -s * 0.95, s * 0.3).applyQuaternion(turn));
    }
    const fwd = f.clone().addScaledVector(u, -f.dot(u)); if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1); fwd.normalize(); const y = u.clone().multiplyScalar(-1), q = new Quaternion().setFromRotationMatrix(m.makeBasis(y.clone().cross(fwd), y, fwd)), b = Math.acos(Math.max(-1, Math.min(1, u.dot(f)))); arm.root.quaternion.copy(q); arm.fore.rotation.set(-b, 0, 0); arm.hand.root.quaternion.copy(q.clone().multiply(arm.fore.quaternion).invert().multiply(turn)); arm.hand.curl(curl);
  }
  /** Lets go again. */
  free(side: 'L' | 'R', curl = 0.3) { const arm = side === 'L' ? this.armL : this.armR; arm.hand.root.rotation.set(0, side === 'L' ? -1.2 : 1.2, 0); arm.hand.curl(curl); }
  feel(s: Partial<FaceState>, t: number, talk = 0) { const f = { ...FACE, ...s }; this.face.draw({ ...f, open: f.open * blink(t, this.seed), mouth: Math.max(f.mouth, talk * babble(t, this.seed)) }); }
}
/** A curved sheet along the upper edge of the hood, longest in the middle. */
function peak(rx: number, ry: number, out: number): BufferGeometry {
  const U = 30, V = 6, pos: number[] = [], uv: number[] = [], idx: number[] = []; for (const side of [0, 1]) for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) { const u = (i / U) * 2 - 1, a = u * 1.02, c = Math.cos(a), s = Math.sin(a), v = j / V, l = out * Math.max(0, 1 - Math.abs(u) ** 2.6) ** 0.6, t = (side ? -1 : 1) * 0.006 * (1 - v ** 6), k = 1 + 0.03 * v; pos.push(Math.sign(s) * Math.abs(s) ** (2 / 3) * rx * k + Math.sin(a) * t, c ** (2 / 3) * ry * k - v * v * l * 0.42 + t + 0.004, v * l); uv.push(u * rx, v * l); }
  const w = U + 1, n = w * (V + 1); for (const side of [0, 1]) for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const p = side * n + j * w + i; if (side) idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w); else idx.push(p, p + w + 1, p + 1, p, p + w, p + w + 1); } for (let i = 0; i < U; i++) { const p = V * w + i; idx.push(p, p + n + 1, p + 1, p, p + n, p + n + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const twin = new Map<Material, Material>(), twoSided = (m: Material) => { let c = twin.get(m); if (!c) { c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.side = DoubleSide; twin.set(m, c); } return c; };
const inner = new Map<string, Material>();
const lining = (colour: string) => { let m = inner.get(colour); if (!m) { const c = stuff(shadeOf(colour, 0.55), 'cloth', { rough: 0.9 }).clone(); c.side = BackSide; m = c; inner.set(colour, m); } return m; };
export function shadeOf(hex: string, k = 0.6) { const n = parseInt(hex.slice(1), 16); return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('')}`; }
export { DARK, DoubleSide, Mesh };
