import { AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DepthTexture, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, OneFactor, OrthographicCamera, PerspectiveCamera, RawShaderMaterial, Scene, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { G } from './air.ts';

/**
 * The camera. One picture is the mean of many, each taken from another point of the lens, at another moment of the shutter and under a
 * slightly moved sun. That gives real depth of field, motion blur, soft shadows and smooth edges all at once; more samples only make it finer.
 *
 * Every sample is taken in three layers: 0 is everything solid, 1 is clouds, which are walked through at half the size, and 2 is
 * light that is added on top, such as rain and sparks.
 */
export interface Grade { exposure: number; contrast: number; saturation: number; /** Tints for dark and light parts. */ shadow: [number, number, number]; light: [number, number, number]; bloom: number; vignette: number; grain: number; /** Towards black and towards white. */ fade?: number; flash?: number; /** Colours drift apart at the edges, for a blow. */ split?: number }
export const GRADE: Grade = { exposure: 1, contrast: 1.06, saturation: 1.05, shadow: [0.93, 1, 1.09], light: [1.04, 1, 0.95], bloom: 0.28, vignette: 0.36, grain: 0.02 };
export interface Aim { eye: Vector3; at: Vector3; fov: number; roll?: number; /** Radius of the lens in metres. 0 is sharp everywhere. */ lens: number; /** Distance that is sharp. The point looked at when left out. */ focus?: number; /** Moves the picture up, as a share of its height, to leave room for words. */ up?: number; near?: number; far?: number }
export interface Take { time: number; /** Seconds the shutter is open. */ shutter: number; samples: number; w: number; h: number; msaa?: number; grade: Grade; /** Called once the camera stands, before the picture is taken. */ before?: (camera: PerspectiveCamera, sample: number, of: number) => void }

const VERT = 'in vec2 position; out vec2 uv; void main(){ uv = position*.5+.5; gl_Position = vec4(position,0.,1.); }';
const pass = (frag: string, uniforms: Record<string, { value: unknown }>, add = false) => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader: `precision highp float; in vec2 uv; out vec4 o;\n${frag}`, uniforms, depthTest: false, depthWrite: false, blending: add ? CustomBlending : NoBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor, transparent: add });
export const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class Lens {
  readonly camera = new PerspectiveCamera(); private twin = new PerspectiveCamera(); private quad: Mesh; private stage = new Scene(); private ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private shot: WebGLRenderTarget | null = null; private sum!: WebGLRenderTarget; private cloud!: WebGLRenderTarget; private glass!: WebGLRenderTarget; private down: WebGLRenderTarget[] = []; private up: WebGLRenderTarget[] = []; private w = 0; private h = 0;
  // Few samples leave gaps: a blurred window shows up six times instead of as one soft patch. So every sample is spread over exactly the gap to its neighbours, in the circle of the lens and along the way the camera moves.
  private add = pass(`uniform sampler2D a,b; uniform highp sampler2D z; uniform float k,cloudy,near,far,lens,focus,seed,stretch; uniform vec2 px; uniform mat4 back;
    float away(float d){ return near*far/(far-d*(far-near)); }
    void main(){ vec3 c = min(texture(a,uv).rgb, vec3(24.)); float d0 = texture(z,uv).r, z0 = away(d0), r = lens*abs(1./focus-1./z0); vec4 p = back*vec4(uv*2.-1., d0*2.-1., 1.); vec2 v = (p.xy/p.w*.5+.5-uv)*stretch; float way = length(v/px);
      if (r > .55 || way > .7) { float w = 1., t = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))+seed*17.)*43758.5453)*6.2832; for (int i=0;i<12;i++) { float f = (float(i)+.5)/12., an = t+float(i)*2.39996, q = sqrt(f)*r; vec2 o = vec2(cos(an),sin(an))*q*px + v*(fract(float(i)*.61803+t)-.5); float z1 = away(texture(z,uv+o).r), r1 = lens*abs(1./focus-1./z1); float g = z1 > z0*.97 ? 1. : smoothstep(q*.5-.5,q+.5,r1+way); c += min(texture(a,uv+o).rgb, vec3(24.))*g; w += g; } c /= w; }
      if (cloudy > .5) { vec4 q = texture(b,uv); c = c*q.a + min(q.rgb, vec3(24.)); } o = vec4(c*k, k); }`, { a: { value: null }, b: { value: null }, z: { value: null }, k: { value: 1 }, cloudy: { value: 0 }, near: { value: 1 }, far: { value: 1 }, lens: { value: 0 }, focus: { value: 1 }, seed: { value: 0 }, stretch: { value: 0 }, px: { value: new Vector2() }, back: { value: new Matrix4() } }, true);
  private bright = pass('uniform sampler2D a; uniform vec2 px; void main(){ vec3 c=vec3(0.); float w=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 s=texture(a,uv+vec2(x,y)*px).rgb; float l=max(s.r,max(s.g,s.b)); float q=1./(1.+l*.25); c+=s*smoothstep(.85,2.2,l)*q; w+=q; } o=vec4(c/w,1.); }', { a: { value: null }, px: { value: new Vector2() } });
  private half = pass('uniform sampler2D a; uniform vec2 px; void main(){ vec3 c=texture(a,uv).rgb*4.; c+=texture(a,uv+px*vec2(-1,-1)).rgb+texture(a,uv+px*vec2(1,-1)).rgb+texture(a,uv+px*vec2(-1,1)).rgb+texture(a,uv+px).rgb; o=vec4(c/8.,1.); }', { a: { value: null }, px: { value: new Vector2() } });
  private twice = pass('uniform sampler2D a,b; uniform vec2 px; void main(){ vec3 c=vec3(0.); c+=texture(a,uv+px*vec2(-2,0)).rgb+texture(a,uv+px*vec2(2,0)).rgb+texture(a,uv+px*vec2(0,2)).rgb+texture(a,uv+px*vec2(0,-2)).rgb; c+=2.*(texture(a,uv+px*vec2(-1,1)).rgb+texture(a,uv+px*vec2(1,1)).rgb+texture(a,uv+px*vec2(1,-1)).rgb+texture(a,uv+px*vec2(-1,-1)).rgb); o=vec4(c/12.*.85+texture(b,uv).rgb,1.); }', { a: { value: null }, b: { value: null }, px: { value: new Vector2() } });
  private develop = pass(`uniform sampler2D a,b; uniform float exposure,contrast,saturation,bloom,vignette,grain,fade,flash,seed,aspect,split; uniform vec3 shadow,light;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    vec3 film(vec3 x){ x*=.72; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){ vec2 q0=uv-.5; vec3 c; float n=texture(a,uv).a; if (split>0.) { vec2 d=q0*split*.03; c=vec3(texture(a,uv+d).r,texture(a,uv).g,texture(a,uv-d).b); } else c=texture(a,uv).rgb; c/=max(n,1e-4); c+=texture(b,uv).rgb*bloom; vec2 q=q0*vec2(min(aspect,1.),min(1./aspect,1.))*2.; float v=dot(q,q)*.62; c*=exposure*(1.-vignette*smoothstep(.1,1.25,v)); c=film(c);
      float l=dot(c,vec3(.2126,.7152,.0722)); c*=mix(shadow,light,smoothstep(0.,1.,l)); c=mix(vec3(l),c,saturation); c=(c-.42)*contrast+.42; c=pow(max(c,0.),vec3(1./2.2)); c+=(h(uv*999.+seed)-.5)*grain*(1.-l*.6); c=mix(c,vec3(1.),flash); o=vec4(c*(1.-fade),1.); }`, { a: { value: null }, b: { value: null }, exposure: { value: 1 }, contrast: { value: 1 }, saturation: { value: 1 }, bloom: { value: 0 }, vignette: { value: 0 }, grain: { value: 0 }, fade: { value: 0 }, flash: { value: 0 }, split: { value: 0 }, seed: { value: 0 }, aspect: { value: 1 }, shadow: { value: new Vector3(1, 1, 1) }, light: { value: new Vector3(1, 1, 1) } });
  readonly r: WebGLRenderer;
  constructor(r: WebGLRenderer) { this.r = r; r.info.autoReset = false; const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.quad = new Mesh(g, this.add); this.quad.frustumCulled = false; this.stage.add(this.quad); }
  private size(w: number, h: number, msaa: number) {
    if (this.shot && this.w === w && this.h === h && this.shot.samples === msaa) return; this.dispose(); this.w = w; this.h = h;
    const rt = (a: number, b: number, type: typeof HalfFloatType | typeof FloatType = HalfFloatType) => new WebGLRenderTarget(Math.max(1, a | 0), Math.max(1, b | 0), { type, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    const depth = new DepthTexture(w, h, UnsignedIntType); depth.minFilter = depth.magFilter = NearestFilter; this.shot = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: msaa, depthTexture: depth }); this.sum = rt(w, h, FloatType); this.cloud = rt(w / 2, h / 2); this.glass = new WebGLRenderTarget(w >> 1, h >> 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true }); this.down = []; this.up = []; for (let i = 1; i <= 6; i++) { this.down.push(rt(w >> i, h >> i)); this.up.push(rt(w >> i, h >> i)); }
  }
  private run(m: RawShaderMaterial, to: WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.stage, this.ortho); }
  private place(a: Aim, aspect: number, i: number, n: number, w: number, h: number) {
    const c = this.camera; c.fov = a.fov; c.aspect = aspect; c.near = a.near ?? 0.05; c.far = a.far ?? 900; c.position.copy(a.eye); c.up.set(0, 1, 0); c.lookAt(a.at); if (a.roll) c.rotateZ(a.roll); c.updateMatrixWorld();
    const dist = a.focus ?? a.eye.distanceTo(a.at), jx = n > 1 ? halton(i + 1, 2) - 0.5 : 0, jy = n > 1 ? halton(i + 1, 3) - 0.5 : 0, top = Math.tan((a.fov * Math.PI) / 360) * c.near, right = top * aspect; let sx = 0, sy = 0;
    if (n > 1 && a.lens > 0) { const ang = (i * 2.399963) % 6.28318, rad = a.lens * Math.sqrt((i + 0.5) / n); sx = Math.cos(ang) * rad; sy = Math.sin(ang) * rad; const ax = new Vector3().setFromMatrixColumn(c.matrixWorld, 0), ay = new Vector3().setFromMatrixColumn(c.matrixWorld, 1); c.position.addScaledVector(ax, sx).addScaledVector(ay, sy); c.updateMatrixWorld(); }
    // The window everybody looks through stays in place at the sharp distance, whatever point of the lens is used.
    const k = c.near / dist, ox = -sx * k + (jx / w) * 2 * right, oy = -sy * k + (jy / h) * 2 * top - (a.up ?? 0) * 2 * top; c.projectionMatrix.makePerspective(-right + ox, right + ox, top + oy, -top + oy, c.near, c.far, c.coordinateSystem); c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }
  /** The same view from under the ground, turned left to right, which is what a wet street shows. */
  reflect(scene: Scene, hide: { visible: boolean }[]) {
    const t = this.twin, c = this.camera, flip = new Matrix4().makeScale(-1, 1, 1); t.matrixAutoUpdate = false; t.matrixWorldAutoUpdate = false; t.matrixWorld.makeScale(1, -1, 1).multiply(c.matrixWorld).multiply(flip); t.matrixWorldInverse.copy(t.matrixWorld).invert(); t.projectionMatrix.copy(flip).multiply(c.projectionMatrix).multiply(flip); t.projectionMatrixInverse.copy(t.projectionMatrix).invert(); t.layers.set(0);
    const was = hide.map((h) => h.visible); hide.forEach((h) => { h.visible = false; }); G.uMirrorOn.value = 0; G.uRes.value.set(this.glass.width, this.glass.height); this.r.setRenderTarget(this.glass); this.r.clear(); this.r.render(scene, t); hide.forEach((h, i) => { h.visible = was[i]; }); G.uMirror.value = this.glass.texture; G.uMirrorOn.value = 1; this.r.shadowMap.needsUpdate = false;
  }
  /** `set` puts the world into the state of a moment and returns where the camera is then. */
  render(scene: Scene, set: (time: number, sample: number, of: number) => Aim, o: Take) { for (const _ of this.passes(scene, set, o)); }
  /** The same in small steps, one for each sample, for those who want to rest in between. */
  *passes(scene: Scene, set: (time: number, sample: number, of: number) => Aim, o: Take): Generator<number, void> {
    const { r } = this, { w, h, samples: n } = o; r.info.reset(); this.size(w, h, o.msaa ?? (n > 5 ? 0 : 4)); const black = new Color(0), auto = r.autoClear; r.autoClear = false; r.shadowMap.autoUpdate = false; r.setRenderTarget(this.sum); r.setClearColor(black, 0); r.clear(true, false, false);
    let cloudy = false, lit = false; scene.traverseVisible((x) => { if (x.layers.mask === 2) cloudy = true; if (x.layers.mask === 4) lit = true; });
    const at = (i: number) => o.time + (n > 1 ? ((i * 0.618034) % 1 - 0.5) * o.shutter : 0), fill = n > 1 && n < 40; let past = fill ? set(at(1), 1, n) : null, then = at(1); const vp = new Matrix4();
    for (let i = 0; i < n; i++) {
      const time = at(i), aim = set(time, i, n), c = this.camera, u = this.add.uniforms; if (past) { this.place(past, w / h, i, n, w, h); vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse.copy(c.matrixWorld).invert()); } this.place(aim, w / h, i, n, w, h);
      u.near.value = c.near; u.far.value = c.far; u.focus.value = aim.focus ?? aim.eye.distanceTo(aim.at); u.lens.value = fill ? ((aim.lens * h) / (2 * Math.tan((aim.fov * Math.PI) / 360)) / Math.sqrt(n)) * 1.25 : 0; u.seed.value = i; u.px.value.set(1 / w, 1 / h); u.stretch.value = past ? o.shutter / n / (then - time || 1) : 0; if (past) u.back.value.multiplyMatrices(vp, c.matrixWorld).multiply(c.projectionMatrixInverse); past = fill ? aim : null; then = time; G.uSeed.value = (i * 0.754878) % 1; G.uK.value = 1 / n; G.uTime.value = time; G.uEye.value.copy(c.position); G.uMirrorOn.value = 0;
      r.shadowMap.needsUpdate = true; o.before?.(c, i, n); c.layers.set(0); G.uRes.value.set(w, h); r.setRenderTarget(this.shot); r.setClearColor(black, 1); r.clear(); r.render(scene, c);
      G.uDepth.value = this.shot!.depthTexture; G.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
      if (cloudy) { c.layers.set(1); G.uRes.value.set(this.cloud.width, this.cloud.height); r.setRenderTarget(this.cloud); r.setClearColor(black, 1); r.clear(true, false, false); r.render(scene, c); }
      this.add.uniforms.a.value = this.shot!.texture; this.add.uniforms.z.value = this.shot!.depthTexture; this.add.uniforms.b.value = this.cloud.texture; this.add.uniforms.cloudy.value = cloudy ? 1 : 0; this.add.uniforms.k.value = 1 / n; this.run(this.add, this.sum);
      if (lit) { c.layers.set(2); G.uRes.value.set(w, h); r.setRenderTarget(this.sum); r.render(scene, c); }
      yield i;
    }
    r.autoClear = auto; const U = (m: RawShaderMaterial, v: Record<string, unknown>) => { for (const k in v) m.uniforms[k].value = v[k]; }, px = (t: { width: number; height: number }) => new Vector2(1 / t.width, 1 / t.height); let from: Texture = this.sum.texture, size: { width: number; height: number } = this.sum;
    this.down.forEach((d, i) => { const m = i ? this.half : this.bright; U(m, { a: from, px: px(size) }); this.run(m, d); from = d.texture; size = d; });
    let last = this.down[5]; for (let i = 4; i >= 0; i--) { U(this.twice, { a: last.texture, b: this.down[i].texture, px: px(last) }); this.run(this.twice, this.up[i]); last = this.up[i]; }
    const g = o.grade; U(this.develop, { a: this.sum.texture, b: last.texture, exposure: g.exposure, contrast: g.contrast, saturation: g.saturation, bloom: g.bloom, vignette: g.vignette, grain: g.grain, fade: g.fade ?? 0, flash: g.flash ?? 0, split: g.split ?? 0, seed: (o.time * 61.7) % 10, aspect: w / h, shadow: new Vector3(...g.shadow), light: new Vector3(...g.light) }); this.run(this.develop, null);
  }
  dispose() { this.shot?.dispose(); this.sum?.dispose(); this.cloud?.dispose(); this.glass?.dispose(); for (const t of [...this.down, ...this.up]) t.dispose(); this.shot = null; }
}
