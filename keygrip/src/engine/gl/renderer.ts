import type { Scene } from '../scene.ts';
import type { Shot } from '../types.ts';
import { frustum, type Mat4, mmul } from '../math.ts';
import { type CameraFrame, inverseDepth, type Rig } from '../moves/rig.ts';
import { effectById } from '../effects/catalog.ts';
import type { Effect, Particles } from '../effects/types.ts';
import { gradeFor } from '../looks/catalog.ts';
import * as G from './glsl.ts';

export interface Quality {
  /** Mesh columns. */
  grid: number;
  msaa: number;
  /** Bokeh samples per pixel. */
  taps: number;
  /** Moments averaged into one frame: real motion blur, and anti-aliasing for free. */
  moments: number;
  bloom: boolean;
  /** Particle count multiplier. */
  density: number;
}
export const QUALITY = {
  tile: { grid: 112, msaa: 0, taps: 10, moments: 1, bloom: false, density: 0.5 },
  live: { grid: 384, msaa: 4, taps: 26, moments: 1, bloom: true, density: 1 },
  final: { grid: 832, msaa: 4, taps: 44, moments: 12, bloom: true, density: 1 },
} satisfies Record<string, Quality>;

export interface FrameRequest {
  shot: Shot;
  /** A photo with depth, and the camera that films it. */
  scene?: Scene; rig?: Rig;
  /** Or a finished picture, such as a video frame, which only gets the grade. */
  picture?: { source: TexImageSource; width: number; height: number };
  /** 0..1 through the shot. */
  t: number;
  width: number; height: number;
  quality: Quality;
  /** Seconds one frame lasts; with the shutter angle this sets motion blur. */
  frameTime?: number;
  /** Lower-left corner in the canvas, for drawing many tiles in one go. */
  at?: [number, number];
  /** Text that lives behind the subject, drawn on a canvas of the output shape. */
  title?: { canvas: HTMLCanvasElement | OffscreenCanvas; version: number } | null;
}

type Filmed = FrameRequest & { scene: Scene; rig: Rig };

/** Order matches the numbers in the join shader. */
export const JOIN_IDS = ['dissolve', 'depth', 'whip', 'through', 'flash', 'black', 'leak'] as const;
export type JoinId = (typeof JOIN_IDS)[number];

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture[]; w: number; h: number; ms?: WebGLFramebuffer; rb?: WebGLRenderbuffer[]; samples: number }
interface Program { id: WebGLProgram; loc: Map<string, WebGLUniformLocation | null>; units: Map<string, number> }
interface Gpu { front: WebGLTexture; back: WebGLTexture; maps: WebGLTexture; mid: WebGLTexture | null; box: [number, number, number, number]; bytes: number }
type Value = number | number[] | Float32Array | WebGLTexture | { int: number };

export class Renderer {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private gl: WebGL2RenderingContext;
  private programs = new Map<string, Program>();
  private targets = new Map<string, Target>();
  private grids = new Map<string, { vao: WebGLVertexArrayObject; count: number }>();
  private scenes = new Map<Scene, Gpu>();
  private titleTex: WebGLTexture | null = null;
  private titleKey: unknown = null;
  private pictureTex: WebGLTexture | null = null;
  private quad: WebGLVertexArrayObject;
  private maxSamples: number;
  lost = false;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('Keygrip needs WebGL 2. Turn on hardware acceleration in your browser settings, or try a current Chrome, Safari, Edge or Firefox.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics driver cannot render in high dynamic range, which Keygrip needs. Updating the browser or driver usually fixes it.');
    gl.getExtension('OES_texture_float_linear');
    this.gl = gl;
    this.maxSamples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    this.quad = this.makeGrid(1, 1).vao;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.programs.clear(); this.targets.clear(); this.grids.clear(); this.scenes.clear(); this.titleTex = null; this.titleKey = null; this.pictureTex = null; this.quad = this.makeGrid(1, 1).vao; this.lost = false; });
  }

  /* ---------- resources ---------- */

  private program(key: string, vert: () => string, frag: () => string): Program {
    const hit = this.programs.get(key);
    if (hit) return hit;
    const gl = this.gl, id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, G.COMMON + vert()], [gl.FRAGMENT_SHADER, G.COMMON + frag()]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(s) ?? '', line = Number(/0:(\d+)/.exec(log)?.[1] ?? 0), lines = src.split('\n');
        throw new Error(`Shader ${key}: ${log}\n${lines.slice(Math.max(0, line - 3), line + 2).map((l, i) => `${Math.max(1, line - 2) + i}: ${l}`).join('\n')}`);
      }
      gl.attachShader(id, s); gl.deleteShader(s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Shader ${key}: ${gl.getProgramInfoLog(id)}`);
    const p: Program = { id, loc: new Map(), units: new Map() };
    this.programs.set(key, p);
    return p;
  }

  private use(p: Program, values: Record<string, Value>) {
    const gl = this.gl;
    gl.useProgram(p.id);
    for (const name in values) {
      let loc = p.loc.get(name);
      if (loc === undefined) { loc = gl.getUniformLocation(p.id, name); p.loc.set(name, loc); }
      if (!loc) continue;
      const v = values[name];
      if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v instanceof Float32Array && v.length === 16) gl.uniformMatrix4fv(loc, false, v);
      else if (Array.isArray(v)) { if (v.length === 2) gl.uniform2fv(loc, v); else if (v.length === 3) gl.uniform3fv(loc, v); else gl.uniform4fv(loc, v); }
      else if (typeof v === 'object' && 'int' in v) gl.uniform1i(loc, v.int as number);
      else {
        let unit = p.units.get(name);
        if (unit === undefined) { unit = p.units.size; p.units.set(name, unit); }
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v as WebGLTexture); gl.uniform1i(loc, unit);
      }
    }
  }

  private makeGrid(cols: number, rows: number) {
    const gl = this.gl, vao = gl.createVertexArray()!, v = new Float32Array((cols + 1) * (rows + 1) * 2), idx = new Uint32Array(cols * rows * 6);
    let n = 0;
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) { v[n++] = x / cols; v[n++] = y / rows; }
    n = 0;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = y * (cols + 1) + x, b = a + 1, c = a + cols + 1, d = c + 1; idx[n++] = a; idx[n++] = c; idx[n++] = b; idx[n++] = b; idx[n++] = c; idx[n++] = d; }
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }
  private grid(cols: number, rows: number) { const k = `${cols}x${rows}`; let g = this.grids.get(k); if (!g) this.grids.set(k, (g = this.makeGrid(cols, rows))); return g; }

  private texture(w: number, h: number, internal: number, format: number, type: number, data: ArrayBufferView | null, filter = this.gl.LINEAR) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Render targets are kept by name and rebuilt only when their size changes. */
  private target(name: string, w: number, h: number, attachments = 1, samples = 0): Target {
    const gl = this.gl, old = this.targets.get(name);
    if (old && old.w === w && old.h === h && old.samples === samples) return old;
    if (old) { for (const t of old.tex) gl.deleteTexture(t); for (const r of old.rb ?? []) gl.deleteRenderbuffer(r); gl.deleteFramebuffer(old.fbo); if (old.ms) gl.deleteFramebuffer(old.ms); }
    const fbo = gl.createFramebuffer()!, tex: WebGLTexture[] = [], rb: WebGLRenderbuffer[] = [], depth = attachments > 1, slots = Array.from({ length: attachments }, (_, i) => gl.COLOR_ATTACHMENT0 + i);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (const s of slots) { const t = this.texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null); tex.push(t); gl.framebufferTexture2D(gl.FRAMEBUFFER, s, gl.TEXTURE_2D, t, 0); }
    gl.drawBuffers(slots);
    const addDepth = () => { const r = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); rb.push(r); };
    let ms: WebGLFramebuffer | undefined;
    if (samples) {
      ms = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
      for (const s of slots) { const r = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, s, gl.RENDERBUFFER, r); rb.push(r); }
      gl.drawBuffers(slots);
      if (depth) addDepth();
    } else if (depth) addDepth();
    const t = { fbo, tex, w, h, ms, rb, samples };
    this.targets.set(name, t);
    return t;
  }
  private resolve(t: Target) {
    if (!t.ms) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fbo);
    for (let i = 0; i < t.tex.length; i++) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.drawBuffers(t.tex.map((_, j) => (j === i ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
      gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.drawBuffers(t.tex.map((_, j) => gl.COLOR_ATTACHMENT0 + j)); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.DEPTH_ATTACHMENT]);
  }

  /** Uploads a scene once. Old scenes are dropped when more than a handful are resident. */
  private gpu(scene: Scene): Gpu {
    const hit = this.scenes.get(scene);
    if (hit) { this.scenes.delete(scene); this.scenes.set(scene, hit); return hit; }
    const gl = this.gl, m = scene.maps, n = m.w * m.h;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const picture = (src: Scene['front'] | Scene['back'], wrap: number = gl.CLAMP_TO_EDGE) => {
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
      if ('data' in src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(src.data.buffer, src.data.byteOffset, src.data.length));
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic'); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return t;
    };
    const packed = new Float32Array(n * 4);
    const iw = m.w - 2 * m.padX, ih = m.h - 2 * m.padY, cols = new Uint32Array(iw), rows = new Uint32Array(ih);
    for (let i = 0; i < n; i++) {
      packed[i * 4] = m.front[i]; packed[i * 4 + 1] = m.back[i]; packed[i * 4 + 2] = m.cut[i] / 255; packed[i * 4 + 3] = m.subject[i] / 255;
      if (m.subject[i] > 128) { const x = i % m.w - m.padX, y = ((i / m.w) | 0) - m.padY; if (x >= 0 && x < iw && y >= 0 && y < ih) { cols[x]++; rows[y]++; } }
    }
    let mid: WebGLTexture | null = null;
    if (m.midOn.some((v) => v > 0)) { const iw = m.w - 2 * m.padX, ih = m.h - 2 * m.padY, four = new Float32Array(n * 4); for (let i = 0; i < n; i++) { four[i * 4] = m.mid[i]; four[i * 4 + 1] = m.midOn[i] / 255; four[i * 4 + 2] = m.shiftX[i] / iw; four[i * 4 + 3] = m.shiftY[i] / ih; } mid = this.texture(m.w, m.h, gl.RGBA16F, gl.RGBA, gl.FLOAT, four); }
    // The margin holds a mirrored copy of the photo, so only the photo itself counts. Stray specks do not.
    const span = (counts: Uint32Array, least: number) => [counts.findIndex((n) => n > least), counts.findLastIndex((n) => n > least)], [x0, x1] = span(cols, ih * 0.01), [y0, y1] = span(rows, iw * 0.01);
    const box: Gpu['box'] = x0 >= 0 && y0 >= 0 && x1 > x0 && y1 > y0 ? [x0 / iw, y0 / ih, x1 / iw, y1 / ih] : [0.3, 0.3, 0.7, 0.85];
    const g: Gpu = { front: picture(scene.front, gl.MIRRORED_REPEAT), back: picture(scene.back), maps: this.texture(m.w, m.h, gl.RGBA16F, gl.RGBA, gl.FLOAT, packed), mid, box, bytes: 0 };
    this.scenes.set(scene, g);
    while (this.scenes.size > 8) this.release(this.scenes.keys().next().value!);
    return g;
  }
  release(scene: Scene) { const g = this.scenes.get(scene); if (!g) return; for (const t of [g.front, g.back, g.maps, g.mid]) if (t) this.gl.deleteTexture(t); this.scenes.delete(scene); }

  /* ---------- drawing ---------- */

  private screen(target: WebGLFramebuffer | null, w: number, h: number, x = 0, y = 0) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(x, y, w, h); gl.bindVertexArray(this.quad); }
  private blit() { this.gl.drawElements(this.gl.TRIANGLES, 6, this.gl.UNSIGNED_INT, 0); }

  render(r: FrameRequest, into?: Target) {
    const gl = this.gl;
    if (this.lost) return;
    const { shot, quality: q, width: w, height: h, picture } = r, tier = q.grid, g = r.scene ? this.gpu(r.scene) : null;
    if (!g && !picture) return;
    const effects = picture ? [] : shot.effects.filter((l) => l.amount > 0.001).map((l) => ({ fx: effectById.get(l.id)!, amount: l.amount })).filter((l) => l.fx);
    const moments = picture ? 1 : Math.max(1, q.moments), open = (shot.lens.shutter / 360) * (r.frameTime ?? 1 / 30) / shot.duration;

    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DITHER);
    let lit: WebGLTexture | null = null;
    const acc = moments > 1 ? this.target(`acc${tier}`, w, h) : null;
    if (acc) { this.screen(acc.fbo, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    for (let i = 0; i < moments; i++) {
      const k = (i + 0.5) / moments - 0.5, t = Math.min(1, Math.max(0, r.t + k * open));
      const jitter: [number, number] = moments > 1 ? [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5] : [0, 0];
      lit = picture ? this.flat(picture, w, h) : this.moment(r as Filmed, g!, effects, t, i, jitter);
      if (acc) {
        this.screen(acc.fbo, w, h); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        this.use(this.program('acc', () => G.QUAD_VERT, () => G.ACCUM_FRAG), { uColor: lit, uWeight: 1 / moments }); this.blit(); gl.disable(gl.BLEND);
      }
    }
    if (acc) lit = acc.tex[0];

    const grade = gradeFor(shot.look, shot.adjust), glow = grade.glow + (effects.length ? 0.22 : 0), streak = shot.lens.anamorphic ? 0.55 : 0;
    const bloom = q.bloom && (glow > 0 || grade.halation > 0 || streak > 0) ? this.bloom(lit!, w, h, tier) : null;
    const exposure = effects.reduce((e, l) => e * (l.fx.exposure?.(r.t, l.amount) ?? 1), grade.exposure);
    const frame = Math.round(r.t * shot.duration * 24);
    const [x, y] = into ? [0, 0] : (r.at ?? [0, 0]);
    this.screen(into?.fbo ?? null, w, h, x, y);
    this.use(this.program('finish', () => G.QUAD_VERT, () => G.FINISH_FRAG), {
      uColor: lit!, uBloom: bloom ?? lit!, uHasBloom: bloom ? 1 : 0, uRes: [w, h], uSeed: (frame * 7.13 + shot.seed) % 977,
      uExposure: exposure, uContrast: grade.contrast, uSaturation: grade.saturation, uGrain: grade.grain, uVignette: grade.vignette, uGlow: glow, uHalation: grade.halation,
      uFringe: grade.fringe, uFade: grade.fade, uBars: shot.adjust.letterbox, uTape: grade.tape, uStreak: streak, uMono: grade.mono,
      uBalance: grade.balance, uLift: grade.lift, uGamma: grade.gamma, uGain: grade.gain, uShadowTint: grade.shadowTint, uLightTint: grade.lightTint, uCrossR: grade.crossR, uCrossG: grade.crossG, uCrossB: grade.crossB,
    });
    this.blit();
    gl.bindVertexArray(null);
  }

  /** Draws the moment where one shot becomes the next. `k` runs 0..1 through the transition. */
  join(a: FrameRequest, b: FrameRequest, kind: JoinId, k: number) {
    const gl = this.gl, { width: w, height: h } = a;
    if (this.lost) return;
    const ta = this.target('join.a', w, h), tb = this.target('join.b', w, h), depth = this.target('join.depth', w, h);
    this.render(a, ta);
    const seen = this.targets.get(`geo${a.quality.grid}`);
    if (kind === 'depth' && (a.picture || !seen)) { gl.bindFramebuffer(gl.FRAMEBUFFER, depth.fbo); gl.clearColor(0.5, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    else if (kind === 'depth' && seen) { this.screen(depth.fbo, w, h); this.use(this.program('acc', () => G.QUAD_VERT, () => G.ACCUM_FRAG), { uColor: seen.tex[1], uWeight: 1 }); this.blit(); }
    this.render(b, tb);
    this.screen(null, w, h);
    this.use(this.program('join', () => G.QUAD_VERT, () => G.JOIN_FRAG), { uA: ta.tex[0], uB: tb.tex[0], uDepth: depth.tex[0], uK: k, uSeed: b.shot.seed % 97, uKind: { int: JOIN_IDS.indexOf(kind) + 1 }, uRes: [w, h] });
    this.blit(); gl.bindVertexArray(null);
  }

  private flat(p: NonNullable<FrameRequest['picture']>, w: number, h: number): WebGLTexture {
    const gl = this.gl, out = this.target('flat', w, h), a = p.width / p.height, b = w / h;
    this.pictureTex ??= this.texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.pictureTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, p.source);
    this.screen(out.fbo, w, h); this.use(this.program('flat', () => G.QUAD_VERT, () => G.FLAT_FRAG), { uPicture: this.pictureTex, uCover: [Math.min(1, b / a), Math.min(1, a / b)] }); this.blit();
    return out.tex[0];
  }

  /** One instant of the shot, before motion blur and grading. */
  private moment(r: Filmed, g: Gpu, effects: { fx: Effect; amount: number }[], t: number, index: number, jitter: [number, number]): WebGLTexture {
    const gl = this.gl, { scene, shot, rig, quality: q, width: w, height: h } = r, tier = q.grid, m = scene.maps;
    const cam = rig.at(t), [l, rt, b, tp] = cam.edges, jx = (jitter[0] / w) * (rt - l), jy = (jitter[1] / h) * (tp - b);
    const edges = [l + jx, rt + jx, b + jy, tp + jy], proj = frustum(edges[0], edges[1], edges[2], edges[3], 0.02, 80);
    const inv = inverseRotation(cam), P = (amount: number) => [t, amount, t * shot.duration, shot.seed];
    const inner = [(m.w - 2 * m.padX) / m.w, (m.h - 2 * m.padY) / m.h];
    const scn: Record<string, Value> = {
      uMaps: g.maps, uMid: g.mid ?? g.maps, uInner: inner, uRelief: [rig.relief.k, rig.relief.at, rig.relief.tanX, rig.relief.tanY], uView: cam.view, uProj: proj, uEye: cam.position, uSubject: rig.subject, uBox: g.box,
      uFront: g.front, uBack: g.back, uTexel: [1 / m.w, 1 / m.h], uInvView: inv, uEdges: edges, uRes: [w, h],
    };
    const fxP: Record<string, Value> = {}; effects.forEach((e, i) => { fxP[`uP${i}`] = P(e.amount); });

    /* geometry */
    const grid = this.grid(tier, Math.round((tier * m.h) / m.w)), samples = q.msaa ? Math.min(q.msaa, this.maxSamples) : 0;
    const mesh = this.meshProgram(effects.map((e) => e.fx)), water = effects.map((e) => e.fx.water?.(t, e.amount)).find((v) => v != null);
    const geometry = (target: Target, view: Mat4, clip: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.ms ?? target.fbo); gl.viewport(0, 0, target.w, target.h);
      gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.quad);
      this.use(this.program('skirt', () => G.QUAD_VERT, () => G.SKIRT_FRAG), scn); this.blit();
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.bindVertexArray(grid.vao);
      if (target.ms) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      this.use(mesh, { ...scn, ...fxP, uView: view, uClipY: clip });
      // Nearest first: soft edges are sample coverage, not blending, so the order is free and hidden surfaces cost nothing.
      for (const [layer, offset] of [[1, 0], [0.5, 1], [0, 2]] as const) {
        if (layer === 0.5 && !g.mid) continue;
        if (offset) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(offset / 2, offset); }
        this.use(mesh, { uLayer: layer }); gl.drawElements(gl.TRIANGLES, grid.count, gl.UNSIGNED_INT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    };
    const main = this.target(`geo${tier}`, w, h, 2, samples), level = water == null ? 0 : lerp(rig.base[2], rig.base[3], water);
    let mirror: Target | null = null;
    if (water != null) {
      mirror = this.target(`mirror${tier}`, Math.ceil(w / 2), Math.ceil(h / 2), 2);
      const flip = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * level, 0, 1]);
      geometry(mirror, mmul(cam.view, flip), level);
    }
    geometry(main, cam.view, -1e3);
    if (mirror) {
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ZERO);
      const sheet = this.grid(64, 64); gl.bindVertexArray(sheet.vao);
      this.use(this.program('water', () => G.WATER_VERT, () => G.WATER_FRAG), { ...scn, uLevel: level, uTime: t * shot.duration, uMirror: mirror.tex[0] });
      gl.drawElements(gl.TRIANGLES, sheet.count, gl.UNSIGNED_INT, 0); gl.disable(gl.BLEND);
    }
    gl.disable(gl.DEPTH_TEST);
    this.resolve(main);
    let color = main.tex[0]; const data = main.tex[1];

    /* full-screen effects */
    const screens = effects.filter((e) => e.fx.screen && !e.fx.lens), lens = effects.filter((e) => e.fx.screen && e.fx.lens), title = r.title ?? null;
    if (screens.length || title) {
      const out = this.target(`scr${tier}`, w, h);
      if (title) this.uploadTitle(title);
      const p = this.screenProgram(screens.map((e) => e.fx)), sp: Record<string, Value> = {}; screens.forEach((e, i) => { sp[`uP${i}`] = P(e.amount); });
      this.screen(out.fbo, w, h); this.use(p, { ...scn, ...sp, uColor: color, uData: data, uTitle: this.titleTex ?? g.front, uHasTitle: title ? 1 : 0, uFront: g.front, uBack: g.back }); this.blit();
      color = out.tex[0];
    }

    /* lens blur */
    const strength = cam.blur * h * 0.075, limit = h * 0.045, dof = [cam.focus, strength, limit, shot.lens.anamorphic ? 0.72 : 1];
    const target = this.target(`dof${tier}`, w, h);
    this.screen(target.fbo, w, h);
    if (strength > h * 0.0006 && q.taps) { this.use(this.program('dof', () => G.QUAD_VERT, () => G.DOF_FRAG), { uColor: color, uData: data, uRes: [w, h], uDof: dof, uTurn: (index * 0.61803) % 1, uTaps: { int: q.taps } }); this.blit(); }
    else { this.use(this.program('acc', () => G.QUAD_VERT, () => G.ACCUM_FRAG), { uColor: color, uWeight: 1 }); this.blit(); }

    /* particles */
    const systems = effects.flatMap((e) => (e.fx.particles ?? []).map((sys, i) => ({ sys, key: `${e.fx.id}.${i}`, amount: e.amount })));
    if (systems.length) {
      gl.bindVertexArray(this.quad); gl.enable(gl.BLEND);
      for (const { sys, key, amount } of systems) {
        const count = Math.round(sys.count * Math.min(1.6, 0.25 + 0.75 * amount) * q.density);
        gl.blendFunc(gl.ONE, sys.blend === 'add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
        this.use(this.particleProgram(key, sys), { ...scn, uP: P(amount), uData: data, uDof: dof, uDepthSoft: 0.02, uCount: count });
        gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0, count);
      }
      gl.disable(gl.BLEND);
    }
    if (!lens.length) return target.tex[0];

    /* effects that are the camera itself come last, so they see the particles too */
    const seen = this.target(`lens${tier}`, w, h), sp: Record<string, Value> = {}; lens.forEach((e, i) => { sp[`uP${i}`] = P(e.amount); });
    this.screen(seen.fbo, w, h);
    this.use(this.screenProgram(lens.map((e) => e.fx)), { ...scn, ...sp, uColor: target.tex[0], uData: data, uTitle: g.front, uHasTitle: 0, uFront: g.front, uBack: g.back }); this.blit();
    return seen.tex[0];
  }

  private bloom(src: WebGLTexture, w: number, h: number, tier: number): WebGLTexture {
    const gl = this.gl, down = this.program('down', () => G.QUAD_VERT, () => G.DOWN_FRAG), up = this.program('up', () => G.QUAD_VERT, () => G.UP_FRAG), chain: Target[] = [];
    let tex = src, pw = w, ph = h;
    for (let i = 0; i < 6 && Math.min(pw, ph) > 12; i++) {
      const nw = Math.max(1, pw >> 1), nh = Math.max(1, ph >> 1), t = this.target(`bloom${tier}.${i}`, nw, nh);
      this.screen(t.fbo, nw, nh); this.use(down, { uColor: tex, uStep: [1 / pw, 1 / ph], uFirst: i ? 0 : 1 }); this.blit();
      chain.push(t); tex = t.tex[0]; pw = nw; ph = nh;
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = chain.length - 1; i > 0; i--) { const s = chain[i], d = chain[i - 1]; this.screen(d.fbo, d.w, d.h); this.use(up, { uColor: s.tex[0], uStep: [1 / s.w, 1 / s.h], uWeight: 0.82 }); this.blit(); }
    gl.disable(gl.BLEND);
    return chain[0].tex[0];
  }

  private uploadTitle(t: NonNullable<FrameRequest['title']>) {
    const gl = this.gl, key = `${t.version}`;
    if (this.titleKey === key && this.titleTex) return;
    this.titleTex ??= this.texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.bindTexture(gl.TEXTURE_2D, this.titleTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, t.canvas as TexImageSource);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.titleKey = key;
  }

  /* ---------- shader assembly ---------- */

  private meshProgram(fx: Effect[]): Program {
    return this.program(`mesh:${fx.map((f) => (f.surface || f.displace ? f.id : '')).join()}`, () => splice(G.MESH_VERT, 'DISPLACE', fx.map((f) => f.displace), 'w,v'), () => (fx.some((f) => f.normals && f.surface) ? '#define NORMALS\n' : '') + splice(G.MESH_FRAG, 'SURFACE', fx.map((f) => f.surface), 's'));
  }
  private screenProgram(fx: Effect[]): Program { return this.program(`screen:${fx.map((f) => f.id).join()}`, () => G.QUAD_VERT, () => splice(G.SCREEN_FRAG, 'SCREEN', fx.map((f) => f.screen), 'c,s')); }
  private particleProgram(key: string, s: Particles): Program { return this.program(`particles:${key}`, () => G.PARTICLE_VERT.replace('//VERTEX_FUNC', s.vertex), () => G.PARTICLE_FRAG.replace('//FRAGMENT_FUNC', s.fragment)); }

  /** Compiles ahead of time so the first frame with a new effect does not stutter. */
  warm(shot: Shot) { const fx = shot.effects.map((l) => effectById.get(l.id)).filter((f): f is Effect => !!f); this.meshProgram(fx); for (const s of [fx.filter((f) => f.screen && !f.lens), fx.filter((f) => f.screen && f.lens)]) if (s.length) this.screenProgram(s); for (const f of fx) f.particles?.forEach((p, i) => this.particleProgram(`${f.id}.${i}`, p)); }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

/** Gives every effect its own function name and parameters, then calls them in order. */
function splice(src: string, tag: string, hooks: (string | undefined)[], args: string): string {
  const funcs: string[] = [], calls: string[] = [];
  hooks.forEach((h, i) => { if (!h) return; funcs.push(`uniform vec4 uP${i};\n${h.replace(/\bfx\s*\(/, `fx${i}(`)}`); calls.push(`fx${i}(${args},uP${i});`); });
  return src.replace(`//${tag}_FUNCS`, () => funcs.join('\n')).replace(`//${tag}_CALLS`, () => calls.join('\n'));
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function halton(i: number, base: number) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }
function inverseRotation(c: CameraFrame): Mat4 { const v = c.view, m = new Float32Array(16); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[b * 4 + a] = v[a * 4 + b]; m[15] = 1; return m; }
export { inverseDepth };
