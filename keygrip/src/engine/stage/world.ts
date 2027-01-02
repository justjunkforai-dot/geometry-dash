import { Color, DirectionalLight, PointLight, Group, HalfFloatType, NoToneMapping, PCFShadowMap, PMREMGenerator, Scene, Vector3, WebGLRenderer, type Texture } from 'three';
import { G } from './air.ts';
import { GRADE, halton, Lens, type Aim, type Grade } from './lens.ts';
import { sky } from './sky.ts';

/** Light and weather of a moment. Every number can be mixed, so a storm can clear in the middle of a shot. */
export interface Mood {
  /** 0 is the storm, 1 the evening after it. */
  clear: number; sun: [number, number, number]; sunColour: string; sunPower: number; skyColour: string; skyPower: number; fog: string; thick: number; low: number; halo: number; wet: number; lamps: number; amb: number; grade: Partial<Grade>; noon?: number; night?: number; tint?: string; /** How bright the sky lights everything from all sides. */ round?: number;
}
export const STORM: Mood = { clear: 0, sun: [-0.42, 0.72, -0.5], sunColour: '#b9d6f2', sunPower: 1.25, skyColour: '#86a6c4', skyPower: 1.0, fog: '#1b2a35', thick: 0.021, low: 0.035, halo: 0.12, wet: 1, lamps: 1, amb: 0.5, grade: { exposure: 1.75, contrast: 1.12, saturation: 1.12, shadow: [0.84, 1, 1.14], light: [1.05, 1, 0.94], bloom: 0.24 } };
export const AFTER: Mood = { clear: 1, sun: [-0.62, 0.42, -0.66], sunColour: '#ffd3a0', sunPower: 4.6, skyColour: '#a9cdf5', skyPower: 1.15, fog: '#c99f86', thick: 0.0085, low: 0.06, halo: 0.5, wet: 0.75, lamps: 0.12, amb: 0.45, grade: { exposure: 1.12, contrast: 1.1, saturation: 1.16, shadow: [0.95, 0.99, 1.07], light: [1.05, 1, 0.94], bloom: 0.2 } };
/** A bright day in August. */
export const DAY: Mood = { ...AFTER, sun: [0.46, 0.74, 0.5], sunColour: '#fff1d8', sunPower: 5.2, skyColour: '#d3e4f6', skyPower: 1.7, fog: '#b9d8f2', thick: 0.0046, low: 0.05, halo: 0.25, wet: 0.06, lamps: 0, amb: 0.62, noon: 1, night: 0, tint: '#ffffff', round: 1, grade: { exposure: 1.02, contrast: 1.08, saturation: 1.13, shadow: [0.97, 1, 1.05], light: [1.03, 1, 0.96], bloom: 0.2 } };
/** The same day when something has eaten most of the light. */
export const DIM: Mood = { ...DAY, sun: [0.3, 0.6, -0.72], sunColour: '#9fb0ff', sunPower: 1.5, skyColour: '#8f83c0', skyPower: 0.9, fog: '#6a4f6e', thick: 0.0085, low: 0.04, halo: 0.3, lamps: 0.55, amb: 0.42, noon: 0.1, night: 0.35, tint: '#8c6f9e', round: 0.6, grade: { exposure: 1.3, contrast: 1.14, saturation: 1.18, shadow: [0.9, 0.96, 1.16], light: [1.06, 1, 0.94], bloom: 0.3 } };
/** A quiet night with every lamp on. */
export const NIGHT: Mood = { ...DAY, sun: [-0.42, 0.62, -0.66], sunColour: '#a9c4ff', sunPower: 1.5, skyColour: '#4f66a8', skyPower: 0.55, fog: '#1a2547', thick: 0.009, low: 0.06, halo: 0.25, wet: 0.35, lamps: 1, amb: 0.3, noon: 0.35, night: 1, tint: '#2b335a', round: 0.28, grade: { exposure: 1.5, contrast: 1.12, saturation: 1.15, shadow: [0.9, 0.98, 1.14], light: [1.07, 1, 0.92], bloom: 0.32 } };
const mixHex = (a: string, b: string, k: number) => `#${new Color(a).lerp(new Color(b), k).getHexString()}`, mixN = (a: number, b: number, k: number) => a + (b - a) * k;
const REST: Record<string, unknown> = { noon: 0, night: 0, tint: '#ffffff', round: 1 };
export function blend(a: Mood, b: Mood, k: number): Mood { const o = { ...a } as unknown as Record<string, unknown>; for (const q of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = ((a as never)[q] ?? REST[q]) as unknown, y = ((b as never)[q] ?? REST[q]) as unknown; o[q] = typeof x === 'number' ? mixN(x, y as number, k) : typeof x === 'string' ? mixHex(x, y as string, k) : Array.isArray(x) ? x.map((v: number, i) => mixN(v, (y as number[])[i], k)) : q === 'grade' ? grades(a.grade, b.grade, k) : x; } return o as unknown as Mood; }
const grades = (a: Partial<Grade>, b: Partial<Grade>, k: number): Partial<Grade> => { const o: Record<string, unknown> = {}; for (const q of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Grade>) { const x = a[q] ?? GRADE[q] ?? 0, y = b[q] ?? GRADE[q] ?? 0; o[q] = Array.isArray(x) ? x.map((v, i) => mixN(v, (y as number[])[i], k)) : mixN(x as number, y as number, k); } return o; };

/** What a moment of a film asks of the world. */
export interface Moment { aim: Aim; mood: Mood; /** What the two shadow lights look at, and how far around it. */ about?: Vector3; reach?: number; flash?: number; grade?: Partial<Grade>; /** Small lights for the people in front. */ lights?: Light[] }
export interface Light { at: Vector3; colour: string; power: number }
export interface Output { w: number; h: number; samples: number; fps: number; /** 180 degrees is the film standard. */ shutter?: number; msaa?: number }

/** Renderer, lights and sky. What stands in it is up to the film. */
export class World {
  readonly scene = new Scene(); readonly r: WebGLRenderer; readonly lens: Lens; readonly sky = sky(); readonly content = new Group(); private sun = new DirectionalLight('#fff', 1); private dome = new DirectionalLight('#fff', 1); private small = [0, 1, 2].map(() => new PointLight('#fff', 0, 14, 1.4)); private envs: Texture[]; /** Left out of the mirror. */ readonly flat: { visible: boolean }[] = []; mirror = true;
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    const r = (this.r = new WebGLRenderer({ canvas: canvas as HTMLCanvasElement, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })); r.toneMapping = NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap; r.setPixelRatio(1); this.lens = new Lens(r); void HalfFloatType;
    for (const [l, n] of [[this.sun, 2048], [this.dome, 1024]] as const) { l.castShadow = true; l.shadow.mapSize.set(n, n); l.shadow.camera.near = 0.1; this.scene.add(l, l.target); } this.scene.add(this.sky, this.content, ...this.small);
    const room = new Scene(); room.add(this.sky); const p = new PMREMGenerator(r), make = (m: Mood) => { this.air(m, 0); return p.fromScene(room, 0, 1, 1000).texture; }; this.envs = [make(STORM), make(AFTER), make(DAY)]; this.scene.add(this.sky); p.dispose();
  }
  private air(m: Mood, flash: number) { const d = new Vector3(...m.sun).normalize(); G.uSun.value.copy(d); G.uSunCol.value.set(m.sunColour).multiplyScalar(m.sunPower * 0.3); G.uFogCol.value.set(m.fog); G.uFog.value.set(m.thick, m.low, m.halo); G.uWet.value = m.wet; G.uAmb.value = m.amb; G.uClear.value = m.clear; G.uNoon.value = m.noon ?? 0; G.uNight.value = m.night ?? 0; G.uTint.value.set(m.tint ?? '#ffffff'); G.uFlash.value = flash; }
  /** Draws the moment `time`. `set` is called for every sample and moves things. */
  render(time: number, set: (time: number) => Moment, o: Output) { for (const _ of this.passes(time, set, o)); }
  passes(time: number, set: (time: number) => Moment, o: Output): Generator<number, void> {
    const { w, h } = o; if (this.r.domElement.width !== w || this.r.domElement.height !== h) this.r.setSize(w, h, false); const first = set(time), grade = { ...GRADE, ...first.mood.grade, ...first.grade };
    return this.lens.passes(this.scene, (t, i, n) => {
      const m = set(t), { mood } = m, about = m.about ?? m.aim.at, reach = m.reach ?? 3; this.air(mood, m.flash ?? 0); this.scene.environment = this.envs[mood.clear > 0.5 ? ((mood.noon ?? 0) > 0.3 ? 2 : 1) : 0]; this.scene.environmentIntensity = (mood.clear > 0.5 ? 1 : 1.1) * (mood.round ?? 1);
      // The sun is a small disc and the sky a whole half sphere: each sample picks another spot on them.
      const a = Math.PI * 2 * halton(i + 1, 2), q = Math.sqrt(n > 1 ? halton(i + 1, 3) : 0) * 0.035, d = new Vector3(...mood.sun).normalize(); d.x += Math.cos(a) * q; d.z += Math.sin(a) * q; this.light(this.sun, d.normalize(), about, reach); this.sun.color.set(mood.sunColour); this.sun.intensity = mood.sunPower + (m.flash ?? 0) * 5;
      const b = Math.PI * 2 * halton(i + 1, 5), e = Math.sqrt(n > 1 ? halton(i + 1, 7) : 0.12) * 0.97; this.light(this.dome, new Vector3(Math.cos(b) * e, Math.sqrt(1 - e * e), Math.sin(b) * e), about, reach * 1.15); this.dome.color.set(mood.skyColour); this.dome.intensity = mood.skyPower * (1 + (m.flash ?? 0) * 1.5); this.small.forEach((l, i) => { const s = m.lights?.[i]; l.intensity = s?.power ?? 0; if (s) { l.position.copy(s.at); l.color.set(s.colour); } }); return m.aim;
    }, { time, shutter: (o.shutter ?? 0.5) / o.fps, samples: o.samples, w, h, msaa: o.msaa, grade, before: () => { if (this.mirror) this.lens.reflect(this.scene, this.flat); } });
  }
  private light(l: DirectionalLight, d: Vector3, about: Vector3, reach: number) { l.target.position.copy(about); l.target.updateMatrixWorld(); l.position.copy(about).addScaledVector(d, reach * 2.5 + 12); const c = l.shadow.camera; if (c.right !== reach) { c.left = c.bottom = -reach; c.right = c.top = reach; c.far = reach * 5 + 30; c.updateProjectionMatrix(); } const texel = (reach * 2) / l.shadow.mapSize.x; l.shadow.bias = -0.00006 * reach - 0.00012; l.shadow.normalBias = texel * 1.6; l.shadow.radius = 1.4; }
}
