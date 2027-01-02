import { BackSide, BoxGeometry, Color, CustomBlending, GLSL3, Mesh, OneFactor, ShaderMaterial, SrcAlphaFactor, Vector3, ZeroFactor, AddEquation } from 'three';
import { cloudNoise, G, HAZE } from './air.ts';

/**
 * A being made of weather. It is a real cloud: light is followed through it step by step, so it can glow from inside, swallow the
 * lighthouse and be pulled apart. Its body is a handful of soft shapes, and noise eats away the edges.
 */
const SHAPES = `
float rbox(vec3 p, vec3 b, float r){ vec3 q = abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float smin(float a, float b, float k){ float h = max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float cap(vec3 p, vec3 a, vec3 b, float r1, float r2){ vec3 pa = p-a, ba = b-a; float h = clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-mix(r1,r2,h); }
float hand(vec3 p, vec3 c, float side){ float d = rbox(p-c, vec3(.46,.5,.3), .28); for(int i=0;i<4;i++){ float f = (float(i)-1.5)*.27; vec3 a = c+vec3(f*.8,.38,0.), m = a+vec3(f*.35,.42*(1.-uGrip*.5),.1+uGrip*.3), e = m+vec3(f*.15,.36*(1.-uGrip*1.7),uGrip*.34); d = smin(d, min(cap(p,a,m,.15,.14), cap(p,m,e,.14,.12)), .14); } vec3 t = c+vec3(-side*.42,-.1,.12); return smin(d, cap(p,t,t+vec3(-side*.32,.34,.14+uGrip*.25),.16,.12), .16); }
// Distance to the body, without the noise. The head is about two wide and sits at the origin.
float body(vec3 p){
  if (uBig < .01) {
float d = length((p-vec3(0.,-.02,0.))*vec3(.94,1.02,1.))-.80; d = smin(d, length(p-vec3(.86,-.26,-.04))-.44, .16); d = smin(d, length(p-vec3(-.88,-.24,-.06))-.47, .16); d = smin(d, length(p-vec3(-.44,.50,-.06))-.44, .14); d = smin(d, length(p-vec3(.34,.60,-.05))-.50, .14); d = smin(d, length(p-vec3(1.26,-.42,-.08))-.24, .12); d = smin(d, length(p-vec3(-1.3,-.40,-.1))-.25, .12); return max(d, -(p.y+.74)*.9);
  }
  float d = rbox(p, vec3(1.04,.86,.84), .46);
  d = smin(d, rbox(p-vec3(0.,1.0,-.12), vec3(mix(1.0,1.62,uBig),mix(.34,.25,uBig),mix(.8,1.2,uBig)), .25), .34);
  d = smin(d, length(p-vec3(-.3,1.24,-.1))-.44, .3); d = smin(d, length(p-vec3(.42,1.2,-.25))-.36, .3);
  if (uBig > .01) {
    // Neck, shoulders and a chest that runs out into rain.
    d = smin(d, rbox(p-vec3(0.,-1.0,-.35), vec3(.85,.6,.7)*uBig, .5*uBig), .6); d = smin(d, rbox(p-vec3(0.,-1.62,-.45), vec3(2.45,.62,.95)*uBig, .58*uBig), .6); d = smin(d, min(length(p-vec3(-2.15,-1.35,-.4)), length(p-vec3(2.15,-1.35,-.4)))-.82*uBig, .5); d = smin(d, rbox(p-vec3(0.,-3.3,-.6), vec3(1.9,1.7,.9)*uBig, .7*uBig), .7);
    for (int i=0;i<2;i++) { float s = i==0 ? -1. : 1.; vec3 h = i==0 ? uHandL : uHandR, a = vec3(s*2.3,-1.5,-.3), e = mix(a,h,.5)+vec3(s*.55,-.45,-.1); if (length(p-h) < 1.9) d = smin(d, hand(p,h,s), .3); d = smin(d, min(cap(p,a,e,.66,.52), cap(p,e,h-vec3(0.,.45,0.),.52,.36)), .35); }
  }
  // Brows, which do most of the acting.
  for (int i=0;i<2;i++) { float s = i==0 ? -1. : 1.; d = smin(d, cap(p, vec3(s*.16,.44-uBrow*.16,.80), vec3(s*.78,.46+uBrow*.12,.66), .13, .11), .1); }
  // Hollows for the eyes.
  for (int i=0;i<2;i++) { float s = i==0 ? -1. : 1.; d = max(d, -(length((p-vec3(s*.42,.12,1.0))/vec3(.27,.22,.42))-1.)*.2); }
  return d;
}`;
const FRAG = `precision highp float; precision highp sampler3D; out vec4 o; in vec3 vWp;
uniform float uTime,uSeed,uFlash,uClear,uBig,uGrip,uBrow,uMouth,uOpen,uShape,uPupil,uSoft,uDense,uRough,uFreq,uPull,uSpin,uGlow,uSteps,uInner,uVeil,uRim,uWell; uniform vec3 uHandL,uHandR,uSun,uSunCol,uFogCol,uFog,uEye,uLit,uDark,uSkyC,uGroundC,uGlowC,uTo,uLook; uniform vec2 uRes; uniform sampler2D uDepth; uniform mat4 uInv,uLocal,uWorld; uniform sampler3D uNoise;
${HAZE}
${SHAPES}
float wsize;
// While the storm is pulled in, space itself is wound up around the place it goes to.
vec3 wind(vec3 p){ if (uPull <= 0.) return p; vec3 q = p-uTo; float r = length(q)+1e-3, a = uSpin*exp(-r*.35)*3.+uSpin*.35/(r*.25+.3); float c = cos(a), s = sin(a); q.xy = mat2(c,-s,s,c)*q.xy; float far = r*(1.+uPull*3./(r*.28+.12)); return uTo + q/r*far; }
float density(vec3 p0, float fine, out float core){
  vec3 p = wind(p0); float d = body(p); core = d; if (d > .55) return 0.;
  vec3 w = vec3(uTime*.035, -uTime*.05, uTime*.02)*uRough*2.; vec2 n = textureLod(uNoise, p*uFreq+w, fine).rg, m = fine < 2. ? textureLod(uNoise, p*uFreq*2.7-w*1.7, fine).rg : vec2(.55);
  float e = d + (.62-n.r)*.95*uRough + (.55-m.g)*.38*uRough; core = e; return clamp(-e/uSoft, 0., 1.)*uDense;
}
vec3 eyes(vec3 p, out float a){ // Two soft lights on the front of the face.
  vec3 c = vec3(0.); a = 0.; for (int i=0;i<2;i++) { float s = i==0 ? -1. : 1.; vec2 q = (p.xy-vec2(s*mix(.34,.42,uBig),mix(.06,.12,uBig)))/mix(1.3,1.,uBig); float op = uOpen; q.y /= max(op,.05); float round_ = length(q/vec2(.17,.185))-1.; vec2 b = abs(q)-vec2(.2,.1); float slit = max(length(max(b,0.))+min(max(b.x,b.y),0.)-.035, (q.y-.06-s*q.x*uBrow*.75*sign(1.))*.9)/.14; float d = mix(slit, round_, uShape); float in_ = smoothstep(.12,-.16,d); a = max(a,in_); vec3 k = mix(uGlowC*.75, vec3(1.15), smoothstep(-.05,-.75,d)); if (uPupil > 0.) { vec2 g = q-uLook.xy*vec2(.045,.04); float pu = length(g/vec2(.132,.155))-1., hi = min(length(g-vec2(.045,.062))-.040, length(g+vec2(.045,.055))-.018), low = length((g+vec2(0.,.055))/vec2(.085,.075))-1.; k = mix(k, mix(vec3(.008,.012,.03), vec3(.05,.16,.30), smoothstep(.5,-.6,low)), smoothstep(.08,-.08,pu)*uPupil); k = mix(k, vec3(1.6), smoothstep(.012,-.012,hi)*uPupil); } if (uWell > 0.) { float wl = smoothstep(-.03,.03,-(q.y+.155-.12*uWell+.012*sin(q.x*30.+uTime*9.)))*uWell; k = mix(k, k*.55+vec3(.35,.62,.85), wl*.75); k += vec3(.9)*smoothstep(.018,.0,abs(q.y+.155-.12*uWell+.012*sin(q.x*30.+uTime*9.)))*uWell*.7; } c += k*in_; }
  // The mouth is a hole with lightning at the back of it, or a small line on the small one.
  vec2 m = p.xy-vec2(0.,mix(-.34,-.44,uBig)); m.y += m.x*m.x*mix(-.9,.42,uBig)*(1.-uMouth*.6); float n = textureLod(uNoise, vec3(p.xy*.9, uTime*.15), 0.).g-.5; vec2 sz = mix(vec2(.085+.03*uMouth,.016+.075*uMouth), vec2(.40-.05*uMouth,.035+.25*uMouth), uBig); float dm = length(m/sz)-1.+n*uBig*.55, inm = smoothstep(.10,-.08,dm); vec3 back = mix(vec3(.004,.008,.016), uGlowC*.42*uInner*(.35+1.3*max(n+.1,0.)*2.)*smoothstep(1.1,.0,length((m-vec2(0.,-.05*uMouth))/sz)), uBig); c = mix(c, back, inm*(1.-a)); a = max(a, inm);
  // Pink cheeks, only on the small one.
  float ck = exp(-dot((vec2(abs(p.x)-.62,p.y+.20))/vec2(.15,.085),(vec2(abs(p.x)-.62,p.y+.20))/vec2(.15,.085)))*(1.-uBig)*uPupil*.55*(1.-a); c += vec3(1.,.42,.40)*ck*.75; a = a+ck*(1.-a); return c; }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec4 far = uInv*vec4(uv*2.-1.,1.,1.); vec3 dir = normalize(far.xyz/far.w-uEye); float z = texture(uDepth, uv).r; vec4 hit = uInv*vec4(uv*2.-1.,z*2.-1.,1.); float wall = z < 1. ? length(hit.xyz/hit.w-uEye) : 1e5;
  // Everything below happens in the measure of the being: its head is two wide.
  vec3 ro = (uLocal*vec4(uEye,1.)).xyz, rd = (uLocal*vec4(dir,0.)).xyz; float k = length(rd); rd /= k; wall *= k; vec3 L = normalize((uLocal*vec4(uSun,0.)).xyz);
  vec3 half_ = vec3(5.2,5.6,4.6), t1 = (-half_-ro)/rd, t2 = (half_-ro)/rd, a = min(t1,t2), b = max(t1,t2); float t = max(max(a.x,max(a.y,a.z)),0.), end = min(min(b.x,min(b.y,b.z)), wall); if (t >= end) discard;
  float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453+uSeed), T = 1., tEye = (.93-ro.z)/rd.z; if (uBig < .01) { float hb = dot(ro,rd), hc = dot(ro,ro)-.70, hd = hb*hb-hc; tEye = hd > 0. ? -hb-sqrt(hd) : -1.; } vec3 C = vec3(0.); bool eyed = tEye < t || (uBig < .01 ? ro.z+rd.z*tEye < .15 : rd.z > 0.); float minStep = .085; t += j*minStep*2.;
  for (int i=0;i<int(uSteps);i++) {
    if (t > end || T < .02) break; vec3 p = ro+rd*t;
    if (!eyed && t >= tEye) { eyed = true; vec3 q = wind(ro+rd*tEye); float m; vec3 e = eyes(q, m); C += T*e*uGlow; T *= 1.-m; }
    float core, d = density(p, 0., core), st = max(minStep, core*.62);
    if (!eyed && t < tEye && t+st > tEye) st = tEye-t+1e-3;
    if (d > 0.) {
      float c1, c2, ahead = density(p+L*.22, 1., c1)*.22 + density(p+L*.62, 2., c2)*.5; float sun = exp(-ahead*3.4)*.9+exp(-ahead*.9)*.12; float up = density(p+vec3(0.,.42,0.), 2., c1); float open_ = exp(-up*2.2)*(.25+.75*smoothstep(-3.5,1.5,p.y));
      float deep = smoothstep(.0,-.9,core); vec3 col = mix(uLit, uDark, deep*.35); vec3 light = uSunCol*uRim*sun*(.55+1.9*pow(clamp(.5+.5*dot(rd,L),0.,1.),4.)) + mix(uGroundC, uSkyC, open_)*(.45+.55*smoothstep(-.02,-.6,core));
      vec3 q = wind(p); float ne = min(length((q-vec3(-.42,.12,.95))*vec3(1.,1.2,1.)), length((q-vec3(.42,.12,.95))*vec3(1.,1.2,1.))); vec3 glow = uGlowC*uGlow*(.05*exp(-ne*5.)*.9) ; glow += uGlowC*uInner*(exp(-length((q-vec3(0.,-.45,.5))*vec3(.9,1.3,1.))*5.5)*2.2);
      vec3 fl = vec3(.75,.88,1.)*uFlash*(1.3*exp(-dot(q-vec3(1.3,.9,-.3),q-vec3(1.3,.9,-.3))*.9)+.9*exp(-dot(q-vec3(-1.6,-1.9,-.1),q-vec3(-1.6,-1.9,-.1))*.8)+.14);
      float step_ = min(st, minStep*1.6), al = 1.-exp(-d*step_*9.); C += T*al*(col*light+glow+fl); T *= 1.-al; st = step_;
    }
    t += st;
  }
  if (!eyed && tEye < end) { float m; vec3 q = wind(ro+rd*tEye); vec3 e = eyes(q, m); C += T*e*uGlow; T *= 1.-m; }
  // The air between us and the being.
  vec3 wp = uEye+dir*(max(t-.3,0.)/k); float f = fogged(uEye, wp)*uVeil; C = mix(C, haze(dir)*(1.-T), f); o = vec4(C, T);
}`;

export interface CloudLook { lit?: string; dark?: string; sky?: string; ground?: string; glow?: string }
export class CloudBeing {
  readonly mesh: Mesh<BoxGeometry, ShaderMaterial>; readonly u: Record<string, { value: number | Vector3 | Color | unknown }>;
  constructor(look: CloudLook = {}) {
    cloudNoise(); const c = (v: string) => ({ value: new Color(v) });
    this.u = { ...G, uBig: { value: 1 }, uGrip: { value: 0.2 }, uBrow: { value: 0.6 }, uMouth: { value: 0 }, uOpen: { value: 1 }, uShape: { value: 0 }, uPupil: { value: 0 }, uSoft: { value: 0.16 }, uDense: { value: 1 }, uRough: { value: 1 }, uFreq: { value: 0.3 }, uPull: { value: 0 }, uSpin: { value: 0 }, uGlow: { value: 3.4 }, uInner: { value: 0 }, /** How much of the fog in front of it counts. */ uVeil: { value: 0.35 }, uRim: { value: 2.6 }, /** Tears that gather in the eyes. */ uWell: { value: 0 }, uSteps: { value: 40 }, uHandL: { value: new Vector3(-2.9, -3.2, 0.9) }, uHandR: { value: new Vector3(2.9, -3.2, 0.9) }, uTo: { value: new Vector3() }, uLook: { value: new Vector3() }, uLit: c(look.lit ?? '#b9c6d4'), uDark: c(look.dark ?? '#34424f'), uSkyC: c(look.sky ?? '#33485c'), uGroundC: c(look.ground ?? '#060b10'), uGlowC: c(look.glow ?? '#9fe6ff'), uLocal: { value: null }, uWorld: { value: null } };
    const m = new ShaderMaterial({ glslVersion: GLSL3, side: BackSide, depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: SrcAlphaFactor, uniforms: this.u as never, vertexShader: 'out vec3 vWp; void main(){ vec4 w = modelMatrix*vec4(position,1.); vWp = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: FRAG });
    this.mesh = new Mesh(new BoxGeometry(10.4, 11.2, 9.2), m); this.mesh.layers.set(1); this.mesh.frustumCulled = false; this.u.uWorld.value = this.mesh.matrixWorld; const inv = this.mesh.matrixWorld.clone(); this.u.uLocal.value = inv; this.mesh.onBeforeRender = () => { inv.copy(this.mesh.matrixWorld).invert(); };
  }
  set(v: Record<string, number>) { for (const k in v) this.u[k].value = v[k]; }
}
