import { AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshPhysicalMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { cloudNoise, G, HAZE, weather } from './air.ts';
import { noise } from './poses.ts';

const COMMON = 'uniform float uTime,uK,uSeed,uFlash,uClear; uniform vec3 uSun,uSunCol,uFogCol,uFog,uEye; uniform vec2 uRes; uniform sampler2D uDepth;\n';
const shared = () => ({ uTime: G.uTime, uK: G.uK, uSeed: G.uSeed, uFlash: G.uFlash, uClear: G.uClear, uSun: G.uSun, uSunCol: G.uSunCol, uFogCol: G.uFogCol, uFog: G.uFog, uEye: G.uEye, uRes: G.uRes, uDepth: G.uDepth });
const lit = (vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }> = {}) => new ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, premultipliedAlpha: true, side: DoubleSide, uniforms: { ...shared(), ...uniforms } as never, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + 'bool hidden(){ return texture2D(uDepth, gl_FragCoord.xy/uRes).r < gl_FragCoord.z; }\n' + fragmentShader });
const layer2 = <T extends Mesh>(m: T): T => { m.layers.set(2); m.frustumCulled = false; return m; };

/** The sky of a storm and the sky after it, mixed by `uClear`. Clouds roll past on a flat ceiling. */
export function sky(): Mesh<SphereGeometry, ShaderMaterial> {
  cloudNoise(); const m = new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms: { ...shared(), uNoon: G.uNoon, uNight: G.uNight, uTint: G.uTint, uNoise: G.uNoise, uHole: { value: new Vector3(0, 0, 0) } } as never, vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix*viewMatrix*vec4(position*600.+cameraPosition,1.); gl_Position.z = gl_Position.w*.99999; }', fragmentShader: `precision highp sampler3D; ${COMMON} uniform sampler3D uNoise; uniform vec3 uHole,uTint; uniform float uNoon,uNight; varying vec3 v;
    ${HAZE}
    float deck(vec2 p, float t){ vec2 w = vec2(t*.006, t*.003); float a = texture(uNoise, vec3(p*.11+w, t*.004)).r, b = texture(uNoise, vec3(p*.31-w*2., .3+t*.006)).g, c = texture(uNoise, vec3(p*.83+w*3., .7)).g; return a*.55+b*.3+c*.15; }
    void main(){ vec3 d = normalize(v); float y = max(d.y, 0.); vec2 p = d.xz/(y+.16)*1.2;
      // Spirals in while the storm is swallowed.
      float r = length(p), a = uHole.x*2.6/(r*.6+.25); p = mat2(cos(a),-sin(a),sin(a),cos(a))*p*(1.+uHole.y*1.5/(r+.3));
      float n = deck(p, uTime), n2 = deck(p+uSun.xz*.22, uTime), lump = clamp((n-n2)*3.2+.5, 0., 1.);
      vec3 storm = mix(vec3(.035,.055,.075), vec3(.19,.25,.31), smoothstep(.34,.72,n)*(.45+.75*lump)); storm *= 1.-.45*smoothstep(.15,.9,y); storm += vec3(.10,.15,.19)*exp(-y*7.); storm += vec3(.7,.85,1.)*uFlash*(.12+.9*pow(n,3.)*smoothstep(.9,.2,length(d.xz-vec2(.1,-.6))));
      float s = max(dot(d,uSun),0.); vec3 blue = mix(mix(vec3(.98,.70,.46), vec3(.66,.86,1.02), uNoon), mix(vec3(.20,.47,.86), vec3(.16,.50,1.02), uNoon), smoothstep(-.02,.42,pow(y,.7))); blue = mix(blue, mix(vec3(.07,.25,.62), vec3(.04,.27,.80), uNoon), smoothstep(.35,1.,y)*.7); blue += uSunCol*(pow(s,8.)*.16+pow(s,90.)*.6+smoothstep(.9992,.9996,s)*9.);
      float puffs = smoothstep(.56,.74,deck(d.xz/(y+.22)*1.6+9., uTime*.6)); blue = mix(blue, mix(mix(vec3(.95,.72,.6), vec3(.78,.88,1.), uNoon), mix(vec3(1.25,1.12,1.), vec3(1.5,1.5,1.5), uNoon), lump)*(.75+.35*lump), puffs*smoothstep(.02,.2,y)*.85);
      vec3 c = mix(storm, blue, uClear); c = mix(c, haze(d), exp(-max(d.y,0.)*mix(9.,16.,uClear))*mix(.9,.55,uClear)); c *= uTint; if (uNight > 0.) { vec2 g = vec2(atan(d.x,-d.z), asin(clamp(d.y,-1.,1.)))*58., id = floor(g); vec2 h = fract(sin(vec2(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3))))*43758.5); float st = smoothstep(.05+.13*h.y*h.y*h.y*h.y,.0,length(g-id-.2-.6*h))*step(.6,h.x)*(.25+2.6*h.y*h.y*h.y*h.y)*(.75+.25*sin(uTime*3.+h.x*40.)); c += vec3(.8,.9,1.2)*st*uNight*smoothstep(.0,.25,d.y)*(1.-puffs*.9); } if (d.y < 0.) c = mix(c, haze(d)*.5, smoothstep(0.,-.3,d.y)); gl_FragColor = vec4(c, 1.); }` });
  const mesh = new Mesh(new SphereGeometry(1, 48, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10; return mesh;
}

/** Sea with long waves. `rough` is how high they go; the big one is its own mesh. */
export class Sea {
  readonly mesh: Mesh; readonly u = { uRough: { value: 1 }, uFoam: { value: 1 }, uCalm: { value: new Color('#1d6d7c') } };
  constructor() {
    const g = new PlaneGeometry(260, 200, 150, 120); g.rotateX(-Math.PI / 2); g.translate(0, 0, -100); const p = g.getAttribute('position'); // Small steps near the quay, large ones at the horizon.
    for (let i = 0; i < p.count; i++) { const k = -p.getZ(i) / 200; p.setZ(i, -(k ** 1.9) * 200 - 9.2); p.setX(i, p.getX(i) * (0.35 + 1.4 * k)); } g.computeVertexNormals();
    const m = new MeshPhysicalMaterial({ color: '#0d2b35', roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 }); m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u, { uNoise: G.uNoise }); const W = 'uniform float uRough; float swell(vec2 p, float t){ float h = 0.; h += sin(dot(p,vec2(.21,.33))+t*1.1)*.55; h += sin(dot(p,vec2(-.31,.27))+t*1.35+1.)*.34; h += sin(dot(p,vec2(.62,.48))+t*1.9+2.)*.17; h += sin(dot(p,vec2(-.85,.9))+t*2.6)*.09; return h*uRough; }\n';
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; varying float vH;\n${W}`).replace('#include <beginnormal_vertex>', 'float e0 = .18; vec2 q0 = position.xz; float h0 = swell(q0,uTime), hx = swell(q0+vec2(e0,0.),uTime), hz = swell(q0+vec2(0.,e0),uTime); vec3 objectNormal = normalize(vec3((h0-hx)/e0, 1., (h0-hz)/e0));').replace('#include <begin_vertex>', 'vec3 transformed = position; transformed.y += h0; vH = h0;'); s.uniforms.uTime = G.uTime;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise; uniform float uFoam,uRough; uniform vec3 uCalm; varying float vH;').replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 n0 = vec3(vWp.xz*.16+uTime*.03, uTime*.05); float f1 = texture(uNoise, n0).g, f2 = texture(uNoise, n0*3.1+.4).g, foam = smoothstep(.62,.82, f1*.55+f2*.5+vH*.22-.04)*uFoam + smoothstep(1.4,0.,abs(vWp.z+9.4+f1*.5))*.5*smoothstep(.35,.7,f2)*(.3+.7*uFoam); diffuseColor.rgb = mix(mix(diffuseColor.rgb, uCalm, uClear*.7)*(.7+.5*smoothstep(-.6,.9,vH/max(uRough,.15))), vec3(.78,.86,.88), clamp(foam,0.,1.)); roughnessFactor = mix(roughnessFactor, .8, clamp(foam,0.,1.));`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 a = texture(uNoise, vec3(vWp.xz*.35, uTime*.12)).rgr-.5, b = texture(uNoise, vec3(vWp.zx*.9+.3, uTime*.2)).grg-.5; normal = normalize(normal + (viewMatrix*vec4(a.x+b.x*.6, 0., a.y+b.y*.6, 0.)).xyz*.45*(.35+.65*min(uRough,1.))*exp(-length(vWp-cameraPosition)*.012)); }'); };
    weather(m); this.mesh = new Mesh(g, m); this.mesh.position.y = -1.25; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
}

/** One wave as high as the clock tower. `rise` lifts it, `curl` lets it lean over the quay. */
export class Wave {
  readonly mesh: Mesh; readonly u = { uRise: { value: 1 }, uCurl: { value: 1 }, uSuck: { value: 0 }, uTo: { value: new Vector3() } };
  constructor() {
    const g = new PlaneGeometry(1, 1, 120, 70), m = new MeshPhysicalMaterial({ color: '#12505c', roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, side: DoubleSide });
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u, { uTime: G.uTime, uNoise: G.uNoise }); const F = `uniform float uRise,uCurl,uSuck; uniform vec3 uTo; uniform float uTime; precision highp sampler3D; uniform sampler3D uNoise; varying vec2 vQ;
        vec3 wave(vec2 q){ float x = (q.x-.5)*90., v = q.y, edge = exp(-pow(abs(q.x-.5)*2.1, 4.)), H = uRise*(17.5+1.6*sin(q.x*9.+uTime*.6)+.9*sin(q.x*23.-uTime))*(.35+.65*edge); float a = v*(1.9+1.15*uCurl); float y = H*(1.-cos(min(a,3.14159)*.92))*.5*(1.+.06*uCurl), z = -H*.42*(1.-v)*(1.-v)*1.6 + H*uCurl*(pow(v,3.2)*.62) ; y -= uCurl*H*.16*smoothstep(.86,1.,v); vec3 n = textureLod(uNoise, vec3(x*.028, v*.55-uTime*.10, uTime*.02), 0.).rgr-.5; y += n.y*H*.10*smoothstep(0.,.3,v); z += n.x*H*.10; vec3 p = vec3(x+n.x*1.3, y, z-16.);
          if (uSuck > 0.) { vec3 d = p-uTo; float r = length(d), k = clamp(uSuck*1.9-(r-10.)/46., 0., 1.); k = k*k*(3.-2.*k); float an = k*2.4; d.xz = mat2(cos(an),-sin(an),sin(an),cos(an))*d.xz; d *= 1.-k; d.y += sin(k*3.1416)*r*.22; p = uTo+d; } return p; }`;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${F}`).replace('#include <beginnormal_vertex>', 'vQ = uv; vec3 w0 = wave(uv), wx = wave(uv+vec2(.004,0.)), wy = wave(uv+vec2(0.,.006)); vec3 objectNormal = normalize(cross(wx-w0, wy-w0)+vec3(0.,0.,1e-5));').replace('#include <begin_vertex>', 'vec3 transformed = w0;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise; uniform float uRise; varying vec2 vQ;`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float x = vQ.x*26., n1 = texture(uNoise, vec3(x*.22, vQ.y*1.5-uTime*.16, .2)).g, n2 = texture(uNoise, vec3(x*.8, vQ.y*4.-uTime*.42, .6)).g, n3 = texture(uNoise, vec3(x*.07, vQ.y*.35-uTime*.05, .9)).r; float streak = smoothstep(.55,.8, n1*.6+n2*.45-.05), crest = smoothstep(.80,.97, vQ.y+(n2-.5)*.22), foam = clamp(crest+streak*(.18+.6*vQ.y*vQ.y)+smoothstep(.16,.0,vQ.y)*.6*n2, 0., 1.);
        // Light comes through where the wave is thin.
        float vein = smoothstep(.50,.44,abs(n1-n3*.5-.22)*2.2+.38)*(.25+.75*vQ.y); foam = clamp(foam+vein*.55, 0., 1.); vec3 thin = mix(vec3(.008,.05,.07), vec3(.05,.34,.34), pow(vQ.y,2.2)*(.5+.9*n3)); diffuseColor.rgb = mix(thin, vec3(.82,.9,.92), foam); roughnessFactor = mix(.12, .85, foam);`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += (vec3(.012,.15,.165)*(.03+pow(vQ.y,2.6)*(.35+1.1*n3))*(1.-foam)+vec3(.16,.22,.25)*foam*(.12+.88*vQ.y*vQ.y))*(.75+2.2*uFlash);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + (viewMatrix*vec4((n2-.5)*.7, (n1-.5)*.5, 0., 0.)).xyz);'); };
    weather(m); this.mesh = new Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.position.y = -1.3; this.mesh.visible = false; this.mesh.castShadow = false;
  }
}

/** Rain that obeys a clock of its own: it can fall, hang in the air, or stream towards a point. */
export class Rain {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly u = { uFall: { value: 0 }, /** Metres per second; also how long the streaks are. */ uSpeed: { value: 9 }, uSlant: { value: new Vector3(0.12, 0, 0.05) }, uAt: { value: new Vector3() }, uBox: { value: new Vector3(16, 11, 16) }, uSuck: { value: 0 }, uTo: { value: new Vector3() }, uWarm: { value: new Color('#ffb870') }, uLamp: { value: [new Vector3(), new Vector3(), new Vector3()] }, uLampK: { value: 1 }, uAmount: { value: 1 }, uSize: { value: 1 }, uOnly: { value: 0 }, uShine: { value: 1 } };
  constructor(n = 9000) {
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); const a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = noise(i * 1.13 + 5); g.setAttribute('aR', new InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const m = lit(`attribute vec4 aR; uniform float uFall,uSpeed,uSuck,uLampK,uAmount,uSize,uOnly,uShine; uniform vec3 uSlant,uAt,uBox,uTo,uWarm; uniform vec3 uLamp[3]; varying vec2 q; varying vec3 vC; varying float vS;
      vec3 at(float f){ vec3 b = uBox; if (uOnly > .5) { vec2 c = (aR.xz-.5)*2.; float r = length(c); c *= uBox.x*.5*sqrt(r)/max(r,.001)*.9; float y = mod(aR.y*b.y - f*(.9+.2*aR.w), b.y); return uAt+vec3(c.x, y, c.y); }
        vec3 p = vec3(aR.x, aR.y, aR.z)*b; p += uSlant*(p.y-b.y); p.y -= f*(.85+.3*aR.w); p.xz -= uSlant.xz*f*(.85+.3*aR.w)*-1.; p = mod(p-uAt+b*.5, b)+uAt-b*.5; return p; }
      float gone = 0.; vec3 drawn(vec3 p){ if (uSuck <= 0.) return p; vec3 d = p-uTo; float r = length(d), k = clamp(uSuck*1.6-r*.055-aR.w*.35, 0., 1.); k = k*k; gone = smoothstep(.90,.985,k); float a = k*3.5; d.xz = mat2(cos(a),-sin(a),sin(a),cos(a))*d.xz; d *= 1.-k; d.y += sin(k*3.1416)*.16*r; return uTo+d; }
      void main(){ vec3 p = drawn(at(uFall)), b = drawn(at(uFall - max(uSpeed,0.)*.026)); if (uSuck > 0.) b = mix(p, drawn(at(uFall))+normalize(uTo-p+1e-4)*-.25*clamp(uSuck*2.,0.,1.), step(.001,uSuck)); vec3 axis = p-b; float len = length(axis); bool torn = len > 2.; if (torn) { axis = vec3(0.,-.01,0.); len = .01; } vec3 mid = (p+b)*.5, view = normalize(mid-uEye); float near = length(mid-uEye), still = smoothstep(.12,.0,len), r = (.0035+.0045*aR.w)*uSize*(1.+still*1.5); r = max(r, near*.00055)*(1.-gone); axis = len > 1e-4 ? axis/len : vec3(0.,-1.,0.); vec3 up = normalize(mix(axis, vec3(0.,-1.,0.), still)), side = normalize(cross(up, view)); up = normalize(mix(up, cross(view, side), still)); q = position.xy; vS = still;
        vec3 w = mid+side*position.x*r+up*position.y*(len*.5+r); gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); if (torn || aR.w*.999 > uAmount || near < .25) gl_Position = vec4(2.,2.,2.,1.);
        vec3 c = mix(vec3(.10,.15,.19), vec3(.32,.36,.40), uClear)*(1.+uFlash*5.) + uSunCol*.10*(1.+5.*pow(max(dot(view,uSun),0.),6.)); for (int i=0;i<3;i++) { vec3 l = uLamp[i]-mid; c += uWarm*uLampK*.55/(.35+dot(l,l)); } float dim = clamp(.034/(near*.0018+.0035), 0., 7.); vC = uShine*c*dim*exp(-near*.07)*mix(smoothstep(.3,3.2,near)*.8+.1, 1., still)*mix(1., 1.9, still); }`,
    `varying vec2 q; varying vec3 vC; varying float vS; void main(){ if (hidden()) discard; float r = length(q), line = (1.-q.x*q.x)*smoothstep(1.,.55,abs(q.y)); vec2 h = q-vec2(-.35,.42); float bead = smoothstep(1.,.86,r)*(.16+.55*pow(r,5.)+2.6*smoothstep(.34,.0,length(h))+.9*smoothstep(.5,.0,length(q-vec2(.28,-.5)))); gl_FragColor = vec4(vC*mix(line, bead, vS)*uK, 0.); }`, this.u); this.mesh = layer2(new Mesh(g, m));
  }
}

/** Little crowns where drops hit the ground. */
export class Splashes {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; readonly u = { uAt: { value: new Vector3() }, uReach: { value: 7 }, uClock: { value: 0 }, uAmount: { value: 1 } };
  constructor(n = 1100) {
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); const a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = noise(i * 2.17 + 9); g.setAttribute('aR', new InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const m = lit(`attribute vec4 aR; uniform vec3 uAt; uniform float uReach,uClock,uAmount; varying vec2 q; varying float a; varying vec3 vC; float h(float n){ return fract(sin(n*91.345)*47453.5); } void main(){ float k = uClock*(2.6+aR.w*1.5)+aR.z*19., n = floor(k); a = fract(k); vec2 r = vec2(h(n+aR.x*131.), h(n*1.7+aR.y*217.))-.5; vec3 c = vec3(uAt.x+r.x*2.*uReach, .004, uAt.z+r.y*2.*uReach); float near = length(c-uEye), s = (.018+.03*aR.w)*(.5+a); vec3 v = normalize(c-uEye), side = normalize(cross(v,vec3(0.,1.,0.))); q = position.xy; vec3 w = c+side*position.x*s*1.25+vec3(0.,1.,0.)*position.y*s*1.3; gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); if (c.z < -9. || aR.w > uAmount) gl_Position = vec4(2.,2.,2.,1.); vC = (vec3(.22,.29,.34)*(1.+uFlash*4.)+uSunCol*.2)*exp(-near*.12); }`,
      'varying vec2 q; varying float a; varying vec3 vC; void main(){ if (hidden()) discard; float y = q.y, x = q.x, r = .25+.75*a, c = 0.; for (int i=0;i<5;i++) { float d = (float(i)-2.)*.42, px = d*r*1.15, py = (sin(a*3.1416)*(.95-.18*abs(float(i)-2.)))*.85; c += smoothstep(.16,.0,length(vec2(x-px,(y-py)*.9))); c += .35*smoothstep(.07,.0,abs(x-px*y/max(py,.05)))*step(y,py); } float ring = smoothstep(.10,.0,abs(length(vec2(x,y*3.2))-r*.9)); gl_FragColor = vec4(vC*(c+ring*.8)*(1.-a)*uK, 0.); }', this.u); this.mesh = layer2(new Mesh(g, m));
  }
}

/** A bolt that forks on its way down. */
export function bolt(seed: number, from: Vector3, to: Vector3, width = 0.16): Mesh {
  const pos: number[] = [], side: number[] = [], dim: number[] = []; let n = seed * 17; const R = () => noise(++n * 1.31) - 0.5;
  const run = (a: Vector3, b: Vector3, w: number, k: number, deep: number) => { const N = Math.max(5, Math.round(a.distanceTo(b) * 0.55)), pts = [a.clone()]; for (let i = 1; i <= N; i++) { const t = i / N, p = a.clone().lerp(b, t), j = a.distanceTo(b) * 0.055 * (i < N ? 1 : 0); p.x += R() * 2 * j; p.y += R() * j; p.z += R() * j; pts.push(p); if (deep && R() > 0.18 && i < N - 1) { const e = p.clone().lerp(b, 0.25 + 0.3 * (R() + 0.5)); e.x += R() * 1.4 * a.distanceTo(b) * 0.34; run(p, e, w * 0.45, k * 0.5, deep - 1); } } for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1], w1 = w * (1 - (i / N) * 0.6); for (const [v, s] of [[p, -1], [p, 1], [q, 1], [p, -1], [q, 1], [q, -1]] as [Vector3, number][]) { pos.push(v.x + s * w1, v.y, v.z); side.push(s); dim.push(k); } } };
  run(from, to, width, 1, 2); const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aS', new BufferAttribute(new Float32Array(side), 1)); g.setAttribute('aD', new BufferAttribute(new Float32Array(dim), 1)); const u = { uPower: { value: 1 } };
  const m = lit('attribute float aS,aD; varying float s,k; void main(){ s = aS; k = aD; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }', 'varying float s,k; uniform float uPower; void main(){ if (hidden()) discard; float e = 1.-abs(s); gl_FragColor = vec4((vec3(.5,.75,1.)*e*2.2+vec3(1.)*smoothstep(.45,1.,e)*9.)*k*uPower*uK, 0.); }', u); const mesh = layer2(new Mesh(g, m)); mesh.userData.power = u.uPower; return mesh;
}

/** Sparks, chips and drops that fly along paths worked out in the shader. */
export class Ring {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>; readonly u = { uR: { value: 0 }, uPower: { value: 1 }, uTint: { value: new Color('#bfe6ff') } };
  constructor() { const g = new PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); this.mesh = layer2(new Mesh(g, lit('varying vec2 q; uniform float uR; void main(){ q = position.xz; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position*uR*1.15,1.); }', 'varying vec2 q; uniform float uPower; uniform vec3 uTint; void main(){ if (hidden()) discard; float r = length(q)*1.15, e = exp(-pow((r-1.)*16.,2.)) + .25*smoothstep(.3,1.,r)*step(r,1.); gl_FragColor = vec4(uTint*e*uPower*uK, 0.); }', this.u))); }
}
export { Group };
