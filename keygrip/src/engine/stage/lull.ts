import { CanvasTexture, Color, DoubleSide, Group, Mesh, MeshPhysicalMaterial, type Object3D, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three';
import { G } from './air.ts';
import { CloudBeing } from './cloud.ts';
import { type FaceState } from './face.ts';
import { Figure } from './figure.ts';
import { FOLKS, NELL, ROOK } from './nell.ts';
import { poseOf, type Pose } from './poses.ts';
import { lock, part, stuff } from './shape.ts';
import { bolt, Rain, Ring, Sea, Splashes, Wave } from './sky.ts';
import { Space } from './space.ts';
import { ballGeo } from './kit.ts';
import { fishGeo, LampLights, town } from './town.ts';
import { Umbrella } from './umbrella.ts';
import { AFTER, blend, STORM, type Light, type Moment, type Mood, type World } from './world.ts';

export const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** A pose with a person attached: where, which way, what they do and how they look while doing it. */
export interface Stand { x: number; z: number; y?: number; yaw: number; act?: string; t?: number; d?: number; seed?: number; wind?: number; face?: Partial<FaceState>; talk?: number; /** Changes the pose before it is taken. */ tune?: (p: Pose) => void }
/** What the weather does at a moment. */
export interface Sky { clear: number; /** Rain everywhere, 0 to 1. */ rain?: number; /** Metres the rain has fallen so far, and how fast it falls now. */ fall?: number; speed?: number; flash?: number; lamps?: number; wet?: number; /** Light of another kind than the storm and the evening after it. */ mood?: Mood }

/** The town of Lull with everybody in it. A film puts them where it needs them, for every single moment anew. */
export class Lull {
  readonly world: World; readonly town = town(); readonly sea = new Sea(); readonly wave = new Wave(); readonly rain = new Rain(); readonly drip = new Rain(330); readonly splash = new Splashes(); readonly patter = new Splashes(160); readonly lights = new LampLights(4);
  readonly hero = new Figure(ROOK, 2); readonly nell = new Figure(NELL, 1); /** The paper tag that everything lost gets sooner or later. */ readonly tag = paperTag(); readonly folks = FOLKS.map((f, i) => new Figure(f, i + 3)); readonly storm = new CloudBeing(); readonly tiny = new CloudBeing({ lit: '#ffffff', dark: '#dfe9f5', sky: '#d6e6fa', ground: '#8f97ab' }); readonly um = new Umbrella(); readonly ring = new Ring(); readonly space = new Space(); readonly bolts: Mesh[]; readonly fish: Mesh[];
  /** Faces are drawn once per picture, not once per sample. */ faces = true;
  constructor(world: World) {
    this.world = world; this.bolts = [bolt(3, V(-16, 34, -52), V(-11, -1, -46), 0.2), bolt(8, V(17, 36, -56), V(21, -1, -50), 0.2), bolt(12, V(-5, 36, -62), V(-24, 0, -58), 0.2), bolt(21, V(6, 30, -50), V(12.6, 9.2, -40), 0.16)]; const scale = stuff('#ff7d33', null, { rough: 0.28, metal: 0.15, clear: 1 }); this.fish = Array.from({ length: 7 }, () => { const m = new Mesh(fishGeo(), scale); m.castShadow = true; for (const s of [-1, 1]) { const w = part(ballGeo(8), stuff('#fbfbf5', null, { rough: 0.2, clear: 1 }), 0.128, 0.014, s * 0.0275), b = part(ballGeo(8), stuff('#0b0b0e', null, { rough: 0.1, clear: 1 }), 0.131, 0.015, s * 0.0345); w.scale.set(0.0165, 0.0165, 0.011); b.scale.set(0.0095, 0.0095, 0.0075); m.add(w, b); } return m; });
    Object.assign(this.tiny.u, {}); this.tiny.set({ uBig: 0, uShape: 1, uPupil: 1, uBrow: -0.5, uGlow: 1, uInner: 0, uVeil: 0, uRough: 0.4, uFreq: 0.5, uRim: 0.9, uSoft: 0.1 }); this.drip.u.uOnly.value = 1;
    const { content, flat } = world; content.add(this.town.root, this.sea.mesh, this.wave.mesh, this.rain.mesh, this.drip.mesh, this.splash.mesh, this.patter.mesh, this.lights.root, this.hero.root, this.nell.root, this.tag, ...this.folks.map((f) => f.root), this.storm.mesh, this.tiny.mesh, this.um.root, this.ring.mesh, this.space.mesh, ...this.bolts, ...this.fish); flat.push(this.town.ground, this.sea.mesh, this.wave.mesh);
  }
  /** Things that only some films bring along. `clear` puts them away. */ readonly extra: Object3D[] = [];
  /** Everything back to an empty town. */
  clear() {
    for (const o of this.extra) o.visible = false;
    for (const o of [this.wave.mesh, this.rain.mesh, this.drip.mesh, this.splash.mesh, this.patter.mesh, this.hero.root, this.nell.root, this.tag, this.storm.mesh, this.tiny.mesh, this.um.root, this.ring.mesh, this.space.mesh, ...this.bolts, ...this.fish, ...this.folks.map((f) => f.root)]) o.visible = false;
    for (const o of [this.town.root, this.sea.mesh, this.lights.root, this.world.sky]) o.visible = true; this.world.mirror = true; G.uTrailR.value = 0;
    this.rain.u.uSuck.value = this.wave.u.uSuck.value = 0; this.wave.u.uRise.value = 1; this.storm.set({ uPull: 0, uSpin: 0, uBrow: 0.9, uMouth: 0, uOpen: 1, uInner: 0.5, uGlow: 3.4, uShape: 0, uPupil: 0, uVeil: 0.35, uDense: 1, uRim: 2.6, uBig: 1, uRough: 1, uFreq: 0.3, uSoft: 0.16 }); this.storm.mesh.rotation.set(0, 0, 0); (this.storm.u.uHandL.value as Vector3).set(-2.9, -3.2, 0.9); (this.storm.u.uHandR.value as Vector3).set(2.9, -3.2, 0.9); this.tiny.set({ uBrow: -0.5, uMouth: 0.1, uOpen: 1, uWell: 0 }); (this.tiny.u.uLook.value as Vector3).set(0, 0, 0); this.tiny.mesh.rotation.set(0, 0, 0); this.tiny.mesh.scale.setScalar(0.17); this.um.inside.uniforms.uSwirl.value = 0; this.um.inside.uniforms.uPower.value = 1; this.um.open(0); this.um.root.scale.setScalar(1); this.nell.free('L'); this.nell.free('R'); this.hero.free('L'); this.hero.free('R'); this.hero.drip!.lower(0); this.hero.drip!.wake(0); this.hero.drip!.wind.set(0.35, 0, -0.9); this.hero.drip!.spread = 0;
  }
  put(f: Figure, s: Stand) {
    const t = s.t ?? 0, p = poseOf(s.act ?? 'stand', t, s.d ?? 3, s.seed ?? f.seed); s.tune?.(p); f.root.visible = true; f.pose(p, t, s.wind ?? 0.2); f.root.position.set(s.x + Math.sin(s.yaw) * p.go * f.height, s.y ?? 0, s.z + Math.cos(s.yaw) * p.go * f.height); f.root.rotation.y = s.yaw; if (this.faces) f.feel(s.face ?? {}, t, s.talk ?? 0); return p;
  }
  /** Weather, light and everything that moves by itself. `at` is what the picture is about. */
  air(t: number, sky: Sky, at: Vector3, eye: Vector3): Mood {
    const m = { ...(sky.mood ?? blend(STORM, AFTER, sky.clear)) }; if (sky.lamps !== undefined) m.lamps = sky.lamps; if (sky.wet !== undefined) m.wet = sky.wet; const windy = 1 - sky.clear; G.uRain.value = sky.rain ?? 0;
    this.town.move(t, 0.15 + 0.5 * windy, windy); this.town.glow(m.lamps); this.sea.u.uRough.value = 0.25 + 0.75 * windy; this.sea.u.uFoam.value = 0.35 + 0.65 * windy; const r = this.rain, on = (sky.rain ?? 0) > 0.001; r.mesh.visible = on; this.splash.mesh.visible = on && (sky.speed ?? 9) > 4; r.u.uAmount.value = sky.rain ?? 0; r.u.uFall.value = sky.fall ?? t * 9; r.u.uSpeed.value = sky.speed ?? 9; r.u.uAt.value.copy(at).lerp(eye, 0.5); this.splash.u.uClock.value = t; this.splash.u.uAt.value.copy(at); this.splash.u.uAmount.value = sky.rain ?? 0;
    this.lights.place(this.town.lamps, at, m.lamps); r.u.uLampK.value = m.lamps; const near = this.town.lamps.slice().sort((a, b) => a.distanceToSquared(at) - b.distanceToSquared(at)); for (let i = 0; i < 3; i++) { r.u.uLamp.value[i].copy(near[i]); this.drip.u.uLamp.value[i].copy(near[i]); } this.drip.u.uLampK.value = m.lamps; return m;
  }
  /** Rain that falls on one person only. */
  only(x: number, z: number, top: number, t: number, wide = 0.7, amount = 1, floor = 0) { const u = this.drip.u; this.drip.mesh.visible = amount > 0; u.uAt.value.set(x, floor, z); u.uBox.value.set(wide, top - floor, wide); u.uFall.value = t * 5.2; u.uSpeed.value = 5.2; u.uAmount.value = amount; u.uSize.value = 0.62; u.uShine.value = 0.34; if (floor === 0) { const p = this.patter; p.mesh.visible = amount > 0; p.u.uAt.value.set(x, 0, z); p.u.uReach.value = wide * 0.62; p.u.uClock.value = t; p.u.uAmount.value = amount; } }
  /** A wet track on dry stones. */
  trail(x0: number, z0: number, x1: number, z1: number, r: number) { G.uTrail.value.set(x0, z0, x1, z1); G.uTrailR.value = r; }
  /** Puts the umbrella with its shaft along `dir`; `at` is the end with the handle. */
  staff(at: Vector3, dir: Vector3, spin = 0) { const r = this.um.root; r.visible = true; r.position.copy(at); r.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().normalize()).multiply(new Quaternion().setFromAxisAngle(V(0, 1, 0), spin)); r.updateMatrixWorld(true); }
  /** A point on the umbrella's shaft in the world. */
  shaft(y: number, x = 0, z = 0) { return V(x, y, z).applyMatrix4(this.um.root.matrixWorld); }
  /** He carries it closed against his shoulder, the other hand in his pocket. */
  carry(pocket = true) { const c = this.hero.chest; this.hero.root.updateMatrixWorld(true); const at = V(-0.262, 0.1, 0.2).applyMatrix4(c.matrixWorld), dir = V(-0.09, 0.94, -0.33).normalize().transformDirection(c.matrixWorld); this.staff(at.addScaledVector(dir, -0.07), dir, 2.4); this.hero.hold('R', this.shaft(0.07), dir, 0.92, 0.9); if (pocket) this.pocket('L'); }
  /** One hand in the coat pocket, as if none of this mattered. */
  pocket(side: 'L' | 'R') { const c = this.hero.chest, k = side === 'L' ? 1 : -1; this.hero.root.updateMatrixWorld(true); this.hero.hold(side, V(k * 0.168, -0.055, 0.05).applyMatrix4(c.matrixWorld), V(k * 0.3, 0, 1).normalize().transformDirection(c.matrixWorld), 0.4, 1.4); }
  /** Hangs the tag on somebody. */
  tagged(o: Mesh, t = 9, k = 1) { const g = this.tag; g.visible = true; g.scale.setScalar(k); o.updateMatrixWorld(true); g.position.copy(V(0.42, -0.72, 0.55).applyMatrix4(o.matrixWorld)); g.rotation.set(0, Math.PI + 0.1, Math.sin(t * 5.2) * 0.5 * Math.exp(-t * 0.9) + Math.sin(t * 2.1) * 0.05); }
  strike(i: number, k: number) { const b = this.bolts[i]; b.visible = k > 0.01; (b.userData.power as { value: number }).value = k; }
  moment(eye: Vector3, at: Vector3, fov: number, mood: Mood, o: Partial<Moment> & { lens?: number; focus?: number; roll?: number } = {}): Moment { const { lens, focus, roll, ...rest } = o; if (rest.lights?.length === 1) rest.lights = this.portrait(rest.lights[0], eye, at, mood.clear); return { aim: { eye, at, fov, lens: lens ?? 0, focus, roll: roll ?? 0 } as Moment['aim'], mood, ...rest }; }
  /** By day one light in front is not enough: the eyes need light from below the hair, and two lights from behind, one warm and one cool, cut the figure out of the street. */
  private portrait(key: Light, eye: Vector3, at: Vector3, clear: number): Light[] { const k = Math.max(0, clear * 2 - 1); if (!k) return [key]; const d = at.clone().sub(eye).setY(0).normalize(), side = V(-d.z, 0, d.x), rim = (x: number, colour: string, power: number): Light => ({ at: at.clone().addScaledVector(d, 1.15).addScaledVector(side, x).setY(at.y + 0.7), colour, power: power * k }); return [{ ...key, at: key.at.clone().setY(key.at.y - 0.35 * k), colour: '#ffe9d2', power: key.power * (1 + 1.1 * k) }, rim(1.05, '#9fd0ff', 12), rim(-1.05, '#ffd39a', 12)]; }
}
/** LOST & FOUND, and a number. */
function paperTag(): Group {
  const c = document.createElement('canvas'); c.width = 256; c.height = 384; const g = c.getContext('2d')!; g.fillStyle = '#e9dcc0'; g.fillRect(0, 0, 256, 384); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(120,90,50,${0.05 * ((i * 37) % 10) / 10})`; g.fillRect((i * 97) % 256, (i * 53) % 384, 3, 2); } g.strokeStyle = '#9b2226'; g.lineWidth = 7; g.strokeRect(16, 16, 224, 352); g.fillStyle = '#3a2f26'; g.beginPath(); g.arc(128, 46, 13, 0, 7); g.fill(); g.textAlign = 'center'; g.fillStyle = '#2a2320'; g.font = '700 42px "Archivo Variable", sans-serif'; g.fillText('LOST', 128, 122); g.font = '500 27px "Archivo Variable", sans-serif'; g.fillText('and found', 128, 154); g.fillStyle = '#9b2226'; g.font = '800 128px "Archivo Variable", sans-serif'; g.fillText('1', 128, 306); g.font = '600 30px "Archivo Variable", sans-serif'; g.fillText('No.', 62, 232);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; const o = new Group(), m = new Mesh(new PlaneGeometry(0.1, 0.15), new MeshPhysicalMaterial({ map: t, side: DoubleSide, roughness: 0.9 })); m.position.y = -0.155; m.castShadow = true; o.add(m, part(lock([[0, 0, 0], [0.006, -0.05, 0], [0, -0.097, 0.001]], () => 0.0018, { seg: 6, steps: 10 }), stuff('#8d6b45', null, { rough: 0.9 }))); return o;
}
export { Color };
