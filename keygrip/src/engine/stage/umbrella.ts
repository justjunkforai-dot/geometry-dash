import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, BackSide, Group, Mesh, ShaderMaterial, Vector3 } from 'three';
import { G, cloudNoise } from './air.ts';
import { ballGeo, Kit, tubeGeo } from './kit.ts';
import { lock, part, stuff } from './shape.ts';

/** Deep space, looked at through the cloth as if it were a window: the same star stays in the same direction from wherever you look. */
export const SPACE = `precision highp sampler3D; uniform sampler3D uNoise;
float h3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
vec3 stars(vec3 d, float n, float keep){ vec3 p = d*n, id = floor(p), f = fract(p)-.5; float r = h3(id); if (r < keep) return vec3(0.); vec3 o = (vec3(h3(id+7.),h3(id+13.),h3(id+29.))-.5)*.6; float l = length(f-o), s = (r-keep)/(1.-keep); return mix(vec3(.6,.78,1.), vec3(1.,.8,.55), h3(id+3.))*(smoothstep(.10+.16*s,.0,l)*(1.+4.*s*s)); }
vec3 space(vec3 d, float t){ vec3 c = vec3(.006,.008,.022); float a = texture(uNoise, d*.32+.1).r, b = texture(uNoise, d*.9+.5).g, e = texture(uNoise, d*2.1).g; float band = exp(-pow(dot(d,normalize(vec3(.35,.8,-.45)))*2.4,2.)); c += vec3(.35,.16,.55)*pow(a,3.)*.9*(.25+band); c += vec3(.08,.32,.48)*pow(b,4.)*1.5*(.2+band); c += vec3(1.,.55,.35)*band*pow(a*b,2.)*2.2; c *= .6+.9*e; c += stars(d, 46., .93)*.9 + stars(d, 90., .94)*.55 + stars(d, 21., .965)*2.; return c; }`;

const GORES = 8, AROUND = 64, ROWS = 14, R = 0.62;
export class Umbrella {
  readonly root = new Group(); private cloth = new BufferGeometry(); private ribs: Group[] = []; private struts: { m: Mesh; a: number }[] = []; private runner = new Group(); readonly button: Mesh; readonly inside: ShaderMaterial; private last = -1;
  /** From the tip of the handle at the origin upwards; the cloth starts near the top. */
  readonly length = 0.86;
  constructor(colour = '#b02a25', patch = '#f2b21c') {
    const steel = stuff('#b9bec6', null, { rough: 0.22, metal: 1 }), wood = stuff('#8d552b', 'wood', { clear: 0.8, bump: 0.3, rough: 0.5 }), brass = stuff('#d8a94a', null, { rough: 0.25, metal: 1 }), k = new Kit(); k.add(tubeGeo(0.0075, 0.0075, this.length, 12), steel, 0, this.length / 2, 0); k.add(lock([[0, 0.17, 0], [0, 0.05, 0], [0, -0.02, 0], [0.012, -0.075, 0], [0.055, -0.108, 0], [0.1, -0.082, 0], [0.108, -0.03, 0]], () => 0.0165, { seg: 16, steps: 40 }), wood); k.ball(wood, 0.108, -0.03, 0, 0.0168); k.add(tubeGeo(0.019, 0.019, 0.022, 20), brass, 0, 0.175, 0); k.add(tubeGeo(0.0175, 0.0175, 0.014, 20), brass, 0, 0.048, 0); k.add(tubeGeo(0.002, 0.008, 0.075, 12), brass, 0, this.length + 0.03, 0); k.add(tubeGeo(0.02, 0.02, 0.012, 16), brass, 0, this.length - 0.006, 0); this.root.add(k.done());
    this.button = part(tubeGeo(0.0095, 0.0095, 0.012, 20), brass, 0, 0.14, 0.018); this.button.rotation.x = Math.PI / 2; this.root.add(this.button);
    const n = (AROUND + 1) * (ROWS + 1); this.cloth.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3)); this.cloth.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2), 2)); const idx: number[] = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < AROUND; i++) { const a = j * (AROUND + 1) + i; idx.push(a, a + AROUND + 1, a + AROUND + 2, a, a + AROUND + 2, a + 1); } this.cloth.setIndex(idx);
    cloudNoise(); this.inside = new ShaderMaterial({ side: BackSide, uniforms: { uTime: G.uTime, uNoise: G.uNoise, uEye: G.uEye, uPower: { value: 1 }, uSwirl: { value: 0 }, uInv: { value: this.root.matrixWorld } } as never, vertexShader: 'varying vec3 w; varying vec3 l; void main(){ l = position; vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix*viewMatrix*p; }', fragmentShader: `uniform float uTime,uPower,uSwirl; uniform vec3 uEye; varying vec3 w,l; ${SPACE} void main(){ vec3 d = normalize(w-cameraPosition); float a = uTime*.05+uSwirl; d.xz = mat2(cos(a),-sin(a),sin(a),cos(a))*d.xz; vec3 c = space(d, uTime); float r = length(l.xz)/${R}; float rim = smoothstep(.93,1.,r); // A glow in the middle that pulls everything in.
      float an = atan(l.z,l.x), arm = .5+.5*sin(an*2.+log(r+.02)*5.+uTime*2.+uSwirl*3.); c += vec3(.35,.6,1.)*pow(max(1.-r,0.),2.5)*(.25+uSwirl*.25)*(.5+arm); c += vec3(.2,.4,.7)*rim*.4; gl_FragColor = vec4(c*uPower, 1.); }` });
    const out = stuff(colour, 'cloth', { sheen: 0.4, clear: 0.35, rough: 0.85 }).clone(); out.side = FrontSide; const a = new Mesh(this.cloth, out), b = new Mesh(this.cloth, this.inside); a.castShadow = a.receiveShadow = true; this.root.add(a, b); const edge = stuff('#7d1c1a', 'rib'); void edge;
    for (let i = 0; i < GORES; i++) { const g = new Group(); g.rotation.y = (i / GORES) * Math.PI * 2; this.ribs.push(g); this.root.add(g); const tip = part(ballGeo(8), brass); tip.scale.setScalar(0.0085); tip.name = 'tip'; g.add(tip); const s = part(tubeGeo(0.0028, 0.0028, 1, 6), steel); this.struts.push({ m: s, a: (i / GORES) * Math.PI * 2 }); this.root.add(s); }
    this.runner.add(part(tubeGeo(0.015, 0.015, 0.05, 14), brass)); this.root.add(this.runner); void patch; void DoubleSide; this.open(0);
  }
  /** 0 is rolled up, 1 is open; a little above 1 is the moment it snaps. */
  open(k: number) {
    if (Math.abs(k - this.last) < 1e-5) return; this.last = k; const p = this.cloth.getAttribute('position'), uv = this.cloth.getAttribute('uv'), th = 0.045 + 1.3 * k, top = this.length - 0.01, L = R * 1.08, bow = 0.55 * k;
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= AROUND; i++) {
      const s = j / ROWS, g = (i / AROUND) * GORES, f = g - Math.floor(g), mid = 1 - Math.abs(f * 2 - 1), a = (i / AROUND) * Math.PI * 2, ang = th * (1 - bow * 0.42) + th * bow * 0.84 * s; let r = 0, y = 0; const N = 8; for (let q = 0; q < N; q++) { const u = ((q + 0.5) / N) * s, w = th * (1 - bow * 0.42) + th * bow * 0.84 * u; r += Math.sin(w) * (L * s) / N; y -= Math.cos(w) * (L * s) / N; } void ang;
      // Between the ribs the cloth hangs in folds when closed and stretches flat when open.
      const fold = (1 - Math.min(1, k)) ** 2, pinch = 1 - mid * mid * 0.12 * k * s * s, spin = a + fold * 0.9 * s * mid, rr = r * pinch + fold * (0.006 + 0.03 * Math.sin(Math.PI * Math.min(1, s * 1.1)) * mid), dip = mid * mid * 0.035 * k * s * s; p.setXYZ(j * (AROUND + 1) + i, Math.sin(spin) * rr, top + y + dip, Math.cos(spin) * rr); uv.setXY(j * (AROUND + 1) + i, a * 0.3, s * L);
    }
    p.needsUpdate = uv.needsUpdate = true; this.cloth.computeVertexNormals(); const nor = this.cloth.getAttribute('normal'); for (let j = 0; j <= ROWS; j++) { const q = j * (AROUND + 1), v = new Vector3().fromBufferAttribute(nor, q).add(new Vector3().fromBufferAttribute(nor, q + AROUND)).normalize(); nor.setXYZ(q, v.x, v.y, v.z); nor.setXYZ(q + AROUND, v.x, v.y, v.z); } this.cloth.computeBoundingSphere();
    const run = new Vector3(0, 0.24 + 0.34 * Math.min(1, k), 0); this.runner.position.copy(run); this.ribs.forEach((g, i) => { const row = ROWS * (AROUND + 1) + Math.round((i / GORES) * AROUND); g.rotation.y = 0; g.children[0].position.fromBufferAttribute(p, row); const half = new Vector3().fromBufferAttribute(p, Math.round(ROWS * 0.5) * (AROUND + 1) + Math.round((i / GORES) * AROUND)), s = this.struts[i].m, d = half.clone().sub(run); s.position.copy(run).addScaledVector(d, 0.5); s.scale.set(1, d.length(), 1); s.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()); });
  }
}
