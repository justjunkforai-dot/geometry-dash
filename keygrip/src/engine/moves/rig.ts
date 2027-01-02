import type { Scene } from '../scene.ts';
import { ASPECTS, type Pose, type Shot } from '../types.ts';
import { clamp, dot, frustum, lerp, mmul, normalize, project, qaxis, qbetween, qmul, qslerp, viewMatrix, type Mat4, type Quat, type Vec3 } from '../math.ts';
import { moveById, type Move } from './catalog.ts';
import { speedAt } from './speed.ts';
import { effectById } from '../effects/catalog.ts';

/** Half-width of the long edge at distance 1: a 36 mm lens on a full-frame sensor. */
const TAN = 0.5;
export const BASE_MM = 36;
const ID: Quat = [0, 0, 0, 1];

/** How disparity becomes distance for a given shot: whatever the camera looks at sits at distance 1. */
export interface Relief { k: number; at: number; tanX: number; tanY: number }
export const inverseDepth = (r: Relief, d: number) => Math.max(0.06, 1 + r.k * (d - r.at));

export interface CameraFrame {
  view: Mat4; proj: Mat4; position: Vec3; orientation: Quat;
  /** Frustum edges as tangents: left, right, bottom, top. */
  edges: [number, number, number, number];
  /** Inverse distance that is sharp, and how fast sharpness falls off. */
  focus: number; blur: number;
}
export interface Rig {
  relief: Relief;
  subject: Vec3;
  /** Output width / height. */
  aspect: number;
  /** Frame edges at distance 1 before any zoom: left, right, bottom, top. */
  base: [number, number, number, number];
  /** Constant crop and damping that keep the edges of the picture out of frame. */
  guard: { zoom: number; damp: number };
  at(t: number): CameraFrame;
}

export function shotAspect(scene: Pick<Scene, 'width' | 'height'>, shot: Shot): number {
  return shot.aspect === 'source' ? clamp(scene.width / scene.height, 0.4, 2.4) : ASPECTS[shot.aspect];
}

export function sampleMap(scene: Scene, plane: Float32Array | Uint8Array, x: number, y: number): number {
  const m = scene.maps, iw = m.w - 2 * m.padX, ih = m.h - 2 * m.padY;
  const px = Math.round(clamp(m.padX + x * iw, 0, m.w - 1)), py = Math.round(clamp(m.padY + y * ih, 0, m.h - 1));
  return plane[py * m.w + px];
}

export function reliefFor(scene: Scene, shot: Shot): Relief {
  const long = Math.max(scene.width, scene.height), at = sampleMap(scene, scene.maps.front, shot.focus.x, shot.focus.y);
  return { k: clamp(0.88 / Math.max(at, 0.05), 1, 2.3) * shot.relief, at, tanX: (TAN * scene.width) / long, tanY: (TAN * scene.height) / long };
}

const REST: Pose = { x: 0, y: 0, push: 0, orbit: 0, climb: 0, yaw: 0, pitch: 0, roll: 0, zoom: 1, hold: 0, center: 0, focus: 0, defocus: 0 };

/** Blends every active move into one pose. Travel adds up, zooms multiply, framing takes the strictest. */
export function poseAt(shot: Shot, t: number, damp = 1): Pose {
  const p = { ...REST }, u = speedAt(shot.speed, t, shot.curve);
  for (const layer of shot.moves) {
    const move = moveById.get(layer.id);
    if (!move?.pose) continue;
    const d = move.pose({ u, t, s: t * shot.duration, duration: shot.duration, seed: shot.seed }, layer.amount * damp);
    for (const k in d) {
      const key = k as keyof Pose, v = d[key]!;
      if (key === 'zoom') p.zoom *= v; else if (key === 'hold') p.hold = Math.max(p.hold, v); else if (key === 'center') p.center = Math.max(p.center, v * damp); else p[key] += v;
    }
  }
  for (const layer of shot.effects) {
    const d = effectById.get(layer.id)?.kick?.({ t, s: t * shot.duration, seed: shot.seed }, layer.amount * damp);
    for (const k in d) { const key = k as keyof Pose, v = d[key]!; if (key === 'zoom') p.zoom *= v; else p[key] += v; }
  }
  p.push = Math.min(p.push, 0.78);
  return p;
}

/** `shape` overrides the shot's own aspect, for films where every shot shares one frame. */
export function createRig(scene: Scene, shot: Shot, shape?: number): Rig {
  const relief = reliefFor(scene, shot), { tanX, tanY } = relief, aspect = shape ?? shotAspect(scene, shot);
  // Largest crop of the output shape that fits the photo, as close to the subject as it can sit.
  const source = scene.width / scene.height, cw = Math.min(1, aspect / source), ch = Math.min(1, source / aspect);
  const cx = (clamp(shot.focus.x, cw / 2, 1 - cw / 2) - 0.5) * 2 * tanX, cy = -(clamp(shot.focus.y, ch / 2, 1 - ch / 2) - 0.5) * 2 * tanY;
  const hx = cw * tanX, hy = ch * tanY;
  const subject: Vec3 = [(shot.focus.x - 0.5) * 2 * tanX, -(shot.focus.y - 0.5) * 2 * tanY, -1];
  const composed = normalize(subject), m = shot.lens.mm / BASE_MM;

  const frame = (t: number, zoom: number, damp: number): CameraFrame => {
    const p = poseAt(shot, t, damp);
    const turn = qmul(qaxis(0, 1, 0, p.orbit), qaxis(1, 0, 0, -p.climb)), dist = (1 - p.push) * m;
    const back = rotate(turn, [-subject[0] * dist, -subject[1] * dist, -subject[2] * dist]), side = rotate(turn, [p.x, p.y, 0]);
    const position: Vec3 = [subject[0] + back[0] + side[0], subject[1] + back[1] + side[1], subject[2] + back[2] + side[2]];
    const toSubject = normalize([subject[0] - position[0], subject[1] - position[1], subject[2] - position[2]]), z = p.zoom * m * zoom;
    // Centring slides the frame across the picture like a shift lens, and only as far as there is picture to show.
    const room = Math.max(1, (z / m) * (1 + 0.5 * Math.max(0, p.push))), rx = Math.max(0, tanX - hx / room), ry = Math.max(0, tanY - hy / room);
    const mx = lerp(cx, clamp(subject[0], -rx, rx), p.center), my = lerp(cy, clamp(subject[1], -ry, ry), p.center), axis = normalize([mx, my, -1]);
    let q = qslerp(ID, qbetween(composed, toSubject), p.hold);
    q = qmul(q, qmul(qmul(qaxis(0, 1, 0, p.yaw), qaxis(1, 0, 0, p.pitch)), qaxis(axis[0], axis[1], axis[2], p.roll)));
    const edges: CameraFrame['edges'] = [mx - hx / z, mx + hx / z, my - hy / z, my + hy / z];
    const away = Math.hypot(subject[0] - position[0], subject[1] - position[1], subject[2] - position[2]) / Math.hypot(...subject);
    const aperture = shot.lens.aperture >= 22 ? 0 : 1 / shot.lens.aperture;
    return {
      view: viewMatrix(position, q), proj: frustum(edges[0], edges[1], edges[2], edges[3], 0.02, 80), position, orientation: q, edges,
      focus: 1 / Math.max(0.05, away) + p.focus, blur: (aperture + p.defocus) * z,
    };
  };

  const guard = solveGuard(scene, shot, relief, frame);
  return { relief, subject, aspect, guard, base: [cx - hx, cx + hx, cy - hy, cy + hy], at: (t) => frame(t, guard.zoom, guard.damp) };
}

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};

/** Points along the edge of the usable picture, placed in 3D. */
function border(scene: Scene, r: Relief, use: number): Vec3[] {
  const m = scene.maps, px = (m.padX / (m.w - 2 * m.padX)) * use, py = (m.padY / (m.h - 2 * m.padY)) * use, pts: Vec3[] = [];
  const put = (x: number, y: number) => { const z = 1 / inverseDepth(r, sampleMap(scene, m.back, x, y)); pts.push([(x - 0.5) * 2 * r.tanX * z, -(y - 0.5) * 2 * r.tanY * z, -z]); };
  const N = 14;
  for (let i = 0; i <= N; i++) { const k = i / N; put(-px, k * (1 + 2 * py) - py); put(1 + px, k * (1 + 2 * py) - py); put(k * (1 + 2 * px) - px, -py); put(k * (1 + 2 * px) - px, 1 + py); }
  return pts;
}

/**
 * A camera move can look past the edge of the photo. Crop in a little first; if that is not
 * enough, scale the move down until it fits. Nobody should have to fix black corners by hand.
 */
function solveGuard(scene: Scene, shot: Shot, r: Relief, frame: (t: number, zoom: number, damp: number) => CameraFrame): { zoom: number; damp: number } {
  const moves = shot.moves.map((l) => moveById.get(l.id)).filter((m): m is Move => !!m?.pose), loose = moves.some((m) => m.loose) || shot.effects.some((l) => effectById.get(l.id)?.kick);
  const pts = border(scene, r, loose ? 0.75 : 0.12), steps = loose ? 48 : 28, limit = loose ? 1.4 : 1.38;
  /** Is every point on the border outside the frame for the whole move? */
  const fits = (zoom: number, damp: number) => {
    for (let i = 0; i <= steps; i++) {
      const f = frame(i / steps, zoom, damp), vp = mmul(f.proj, f.view);
      for (const v of pts) { const [x, y, w] = project(vp, v); if (w > 0.02 && Math.abs(x) < 0.999 && Math.abs(y) < 0.999) return false; }
    }
    return true;
  };
  const search = (ok: (v: number) => boolean, bad: number, good: number) => { for (let i = 0; i < 7; i++) { const mid = (bad + good) / 2; if (ok(mid)) good = mid; else bad = mid; } return good; };
  if (fits(1, 1)) return { zoom: 1, damp: 1 };
  if (fits(limit, 1)) return { zoom: search((z) => fits(z, 1), 1, limit), damp: 1 };
  return { zoom: limit, damp: search((d) => fits(limit, d), 1, 0) };
}

/** How the camera feels from inside: drives the sound design. Sampled 60 times a second. */
export function motionTrack(rig: Rig, shot: Shot) {
  const n = Math.max(2, Math.ceil(shot.duration * 60)), speed = new Float32Array(n), pan = new Float32Array(n), shake = new Float32Array(n);
  let prev = rig.at(0), last: Vec3 = [0, 0, 0];
  for (let i = 1; i < n; i++) {
    const c = rig.at(i / (n - 1)), fa = rotate(prev.orientation, [0, 0, -1]), fb = rotate(c.orientation, [0, 0, -1]), right = rotate(c.orientation, [1, 0, 0]);
    const d: Vec3 = [c.position[0] - prev.position[0], c.position[1] - prev.position[1], c.position[2] - prev.position[2]];
    const turn = Math.acos(clamp(dot(fa, fb), -1, 1)), wa = prev.edges[1] - prev.edges[0], wb = c.edges[1] - c.edges[0];
    speed[i] = (Math.hypot(...d) * 1.1 + turn * 1.4 + Math.abs(Math.log(wb / wa)) * 0.55) * 60;
    pan[i] = clamp((dot(d, right) * 1.2 + dot([fb[0] - fa[0], fb[1] - fa[1], fb[2] - fa[2]], right)) * 60 * 1.5, -1, 1);
    const jerk = Math.hypot(d[0] - last[0], d[1] - last[1], d[2] - last[2]) * 3600;
    shake[i] = clamp(jerk / 14); last = d; prev = c;
  }
  speed[0] = speed[1]; pan[0] = pan[1];
  return { duration: shot.duration, speed, pan, shake };
}
