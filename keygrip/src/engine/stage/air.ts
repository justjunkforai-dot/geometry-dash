import { Color, Data3DTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, RedFormat, RepeatWrapping, RGFormat, ShaderChunk, UnsignedByteType, Vector2, Vector3, Vector4, type Material, type Texture } from 'three';

/** What everything in the picture has in common: the moment, the weather, the sun and the depth of the scene. One object, shared by every shader. */
export const G = {
  uTime: { value: 0 }, /** Differs for every sample of a picture, 0 to 1. */ uSeed: { value: 0 }, /** Weight of one sample. */ uK: { value: 1 },
  uDepth: { value: null as Texture | null }, uRes: { value: new Vector2(1, 1) }, uInv: { value: new Matrix4() }, uEye: { value: new Vector3() },
  uSun: { value: new Vector3(0, 1, 0) }, uSunCol: { value: new Color(1, 1, 1) }, uFogCol: { value: new Color(0.1, 0.14, 0.18) }, /** How thick, how low it lies, how much it glows around the sun. */ uFog: { value: new Vector3(0.02, 0.05, 0.5) },
  uWet: { value: 1 }, uRain: { value: 1 }, uAmb: { value: 0.5 }, uFlash: { value: 0 }, uMirror: { value: null as Texture | null }, uMirrorOn: { value: 0 }, uClear: { value: 0 },
  uNoise: { value: null as Data3DTexture | null }, /** A wet track on a dry street: from x, z to x, z. */ uTrail: { value: new Vector4(0, 0, 0, 0) }, uTrailR: { value: 0 },
  /** 1 is the middle of a bright day, 0 the evening. */ uNoon: { value: 0 }, /** Stars, and how dark it is. */ uNight: { value: 0 }, /** Colours the whole sky. */ uTint: { value: new Color(1, 1, 1) },
};
const USE = 'uniform float uTime,uSeed,uWet,uRain,uAmb,uFlash,uMirrorOn,uClear; uniform vec3 uSun,uSunCol,uFogCol,uFog; uniform vec2 uRes; uniform vec4 uTrail; uniform float uTrailR; uniform sampler2D uMirror;\n';
export const HAZE = `vec3 haze(vec3 rd){ float s = max(dot(rd, uSun), 0.); return uFogCol*(1.+uFlash*1.6) + uSunCol*uFog.z*(pow(s, 6.)*.35 + pow(s, 40.)*.5); }
  float fogged(vec3 eye, vec3 p){ float d = length(p-eye), y = max(0., mix(eye.y, p.y, .6)); return 1.-exp(-pow(d*uFog.x, 1.25)*exp(-y*uFog.y)); }`;
const WET = `
  // Rings that drops make in a thin film of water.
  float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  vec2 ripples(vec2 p, float t){ vec2 sum = vec2(0.); for(int l=0;l<2;l++){ vec2 q = p*(l==0?3.1:4.7)+float(l)*7.3, id = floor(q); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 c = id+vec2(x,y); float r = h21(c), a = fract(t*(.8+r*.5)+r*17.), n = floor(t*(.8+r*.5)+r*17.); vec2 o = vec2(h21(c+n*.37), h21(c+n*.71+3.)), d = q-c-o; float len = length(d), w = (len-a*.95)*26.; sum += d/max(len,1e-3)*sin(w)*exp(-w*w*.12)*(1.-a)*(1.-a); } } return sum; }`;

const done = new WeakSet<Material>();
export interface Weather { /** 1 takes up water and gets darker, 0 lets it run off. */ soak?: number; /** The street: puddles, rings and the reflection of the town. */ ground?: boolean }
/** Puts a surface into the weather: fog, wetness, and light from the sky that corners do not get. */
export function weather<M extends Material>(m: M, o: Weather = {}): M {
  if (done.has(m)) return m; done.add(m); const was = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    was(s, r); for (const k of ['uTime', 'uSeed', 'uWet', 'uRain', 'uAmb', 'uFlash', 'uMirrorOn', 'uClear', 'uSun', 'uSunCol', 'uFogCol', 'uFog', 'uRes', 'uMirror', 'uTrail', 'uTrailR'] as const) s.uniforms[k] = G[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 w = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n w = instanceMatrix*w;\n#endif\n vWp = (modelMatrix*w).xyz; }');
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp;\n${USE}${HAZE}\n${o.ground ? WET : ''}`);
    f = f.replace('#include <lights_fragment_maps>', ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal )', 'irradiance += uAmb*getIBLIrradiance( geometryNormal )'));
    if (o.ground) {
      f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec2 tb = uTrail.zw-uTrail.xy, tp = vWp.xz-uTrail.xy; float tk = clamp(dot(tp,tb)/max(dot(tb,tb),1e-4),0.,1.), td = length(tp-tb*tk)+(texture2D(roughnessMap, vWp.xz*.19).g-.5)*.5; float wetHere = max(uWet, smoothstep(uTrailR, uTrailR*.62, td)*step(.01,uTrailR)*(.55+.45*tk));
        float pool = smoothstep(.34, .62, texture2D(roughnessMap, vWp.xz*.021+.37).g*.55 + texture2D(map, vWp.xz*.047).g*.55)*wetHere, film = wetHere*(.55+.45*pool); roughnessFactor = mix(roughnessFactor, .05, film*.8); diffuseColor.rgb *= mix(1., .42, film);`);
      f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 up = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); normal = normalize(mix(normal, up, pool*.93)); float near = exp(-length(vWp-cameraPosition)*.16); vec2 rp = ripples(vWp.xz, uTime)*uRain*wetHere*near*.32; normal = normalize(normal + (viewMatrix*vec4(rp.x,0.,rp.y,0.)).xyz); }`);
      f = f.replace('#include <opaque_fragment>', `if (uMirrorOn > .5) { vec3 wn = normalize((vec4(normal,0.)*viewMatrix).xyz), v = normalize(cameraPosition-vWp); vec2 suv = gl_FragCoord.xy/uRes; float d = length(cameraPosition-vWp);
          vec2 j = (vec2(h21(gl_FragCoord.xy+uSeed*91.), h21(gl_FragCoord.yx+uSeed*57.+3.))-.5)*(.012+.07*(1.-pool)); vec2 off = wn.xz*.55+j; suv += vec2(off.x, abs(off.y)*.8+j.y*2.2)*vec2(1.,1.)/(1.+d*.06);
          float fr = .035+.965*pow(1.-max(dot(v, normalize(mix(vec3(0.,1.,0.),wn,.4))),0.),5.); outgoingLight = mix(outgoingLight, outgoingLight*.55 + min(texture2D(uMirror, vec2(1.-suv.x, suv.y)).rgb, vec3(6.))*(.25+.75*pool), clamp(film*(fr*.9+.16*pool+.05), 0., 1.)); }\n#include <opaque_fragment>`);
    } else if (o.soak) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, roughnessFactor*.5, uWet*${(0.9 * o.soak).toFixed(2)}); diffuseColor.rgb *= 1.-uWet*${(0.3 * o.soak).toFixed(2)};`);
    else f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor *= 1.-.35*uWet;');
    f = f.replace('#include <fog_fragment>', '{ vec3 rd = normalize(vWp-cameraPosition); gl_FragColor.rgb = mix(gl_FragColor.rgb, haze(rd), fogged(cameraPosition, vWp)); }\n#include <fog_fragment>'); s.fragmentShader = f;
  };
  // The renderer shares a program between materials with the same key, so what the material changed by itself has to be part of it.
  const own = was.toString(), key = `w${o.ground ? 'g' : ''}${o.soak ?? 0}:${own.length}:${own.slice(0, 160)}`; m.customProgramCacheKey = () => key; return m;
}

/** Cauliflower noise in a cube that repeats: rounded lumps in red, finer ones in green. Clouds are carved out of it. */
export function cloudNoise(): Data3DTexture {
  if (G.uNoise.value) return G.uNoise.value; const N = 64, out = new Uint8Array(N * N * N * 2), { floor, sqrt, min } = Math, rnd = (x: number, y: number, z: number, s: number) => { let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 974711)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const worley = (n: number, seed: number) => { // Distance to the nearest of one point per cell, upside down, so that the lumps are round and the gaps are sharp.
    const p = new Float32Array(n * n * n * 3); for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { p[i++] = x + rnd(x, y, z, seed); p[i++] = y + rnd(x, y, z, seed + 1); p[i++] = z + rnd(x, y, z, seed + 2); }
    return (X: number, Y: number, Z: number) => { const x = X * n, y = Y * n, z = Z * n, a = floor(x), b = floor(y), c = floor(z); let d = 9; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const u = (a + i + n) % n, v = (b + j + n) % n, w = (c + k + n) % n, q = (w * n * n + v * n + u) * 3, dx = p[q] - u + a + i - x, dy = p[q + 1] - v + b + j - y, dz = p[q + 2] - w + c + k - z, e = dx * dx + dy * dy + dz * dz; if (e < d) d = e; } return 1 - min(1, sqrt(d)); };
  };
  const A = worley(4, 1), B = worley(8, 5), C = worley(16, 9), D = worley(24, 13);
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N, w = z / N, a = A(u, v, w), b = B(u, v, w), c = C(u, v, w); out[i++] = (a * 0.6 + b * 0.28 + c * 0.12) * 255; out[i++] = (b * 0.5 + c * 0.32 + D(u, v, w) * 0.18) * 255; }
  const t = new Data3DTexture(out, N, N, N); t.format = RGFormat; t.type = UnsignedByteType; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.generateMipmaps = true; t.needsUpdate = true; return (G.uNoise.value = t);
}
export { RedFormat, Vector4 };
