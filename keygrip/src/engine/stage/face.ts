import { BufferAttribute, BufferGeometry, CanvasTexture, LinearMipmapLinearFilter, Mesh, MeshPhysicalMaterial, SRGBColorSpace } from 'three';

/** A face is drawn, not modelled: it reads from across the street and can change in a single frame. */
export interface FaceState {
  /** 1 is a wide open eye, 0 is closed. */
  open: number;
  /** Where the eyes look, -1 to 1. */
  gx: number; gy: number;
  pupil: number;
  /** Inner ends down is angry (+), up is worried (-). */
  brow: number; raise: number;
  /** -1 sad to 1 happy. */
  smile: number;
  /** How far the mouth is open, and how round. */
  mouth: number; round: number; teeth: number;
  blush: number; tears: number; snow?: number;
}
export const FACE: FaceState = { open: 0.62, gx: 0, gy: 0, pupil: 1, brow: 0, raise: 0, smile: 0.1, mouth: 0, round: 0, teeth: 0, blush: 0.35, tears: 0 };
export interface FaceKind { iris: string; line: string; brows: string; lash: number; freckles?: boolean; lips?: string; old?: boolean; /** Eyes that shine in the dark, without a white. */ shine?: string; /** The night sky instead of eyes. */ cosmic?: boolean; /** A small star under the left eye. */ mark?: string }

const N = 1024;
export class Face {
  readonly canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D; private key = ''; private kind: FaceKind; private fine: boolean; private glow: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: CanvasTexture } | null = null;
  readonly texture: CanvasTexture; readonly mesh: Mesh;
  constructor(kind: FaceKind, head: { w: number; h: number; d: number; n: number }, px = N) {
    this.kind = kind; this.fine = px > N; this.canvas.width = this.canvas.height = px; this.g = this.canvas.getContext('2d')!; this.g.scale(px / N, px / N); this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace; this.texture.anisotropy = 8; this.texture.minFilter = LinearMipmapLinearFilter;
    if (kind.cosmic) { const c = document.createElement('canvas'); c.width = c.height = N; const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; this.glow = { c, g: c.getContext('2d')!, t }; }
    this.mesh = new Mesh(patch(head.w, head.h, head.d, head.n), new MeshPhysicalMaterial({ map: this.texture, transparent: true, roughness: 0.42, clearcoat: 0.3, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false, ...(kind.shine ? { emissiveMap: this.texture, emissive: 0xffffff, emissiveIntensity: 2.4 } : this.glow ? { emissiveMap: this.glow.t, emissive: 0xffffff, emissiveIntensity: 2.6 } : null) })); this.mesh.receiveShadow = true;
  }
  draw(s: FaceState) {
    const q = (v: number, n = 24) => Math.round(v * n) / n, f = { ...s, open: q(s.open, 30), gx: q(s.gx), gy: q(s.gy), pupil: q(s.pupil), brow: q(s.brow), raise: q(s.raise), smile: q(s.smile), mouth: q(s.mouth, 20), round: q(s.round), teeth: q(s.teeth), blush: q(s.blush, 8), tears: q(s.tears, 40) }, key = JSON.stringify(f);
    if (key === this.key) return; this.key = key; const { g, kind } = this; g.clearRect(0, 0, N, N); g.lineCap = g.lineJoin = 'round';
    if (f.blush > 0) for (const x of [-1, 1]) { const cx = 512 + x * 282, grad = g.createRadialGradient(cx, 622, 4, cx, 622, 118); grad.addColorStop(0, `rgba(226,92,84,${0.5 * f.blush})`); grad.addColorStop(1, 'rgba(226,92,84,0)'); g.fillStyle = grad; g.fillRect(cx - 120, 502, 240, 240); }
    if (kind.freckles) { g.fillStyle = 'rgba(120,64,38,.42)'; for (const x of [-1, 1]) for (const [a, b, r] of [[206, 604, 7], [238, 586, 6], [262, 612, 7], [228, 630, 5], [292, 592, 5]]) { g.beginPath(); g.arc(512 + x * a, b, r, 0, 7); g.fill(); } }
    if (this.glow) { this.glow.g.fillStyle = '#000'; this.glow.g.fillRect(0, 0, N, N); } if (kind.mark) { g.fillStyle = kind.mark; g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, r = i % 2 ? 7 : i % 4 ? 20 : 31; g.lineTo(512 + 232 + Math.sin(a) * r, 642 + Math.cos(a) * r); } g.closePath(); g.fill(); }
    for (const side of [-1, 1]) this.eye(side, f); this.mouthOf(f); this.texture.needsUpdate = true; if (this.glow) this.glow.t.needsUpdate = true;
  }
  private eye(side: number, f: FaceState) {
    const { g, kind } = this, cx = 512 + side * 205, cy = 500, w = 92, h = 92; g.save(); g.translate(cx, cy);
    if (kind.shine) { g.fillStyle = kind.shine; g.beginPath(); const o = Math.max(0.06, f.open), t = -side * f.brow * 46; g.moveTo(-w, -h * o * 0.7 + (side < 0 ? 0 : 0) - t * (side < 0 ? -1 : 1) * 0); g.quadraticCurveTo(0, -h * o * 1.2, w, -h * o * 0.7); g.lineTo(w * 0.9, h * o * 0.7); g.quadraticCurveTo(0, h * o * 1.15, -w * 0.9, h * o * 0.7); g.closePath(); g.save(); g.clip(); g.fillRect(-w * 2, -h * 2, w * 4, h * 4); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(-side * 130, -h * 1.3); g.lineTo(-side * 130, -h * 0.9 + f.brow * 120); g.lineTo(side * 130, -h * 0.9 - f.brow * 30); g.lineTo(side * 130, -h * 1.5); g.fill(); g.restore(); g.restore(); return; }
    // A big laugh presses the eyes shut. Half open they only look sleepy.
    const o = f.smile > 0.7 && f.open < 0.5 ? 0 : f.open, top = -h * (o * 2 - 1), low = h * 0.8, smile = Math.max(0, f.smile - 0.5) * 34;
    if (o > 0.07) {
      g.save(); g.beginPath(); g.moveTo(-w - 6, 26); g.bezierCurveTo(-w, top * 1.05 - 6, -w * 0.2, top * 1.28, w * 0.25 * side, top * 1.24); g.bezierCurveTo(w * 0.72, top * 1.1, w + 4, top * 0.5, w + 6, 26); g.bezierCurveTo(w * 0.7, low - smile, -w * 0.7, low - smile, -w - 6, 26); g.closePath(); g.clip();
      if (kind.cosmic) { const clip = new Path2D(); clip.moveTo(-w - 6, 26); clip.bezierCurveTo(-w, top * 1.05 - 6, -w * 0.2, top * 1.28, w * 0.25 * side, top * 1.24); clip.bezierCurveTo(w * 0.72, top * 1.1, w + 4, top * 0.5, w + 6, 26); clip.bezierCurveTo(w * 0.7, low - smile, -w * 0.7, low - smile, -w - 6, 26); this.sky(g, side, f, 1); if (this.glow) { const e = this.glow.g; e.save(); e.translate(cx, cy); e.clip(clip); this.sky(e, side, f, 0.9); e.restore(); } } else {
      const white = g.createLinearGradient(0, -h, 0, h); white.addColorStop(0, '#c9cfdd'); white.addColorStop(0.45, '#fbfbff'); g.fillStyle = white; g.fillRect(-150, -150, 300, 300);
      const ix = f.gx * 36, iy = 6 - f.gy * 38, r = 66 * (0.72 + 0.28 * Math.min(1, f.pupil)), iris = g.createRadialGradient(ix, iy + 22, 6, ix, iy, r); iris.addColorStop(0, tint(kind.iris, 0.5)); iris.addColorStop(0.62, kind.iris); iris.addColorStop(1, tint(kind.iris, -0.45)); g.fillStyle = iris; g.beginPath(); g.arc(ix, iy, r, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 3; for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283; g.beginPath(); g.moveTo(ix + Math.cos(a) * 34, iy + Math.sin(a) * 34); g.lineTo(ix + Math.cos(a) * 58, iy + Math.sin(a) * 58); g.stroke(); }
      if (this.fine) this.fibres(g, ix, iy, r, side, f.pupil); g.fillStyle = '#0c0d14'; g.beginPath(); g.arc(ix, iy, 31 * f.pupil, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.ellipse(ix + 22, iy - 24, 15, 18, 0.4, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(ix - 22, iy + 26, 8, 0, 7); g.fill(); }
      const shade = g.createLinearGradient(0, top * 1.2, 0, top * 1.2 + 60); shade.addColorStop(0, 'rgba(20,18,40,.5)'); shade.addColorStop(1, 'rgba(20,18,40,0)'); g.fillStyle = shade; g.fillRect(-150, top * 1.3, 300, 80); g.restore();
      g.strokeStyle = kind.line; g.lineWidth = 15; g.beginPath(); g.moveTo(-w - 8, 26 - (side < 0 ? 8 : 0)); g.bezierCurveTo(-w, top * 1.05 - 6, -w * 0.2, top * 1.28, w * 0.25 * side, top * 1.24); g.bezierCurveTo(w * 0.72, top * 1.1, w + 4, top * 0.5, w + 8, 26 - (side > 0 ? 8 : 0)); g.stroke();
      g.globalAlpha = 0.35; g.lineWidth = 5; g.beginPath(); g.moveTo(-w * 0.7, low * 0.8 - smile); g.quadraticCurveTo(0, low * 1.02 - smile, w * 0.7, low * 0.8 - smile); g.stroke(); g.globalAlpha = 1;
      // The crease above the lid is what makes half-closed eyes look bored instead of tired.
      if (o < 0.9) { g.globalAlpha = 0.22; g.lineWidth = 7; g.beginPath(); g.moveTo(-w * 0.8, top * 1.1 - 26); g.quadraticCurveTo(0, top * 1.25 - 46, w * 0.85, top * 1.05 - 24); g.stroke(); g.globalAlpha = 1; }
    } else { g.strokeStyle = kind.line; g.lineWidth = 15; g.beginPath(); const up = f.smile > 0.4 ? -118 : 26; g.moveTo(-w, 20); g.quadraticCurveTo(0, 20 + up, w, 20); g.stroke(); }
    if (kind.lash) { g.strokeStyle = kind.line; g.lineWidth = 11; for (let i = 0; i < 2; i++) { g.beginPath(); const y = o > 0.07 ? top * (0.62 - i * 0.3) + 6 : 14; g.moveTo(side * (w - 4), y + i * 14); g.quadraticCurveTo(side * (w + 20), y + i * 14, side * (w + 30 * kind.lash), y - 18 + i * 18); g.stroke(); } }
    if (kind.old) { g.strokeStyle = 'rgba(80,40,30,.35)'; g.lineWidth = 6; for (const d of [0, 18]) { g.beginPath(); g.moveTo(-60, 92 + d); g.quadraticCurveTo(0, 112 + d, 66, 88 + d); g.stroke(); } }
    // Brow
    g.save(); g.translate(0, -138 - f.raise * 66 - Math.max(0, o - 0.7) * 30); g.rotate(-side * f.brow * 0.42); g.fillStyle = kind.brows; g.beginPath(); g.moveTo(-side * 88, 12); g.quadraticCurveTo(-side * 20, -26, side * 96, 8); g.quadraticCurveTo(side * 10, 4, -side * 82, 36); g.closePath(); g.fill(); g.restore();
    if (f.tears > 0) { const t = f.tears; g.fillStyle = 'rgba(150,208,255,.85)'; g.beginPath(); g.ellipse(side * 20, 78, 52, 15, 0, 0, 7); g.fill(); for (const k of [0, 0.5]) { const p = (t * 1.7 + k + (side > 0 ? 0.25 : 0)) % 1, y = 90 + p * 300; g.beginPath(); g.moveTo(side * 34, y - 34); g.bezierCurveTo(side * 34 + 22, y, side * 34 + 18, y + 24, side * 34, y + 24); g.bezierCurveTo(side * 34 - 18, y + 24, side * 34 - 22, y, side * 34, y - 34); g.fill(); } }
    g.restore();
  }
  /** Everything an iris has when one is close enough to see it: threads towards the pupil, a collar, flecks, a dark rim. */
  private fibres(g: CanvasRenderingContext2D, x: number, y: number, r: number, side: number, pupil: number) {
    const R = (n: number) => { const s = Math.sin(n * 78.2 + side * 9.7) * 43758.5; return s - Math.floor(s); }, p = 31 * pupil; g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip(); g.lineCap = 'round';
    for (let i = 0; i < 420; i++) { const a = (i / 420) * 6.283 + R(i) * 0.02, b = a + (R(i + 9) - 0.5) * 0.11, r0 = p * (0.98 + 0.2 * R(i + 3)), r1 = r * (0.62 + 0.38 * R(i + 5)), lit = R(i + 11); g.strokeStyle = lit > 0.55 ? tint(this.kind.iris, 0.35 + 0.5 * R(i + 2)) : tint(this.kind.iris, -0.35 - 0.4 * R(i + 4)); g.globalAlpha = 0.2 + 0.45 * R(i + 6); g.lineWidth = 0.35 + 1.1 * R(i + 8) ** 2; g.beginPath(); g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.quadraticCurveTo(x + Math.cos(a + 0.03) * (r0 + r1) * 0.5, y + Math.sin(a + 0.03) * (r0 + r1) * 0.5, x + Math.cos(b) * r1, y + Math.sin(b) * r1); g.stroke(); }
    g.globalAlpha = 0.75; for (let i = 0; i < 110; i++) { const a = (i / 110) * 6.283, k = p + 4.5 + 3.2 * Math.sin(a * 9 + side) * R(i) + 2.4 * R(i + 20); g.fillStyle = i % 3 ? '#e0a860' : '#8c5a2c'; g.beginPath(); g.ellipse(x + Math.cos(a) * k, y + Math.sin(a) * k, 2.6 * R(i + 1) + 0.9, 0.8, a, 0, 7); g.fill(); }
    g.globalAlpha = 0.5; for (let i = 0; i < 16; i++) { const a = R(i + 60) * 6.283, k = r * (0.62 + 0.28 * R(i + 70)); g.fillStyle = '#7a4a22'; g.beginPath(); g.arc(x + Math.cos(a) * k, y + Math.sin(a) * k, 0.8 + 1.5 * R(i + 80), 0, 7); g.fill(); } g.restore();
    const rim = g.createRadialGradient(x, y, r * 0.8, x, y, r * 1.01); rim.addColorStop(0, 'rgba(6,16,20,0)'); rim.addColorStop(1, 'rgba(6,16,20,.85)'); g.fillStyle = rim; g.beginPath(); g.arc(x, y, r * 1.01, 0, 7); g.fill();
  }
  /** What is behind his eyes: an iris like a galaxy, with one star in the middle. */
  private sky(g: CanvasRenderingContext2D, side: number, f: FaceState, k: number) {
    const ix = f.gx * 36, iy = 6 - f.gy * 38, R = (n: number) => { const s = Math.sin(n * 91.7 + side * 13.1) * 43758.5; return s - Math.floor(s); }; g.fillStyle = '#04061a'; g.fillRect(-150, -150, 300, 300); g.globalCompositeOperation = 'lighter'; for (const [x, y, r, c] of [[-50, -20, 90, '70,40,150'], [50, 30, 100, '20,80,170'], [0, 50, 70, '150,40,110']] as const) { const q = g.createRadialGradient(x + ix * 0.4, y, 2, x + ix * 0.4, y, r); q.addColorStop(0, `rgba(${c},${0.55 * k})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(-150, -150, 300, 300); }
    for (let i = 0; i < 46; i++) { g.fillStyle = `rgba(215,228,255,${(0.35 + 0.65 * R(i)) * k})`; g.beginPath(); g.arc((R(i + 50) - 0.5) * 220 + ix * 0.4, (R(i + 90) - 0.5) * 190, 1.3 + 2.6 * R(i + 7) ** 3, 0, 7); g.fill(); }
    for (let i = 0; i < 260; i++) { const a = i * 0.061 + (i % 2) * Math.PI, r = 14 + (i / 260) * 52, x = ix + Math.cos(a) * r, y = iy + Math.sin(a) * r * 0.94; g.fillStyle = `rgba(${150 + 90 * (1 - i / 260)},${200 + 30 * R(i)},255,${0.34 * (1 - (i / 260) * 0.6) * k})`; g.beginPath(); g.arc(x + (R(i) - 0.5) * 10, y + (R(i + 3) - 0.5) * 10, 3.6 + 3 * R(i + 5), 0, 7); g.fill(); }
    g.strokeStyle = `rgba(150,205,255,${0.75 * k})`; g.lineWidth = 4.5; g.beginPath(); g.arc(ix, iy, 67, 0, 7); g.stroke(); const q = g.createRadialGradient(ix, iy, 1, ix, iy, 40); q.addColorStop(0, `rgba(255,255,255,${k})`); q.addColorStop(0.22, `rgba(215,235,255,${0.9 * k})`); q.addColorStop(1, 'rgba(120,180,255,0)'); g.fillStyle = q; g.fillRect(-150, -150, 300, 300); g.fillStyle = `rgba(255,255,255,${k})`; g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, r = (i % 2 ? 5 : 40) * f.pupil; g.lineTo(ix + Math.sin(a) * r, iy + Math.cos(a) * r); } g.closePath(); g.fill(); g.globalCompositeOperation = 'source-over';
  }
  private mouthOf(f: FaceState) {
    const { g, kind } = this, cy = 742, w = 74 * (1 - f.round * 0.45) + f.mouth * 34 * (1 - f.round), c = -f.smile * 34, o = f.mouth * 112; g.save(); g.translate(512, cy - 26 * f.mouth);
    // Whoever shouts or laughs does it with half the face.
    g.scale(1 + 0.95 * f.mouth * (1 - 0.35 * f.round), 1 + 0.85 * f.mouth);
    if (o < 7) { g.strokeStyle = kind.lips ?? kind.line; g.lineWidth = 12; g.beginPath(); g.moveTo(-w, c * 0.6); g.quadraticCurveTo(0, -c, w, c * 0.6); g.stroke(); if (f.smile > 0.15 && f.smile < 0.6) { g.lineWidth = 8; g.beginPath(); g.moveTo(w - 2, c * 0.6 - 12); g.quadraticCurveTo(w + 12, c * 0.6, w + 2, c * 0.6 + 14); g.stroke(); } g.restore(); return; }
    g.beginPath(); g.moveTo(-w, c * 0.6); g.bezierCurveTo(-w * 0.5, c * 0.6 - o * 0.3 * (0.3 + f.round), w * 0.5, c * 0.6 - o * 0.3 * (0.3 + f.round), w, c * 0.6); g.bezierCurveTo(w * (0.9 + f.round * 0.2), o * 0.95 - c * 0.5, -w * (0.9 + f.round * 0.2), o * 0.95 - c * 0.5, -w, c * 0.6); g.closePath();
    g.fillStyle = '#3a0f16'; g.fill(); g.save(); g.clip(); g.fillStyle = '#c4535a'; g.beginPath(); g.ellipse(0, o * 0.95, w * 0.7, o * 0.42, 0, 0, 7); g.fill(); if (f.teeth > 0 || o > 40) { g.fillStyle = '#f6f3ec'; g.beginPath(); g.roundRect(-w * 0.8, c * 0.6 - o * 0.4, w * 1.6, o * 0.28 + 14 + f.teeth * 16, 10); g.fill(); } g.restore(); g.strokeStyle = kind.lips ?? kind.line; g.lineWidth = 9; g.stroke(); g.restore();
  }
}
function tint(hex: string, k: number) { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))); return `rgb(${c.join()})`; }
/** The front of the head, a hair's breadth outside it. */
function patch(w: number, h: number, d: number, n: number): BufferGeometry {
  const S = 28, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) { const u = (i / S) * 2 - 1, v = (j / S) * 2 - 1, x = u * w * 0.47, q = Math.max(0, 1 - Math.abs((2 * x) / w) ** n) ** (1 / n); pos.push(x * 1.004, h * 0.5 + v * h * 0.42, (d / 2) * q + 0.0035); uv.push(u * 0.5 + 0.5, v * 0.5 + 0.5); }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i; idx.push(a, a + 1, a + S + 2, a, a + S + 2, a + S + 1); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
