export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
/** Column-major, as WebGL wants it. */
export type Mat4 = Float32Array;

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const RAD = Math.PI / 180;

export const normalize = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function qmul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qaxis(x: number, y: number, z: number, deg: number): Quat { const a = deg * RAD * 0.5, s = Math.sin(a); return [x * s, y * s, z * s, Math.cos(a)]; }
/** Shortest rotation taking unit vector a to unit vector b. */
export function qbetween(a: Vec3, b: Vec3): Quat {
  const c = cross(a, b), w = 1 + dot(a, b), l = Math.hypot(c[0], c[1], c[2], w) || 1;
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
export function qslerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1; d *= s;
  let u = 1 - t, v = t;
  if (d < 0.9995) { const th = Math.acos(d), q = Math.sin(th); u = Math.sin(u * th) / q; v = Math.sin(v * th) / q; }
  const r: Quat = [a[0] * u + b[0] * v * s, a[1] * u + b[1] * v * s, a[2] * u + b[2] * v * s, a[3] * u + b[3] * v * s];
  const l = Math.hypot(...r); return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
}

/** World-to-camera matrix for a camera at p with orientation q (camera-to-world). */
export function viewMatrix(p: Vec3, q: Quat): Mat4 {
  const [x, y, z, w] = q;
  const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - z * w), r02 = 2 * (x * z + y * w);
  const r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - x * w);
  const r20 = 2 * (x * z - y * w), r21 = 2 * (y * z + x * w), r22 = 1 - 2 * (x * x + y * y);
  const m = new Float32Array(16);
  m[0] = r00; m[1] = r01; m[2] = r02; m[4] = r10; m[5] = r11; m[6] = r12; m[8] = r20; m[9] = r21; m[10] = r22;
  m[12] = -(r00 * p[0] + r10 * p[1] + r20 * p[2]);
  m[13] = -(r01 * p[0] + r11 * p[1] + r21 * p[2]);
  m[14] = -(r02 * p[0] + r12 * p[1] + r22 * p[2]);
  m[15] = 1;
  return m;
}
/** Off-axis perspective from frustum edges given as tangents. */
export function frustum(l: number, r: number, b: number, t: number, near: number, far: number): Mat4 {
  const m = new Float32Array(16);
  m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[8] = (r + l) / (r - l); m[9] = (t + b) / (t - b);
  m[10] = -(far + near) / (far - near); m[11] = -1; m[14] = (-2 * far * near) / (far - near);
  return m;
}
export function mmul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export function project(m: Mat4, v: Vec3): [number, number, number] {
  const w = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
  return [(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) / w, (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) / w, w];
}

/** Repeatable noise: the same seed always gives the same take. */
export function hash(n: number): number { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function noise(x: number, seed = 0): number {
  const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10);
  return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
}
export const fbm = (x: number, seed = 0) => noise(x, seed) * 0.6 + noise(x * 2.03, seed + 1) * 0.28 + noise(x * 4.1, seed + 2) * 0.12;
