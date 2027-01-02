import type { Ctx, Tone } from './tone.ts';

/* Loops that are painted per pixel. They have a small WebGL canvas of their own, and time is the only thing that moves them. */
const HEAD = `#version 300 es
precision highp float; out vec4 o; uniform vec2 size; uniform float t; uniform vec3 tone;
vec3 hsl(float h, float s, float l) { vec3 k = mod(vec3(0., 8., 4.) + h / 30., 12.); return l - s * min(l, 1. - l) * max(min(min(k - 3., 9. - k), 1.), -1.); }
vec3 ink(float turn, float l) { return hsl(tone.x + turn, max(.7, tone.y), l); }
float hash(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
float hash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;
const LIQUID = `${HEAD}
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * noise(p); p = mat2(1.5, 1.1, -1.1, 1.5) * p; a *= .38; } return s; }
vec2 warp; vec2 warp2;
float fold(vec2 p) { warp = vec2(fbm(p + .1 * t), fbm(p + vec2(5.2, 1.3) - .09 * t)); warp2 = vec2(fbm(p + 2.6 * warp + vec2(1.7, 9.2) + .13 * t), fbm(p + 2.6 * warp + vec2(8.3, 2.8) - .11 * t)); return fbm(p + 2.9 * warp2); }
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * size) / min(size.x, size.y) * 1.5 + vec2(t * .04, 3.);
  float e = .012, h = fold(p); vec2 a = warp, b = warp2; float hx = fold(p + vec2(e, 0)), hy = fold(p + vec2(0, e));
  vec3 n = normalize(vec3((h - hx) / e * .3, (h - hy) / e * .3, 1.)), l = normalize(vec3(-.5, .7, .75)), v = vec3(0, 0, 1);
  // Inks that were poured one after the other and never quite mix.
  float k = h * 12. + b.x * 3. + a.y * 2., f = fract(k), w = fwidth(k) * 1.2 + .03, n0 = floor(k); vec3 inks[5] = vec3[5](ink(0., .54), ink(-16., .24), vec3(.96, .95, .93), ink(24., .74), ink(168., .6));
  vec3 c = mix(inks[int(mod(n0 - 1., 5.))], inks[int(mod(n0, 5.))], smoothstep(0., w, f));
  float d = max(0., dot(n, l)), s = pow(max(0., dot(reflect(-l, n), v)), 46.), s2 = pow(max(0., dot(reflect(-normalize(vec3(.7, -.2, .6)), n), v)), 18.);
  c = c * (.42 + .78 * d) + vec3(1.) * s * .75 + ink(40., .7) * s2 * .22; vec2 q = gl_FragCoord.xy / size - .5; c *= 1. - dot(q, q) * .55;
  o = vec4(pow(c, vec3(.92)), 1.);
}`;
const RUNNER = `${HEAD}
const float GAP = 9., V = 8.5; float cam;
float lane(float n) { return n < 2. ? 0. : floor(hash(n * 1.37) * 3.) - 1.; }
/** Where the ball is across the track: it changes lanes between two walls. */
float path(float z) { float n = floor(z / GAP), f = fract(z / GAP); return mix(lane(n), lane(n + 1.), smoothstep(.12, .62, f)) * 1.12; }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float ballZ; float mat;
float walls(vec3 p) { float n = floor(p.z / GAP + .5), d = 1e3; if (n < 2.) return 1e3; float free = lane(n); vec3 q = p; q.z -= n * GAP; for (float k = -1.; k < 2.; k++) if (abs(k - free) > .5) { float tall = .34 + .5 * hash(n * 3.1 + k); d = min(d, box(q - vec3(k * 1.12, tall, 0), vec3(.5, tall, .34), .07)); } return d; }
float coins(vec3 p) { float n = floor(p.z / 1.5), z = (n + .5) * 1.5; if (z < ballZ + .2 || mod(n, 6.) > 3.5) return 1e3; vec3 q = p - vec3(path(z), .5, z); float a = t * 3. + n * .4; q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz; return max(length(q.xy) - .2, abs(q.z) - .035) - .015; }
float map(vec3 p) {
  float d = box(p - vec3(0, -.3, p.z), vec3(1.82, .3, 1.), .06); mat = 0.;
  float w = walls(p); if (w < d) { d = w; mat = 1.; } float c = coins(p); if (c < d) { d = c; mat = 2.; }
  float b = length(p - vec3(path(ballZ), .42, ballZ)) - .42; if (b < d) { d = b; mat = 3.; } return d;
}
vec3 bent(vec3 p) { float z = p.z - cam; p.x -= z * z * .006 * sin(cam * .021); p.y += z * z * .0042; return p; }
vec3 sky(vec2 q) { vec3 c = mix(ink(195., .1), ink(150., .3), smoothstep(-.1, .55, q.y)); c += ink(20., .5) * exp(-5. * abs(q.y - .1)) * .55; vec2 k = q * 38.; float s = hash2(floor(k)); c += step(.94, s) * smoothstep(.16, .03, length(fract(k) - .5)) * smoothstep(.08, .4, q.y) * (.55 + .45 * sin(t * 2. + s * 900.)); return c; }
void main() {
  vec2 q = (gl_FragCoord.xy - .5 * size) / min(size.x, size.y); ballZ = t * V + 6.; cam = ballZ - 5.4; float cx = mix(path(ballZ), path(ballZ - 1.5), .5) * .55;
  vec3 ro = vec3(cx, 2.75, cam), rd = normalize(vec3(q.x, q.y - .36, 1.02)); float d = 0., h = 0., glow = 0.; bool hit = false; vec3 p;
  for (int i = 0; i < 84; i++) { p = bent(ro + rd * d); h = map(p); if (h < .0025 * d + .001) { hit = true; break; } if (mat > 1.5 && mat < 2.5) glow += .012 / (.02 + h); d += h * .78; if (d > 62.) break; }
  vec2 g = vec2(q.x, q.y + .02); vec3 c = sky(g);
  if (hit) {
    float m = mat; vec2 e = vec2(.004, 0); vec3 n = normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx))), l = normalize(vec3(-.5, .85, -.35)), k; float fr = pow(1. - max(0., dot(n, -rd)), 3.);
    if (m < .5) { float u = abs(p.x), line = smoothstep(.035, .0, abs(u - .56)) * step(.45, fract(p.z * .5)), edge = smoothstep(.1, .0, abs(u - 1.72)), tile = .5 + .5 * step(.5, fract(p.z / 3.)); k = ink(200., .09 + .035 * tile); k += line * ink(0., .35) + edge * ink(0., .62) * 1.1; }
    else if (m < 1.5) { float n2 = floor(p.z / GAP + .5); k = ink(140. + 60. * hash(n2), .5); k *= .55 + .45 * smoothstep(0., 1., p.y); k += smoothstep(.06, .0, abs(fract(p.y * 2.5) - .5) - .02) * .08; }
    else if (m < 2.5) k = mix(hsl(46., 1., .56), vec3(1.), .15);
    else { vec3 b = p - vec3(path(ballZ), .42, ballZ); float a = -ballZ / .42; b.yz = mat2(cos(a), -sin(a), sin(a), cos(a)) * b.yz; float s = smoothstep(.03, .0, abs(b.x) - .09) + smoothstep(.03, .0, abs(b.y) - .05); k = mix(ink(0., .56), vec3(.97), min(1., s)); }
    float sh = 1.; for (float i = 1.; i < 6.; i++) sh = min(sh, .35 + 3.2 * map(p + l * i * .16) / (i * .16) * .5); sh = clamp(sh, .35, 1.);
    float df = max(0., dot(n, l)), sp = pow(max(0., dot(reflect(rd, n), l)), m < .5 ? 20. : 60.); vec3 lit = k * (.38 + .85 * df * sh) + sp * sh * (m < .5 ? .1 : .7) + fr * ink(20., .6) * (m < .5 ? .28 : .4);
    c = mix(lit, sky(vec2(q.x, .1)), smoothstep(22., 58., d));
  }
  c += hsl(46., 1., .6) * min(glow, 1.) * .35; vec2 v = gl_FragCoord.xy / size - .5; c *= 1. - dot(v, v) * .5; o = vec4(pow(c, vec3(.9)), 1.);
}`;

let canvas: HTMLCanvasElement | OffscreenCanvas | null = null, gl: WebGL2RenderingContext | null = null; const made = new Map<string, { p: WebGLProgram; at: Record<string, WebGLUniformLocation | null> } | null>();
function program(id: string, source: string) {
  if (made.has(id)) return made.get(id)!; const g = gl!, p = g.createProgram()!;
  for (const [kind, text] of [[g.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }'], [g.FRAGMENT_SHADER, source]] as const) { const s = g.createShader(kind)!; g.shaderSource(s, text); g.compileShader(s); g.attachShader(p, s); }
  g.linkProgram(p); const ok = g.getProgramParameter(p, g.LINK_STATUS); if (!ok && !g.isContextLost()) console.error(g.getAttachedShaders(p)?.map((s) => g.getShaderInfoLog(s)).join('\n'));
  const r = ok ? { p, at: Object.fromEntries(['size', 't', 'tone'].map((n) => [n, g.getUniformLocation(p, n)])) } : null; made.set(id, r); return r;
}
const SOURCES = { liquid: LIQUID, runner: RUNNER };
/** Paints a loop and copies it over. Returns false where this is not possible, so that something else can be shown. */
export function drawShader(g: Ctx, id: keyof typeof SOURCES, t: number, w: number, h: number, tone: Tone, fine = 1): boolean {
  if (!canvas) { canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas'); gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }) as WebGL2RenderingContext | null; canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); made.clear(); }); }
  if (!gl || gl.isContextLost()) return false; const r = program(id, SOURCES[id]); if (!r) return false;
  // Soft pictures do not get better above this size, only slower.
  const k = Math.min(1, 1080 / Math.max(w, h)) * fine, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  gl.viewport(0, 0, W, H); gl.useProgram(r.p); gl.uniform2f(r.at.size, W, H); gl.uniform1f(r.at.t, t); gl.uniform3f(r.at.tone, tone.h, tone.s / 100, tone.l / 100); gl.drawArrays(gl.TRIANGLES, 0, 3);
  g.drawImage(canvas as CanvasImageSource, 0, 0, w, h); return true;
}
