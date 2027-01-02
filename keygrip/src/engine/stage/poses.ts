/** How a figure stands at a moment. Only numbers, so the same second always looks the same, in the preview and in the export. */
const { sin, cos, PI, min, max, abs, floor } = Math, TAU = PI * 2;
export const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
export const smooth = (a: number, b: number, v: number) => { const x = clamp((v - a) / (b - a || 1e-6)); return x * x * (3 - 2 * x); };
/** Goes past the goal and settles, like something with weight. */
export const spring = (t: number, speed = 7, wobble = 0.35) => (t <= 0 ? 0 : 1 - Math.exp(-speed * t) * cos(speed * 1.6 * t) * (1 - wobble * 0) - Math.exp(-speed * t) * wobble * sin(speed * 1.6 * t));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** The same pseudo-random number for the same seed. */
export const noise = (n: number) => { const s = sin(n * 127.1 + 311.7) * 43758.5453; return s - floor(s); };
/** Slow wandering between -1 and 1. */
export const wander = (t: number, seed = 0) => (sin(t * 1.1 + seed * 7.3) + sin(t * 1.73 + seed * 3.1) * 0.6 + sin(t * 0.47 + seed * 11.9) * 0.8) / 2.4;

/** Angles in radians. Arms and legs: `f` swings forward and up, `o` away from the body, `b` bends the elbow or the knee. */
export interface Limb { f: number; o: number; b: number }
export interface Pose {
  armL: Limb; armR: Limb; legL: Limb; legR: Limb;
  /** Leaning forward, sideways and turning at the waist. */
  lean: number; side: number; twist: number;
  /** Nodding down, tilting, and turning the head. */
  nod: number; tilt: number; look: number;
  /** Above the ground, in heights of the figure. */
  lift: number;
  /** Where it has gone since the shot began, in its own direction, in heights of the figure. */
  go: number; drift: number;
  turn: number;
  /** Tipped over backwards, 1 is flat on the back; below 0 on the face. */
  lie: number;
  scale: number; squash: number;
  /** How far the mouth is open, added to what the face does. */
  mouth: number;
  /** How much of the figure has turned to stone, or faded. */
  stone: number; fade: number;
  /** For creatures: jaw, wings and glow. */
  jaw: number; wing: number; glow: number;
}
const limb = (f = 0, o = 0.06, b = 0): Limb => ({ f, o, b });
export const rest = (): Pose => ({ armL: limb(0, 0.1, 0.12), armR: limb(0, 0.1, 0.12), legL: limb(0, 0.03), legR: limb(0, 0.03), lean: 0, side: 0, twist: 0, nod: 0, tilt: 0, look: 0, lift: 0, go: 0, drift: 0, turn: 0, lie: 0, scale: 1, squash: 0, mouth: 0, stone: 0, fade: 0, jaw: 0, wing: 0, glow: 0 });

/** Speech without sound: syllables of uneven length with short rests between them. */
export const babble = (t: number, seed = 0) => { const word = sin(t * 2.1 + seed * 5) + sin(t * 3.7 + seed) * 0.6; return word < -0.75 ? 0 : clamp(0.5 + 0.5 * sin(t * 17 + sin(t * 5.3) * 2.2 + seed * 9)) * 0.85; };

/** The pose of `action`, `t` seconds into a shot of `d` seconds. */
export function poseOf(action: string, t: number, d: number, seed = 0): Pose {
  const p = rest(), s = seed * 10, breathe = sin(t * 2.2 + s), sway = wander(t * 0.8, s);
  // Nobody ever stands perfectly still.
  p.lean = breathe * 0.012; p.side = sway * 0.018; p.tilt = wander(t * 0.7, s + 4) * 0.05; p.look = wander(t * 0.6, s + 9) * 0.12; p.nod = wander(t * 0.9, s + 2) * 0.03;
  p.armL.f = breathe * 0.03 + wander(t, s) * 0.03; p.armR.f = breathe * 0.03 - wander(t, s + 1) * 0.03; p.squash = breathe * 0.006;
  const arms = (l: Limb, r: Limb) => { p.armL = l; p.armR = r; }, legs = (l: Limb, r: Limb) => { p.legL = l; p.legR = r; };
  const stride = (rate: number, far: number, bend: number, swing: number) => {
    const a = t * rate * TAU + s, c = sin(a);
    legs(limb(c * far, 0.02, max(0, -cos(a)) * bend + 0.05), limb(-c * far, 0.02, max(0, cos(a)) * bend + 0.05));
    arms(limb(-c * swing, 0.1, 0.25 + swing * 0.6), limb(c * swing, 0.1, 0.25 + swing * 0.6));
    p.twist = c * 0.08; p.side = cos(a) * 0.025; p.squash = -abs(c) * 0.02; return a;
  };
  switch (action) {
    case 'talk': { const g = sin(t * 2.7 + s), h = sin(t * 1.9 + s * 2); p.mouth = babble(t, seed); arms(limb(0.5 + g * 0.35, 0.18, 1.1 + h * 0.3), limb(0.25 + h * 0.3, 0.16, 0.9 + g * 0.35)); p.nod += p.mouth * 0.08 - 0.03; p.look += h * 0.08; break; }
    case 'whisper': { p.mouth = babble(t, seed) * 0.45; p.lean = 0.16; p.nod = 0.1; p.tilt = 0.12; arms(limb(1.9, -0.25, 1.9), limb(0.15, 0.1, 0.4)); break; }
    case 'walk': { stride(0.95, 0.52, 0.75, 0.42); p.go = t * 0.62; p.lean = 0.04; break; }
    case 'run': { const a = stride(1.75, 0.95, 1.5, 1.0); p.armL.b = p.armR.b = 1.5; p.go = t * 1.9; p.lean = 0.24; p.lift = abs(cos(a)) * 0.07; p.nod = -0.12; break; }
    case 'sneak': { const a = stride(0.55, 0.5, 1.1, 0.15); p.go = t * 0.26; p.lean = 0.36; p.nod = -0.25; arms(limb(1.1, 0.1, 1.7), limb(0.9 + sin(a) * 0.1, 0.1, 1.9)); p.legL.b += 0.55; p.legR.b += 0.55; p.legL.f += 0.35; p.legR.f += 0.35; p.look = sin(t * 1.3 + s) * 0.5; break; }
    case 'look-up': { const k = smooth(0.15, 1.1, t); p.nod = -0.62 * k; p.lean = -0.1 * k; arms(limb(0.05, 0.16, 0.2), limb(0.05, 0.16, 0.2)); p.look *= 0.4; break; }
    case 'look-down': { p.nod = 0.5; p.lean = 0.07; p.look *= 0.5; arms(limb(0.12, 0.05, 0.35), limb(0.12, 0.05, 0.35)); break; }
    case 'look-around': { const k = sin(t * 1.5 + s); p.look = clamp(k * 1.5, -1, 1) * 0.95; p.twist = p.look * 0.3; p.nod = -0.04; p.lean = 0.05; break; }
    case 'point': { const k = spring(t - 0.15, 9); arms(limb(0.05, 0.1, 0.2), limb(1.5 * k, 0.1, 0.05)); p.twist = 0.18 * k; p.lean = 0.07 * k; break; }
    case 'wave': { arms(limb(0.05, 0.1, 0.15), limb(0.1, 2.5 + sin(t * 9) * 0.28, 0.35 + sin(t * 9 + 0.8) * 0.3)); p.side = 0.05; p.tilt = 0.08; break; }
    case 'shout': { const k = spring(t - 0.1, 10), b = 0.75 + 0.25 * sin(t * 21); p.mouth = k * b; p.lean = 0.2 * k; p.nod = -0.16 * k; arms(limb(1.5, -0.1, 1.75), limb(1.5, -0.1, 1.75)); p.squash = 0.03 * sin(t * 21) * k; break; }
    case 'laugh': { const b = sin(t * 15); p.mouth = 0.65 + 0.35 * b; p.lean = -0.1 + b * 0.045; p.nod = -0.28 + b * 0.05; arms(limb(0.7, -0.2, 1.7), limb(0.7, -0.2, 1.7)); p.lift = abs(b) * 0.012; break; }
    case 'cry': { const b = sin(t * 9 + s) * smooth(-0.3, 0.6, sin(t * 1.9)); p.lean = 0.2; p.nod = 0.42 + b * 0.05; arms(limb(1.75, -0.18, 2.1), limb(1.75, -0.18, 2.1)); p.squash = b * 0.02; p.mouth = 0.25 + b * 0.15; break; }
    case 'shiver': { const q = sin(t * 46) * 0.018; p.side = q; p.twist = q; p.lean = 0.1; p.nod = 0.06 + q; arms(limb(1.15, -0.22, 1.75), limb(1.15, -0.22, 1.75)); legs(limb(0.16, -0.03, 0.3), limb(0.1, -0.03, 0.25)); p.look *= 1.6; break; }
    case 'think': { arms(limb(0.55, -0.3, 1.55), limb(1.55, -0.12, 2.25)); p.nod = -0.1; p.tilt = 0.16; p.look = 0.25 + sway * 0.1; break; }
    case 'shrug': { const k = smooth(0.1, 0.5, t) * (1 - smooth(1.5, 2.1, t) * 0.5); arms(limb(0.35 * k, 0.5 * k + 0.1, 1.35 * k), limb(0.35 * k, 0.5 * k + 0.1, 1.35 * k)); p.tilt = 0.2 * k; p.squash = -0.025 * k; break; }
    case 'cheer': { const h = abs(sin(t * 6.2 + s)); p.lift = h * 0.16; arms(limb(2.85 + sin(t * 12 + s) * 0.15, 0.25, 0.15), limb(2.85 - sin(t * 12 + s) * 0.15, 0.25, 0.15)); legs(limb(0.1, 0.06, h * 0.5), limb(0.1, 0.06, h * 0.5)); p.mouth = 0.7; p.nod = -0.18; break; }
    case 'clap': { const k = abs(sin(t * 8 + s)); arms(limb(1.2, -0.32 + k * 0.3, 0.75), limb(1.2, -0.32 + k * 0.3, 0.75)); p.nod = 0.02; break; }
    case 'dance': { const a = t * TAU * 1.05 + s, b = sin(a), h = abs(sin(a)); p.side = b * 0.16; p.twist = sin(a * 0.5) * 0.4; p.lift = h * 0.06; arms(limb(1.6 + b * 1.1, 0.35, 0.6), limb(1.6 - b * 1.1, 0.35, 0.6)); legs(limb(max(0, b) * 0.75, 0.1, max(0, b) * 1.1), limb(max(0, -b) * 0.75, 0.1, max(0, -b) * 1.1)); p.tilt = -b * 0.15; break; }
    case 'jump': { const c = (t * 1.05 + 0.02) % 1, up = sin(clamp((c - 0.2) / 0.6) * PI), crouch = smooth(0, 0.14, c) * (1 - smooth(0.16, 0.26, c)) + smooth(0.78, 0.84, c) * (1 - smooth(0.86, 1, c)); p.lift = up * 0.55; p.squash = -crouch * 0.08 + up * 0.03; legs(limb(0.55 * crouch + up * 0.35, 0.06, crouch * 1.1 + up * 0.8), limb(0.55 * crouch + up * 0.1, 0.06, crouch * 1.1 + up * 0.4)); arms(limb(-0.5 * crouch + up * 2.7, 0.25, 0.2), limb(-0.5 * crouch + up * 2.7, 0.25, 0.2)); break; }
    case 'kneel': { const k = smooth(0.1, 0.95, t); legs(limb(1.35 * k, 0.05, 1.45 * k), limb(-0.1 * k, 0.03, 1.62 * k)); p.lean = 0.16 * k; p.nod = 0.42 * k; arms(limb(0.9 * k, 0.05, 0.55 * k), limb(0.15, 0.12, 0.25)); break; }
    case 'beg': { const k = smooth(0.05, 0.7, t); legs(limb(0.05, 0.08, 1.6 * k), limb(0.05, 0.08, 1.6 * k)); p.lean = 0.12 * k; p.nod = -0.3 * k; const q = sin(t * 7) * 0.07; arms(limb(1.35 * k + q, -0.25, 1.1), limb(1.35 * k + q, -0.25, 1.1)); p.mouth = babble(t, seed) * 0.5; break; }
    case 'bow': { const k = smooth(0.1, 0.8, t) * (1 - smooth(d - 0.5, d + 0.3, t) * 0.5); p.lean = 0.95 * k; p.nod = 0.25 * k; arms(limb(0.9 * k, -0.25 * k, 1.5 * k), limb(-0.55 * k, 0.1, 0.2)); break; }
    case 'sit': { legs(limb(1.52, 0.1, 1.5), limb(1.52, 0.1, 1.5)); p.lift = -0.005; arms(limb(0.5, 0.04, 0.5), limb(0.5, 0.04, 0.5)); break; }
    case 'sleep': { p.lie = 1; p.nod = 0; p.look = 0.25; arms(limb(0.15, 0.1, 0.9), limb(0.1, 0.15, 0.1)); p.squash = sin(t * 1.6) * 0.02; p.side = 0; break; }
    case 'lie': { p.lie = 1; arms(limb(0.1, 1.05, 0.1), limb(0.1, 0.9, 0.1)); legs(limb(0, 0.2), limb(0, 0.14)); p.look = -0.35; break; }
    case 'fall': { const k = clamp(t / 0.85), f = k * k; p.lie = f - sin(clamp((t - 0.85) / 0.35) * PI) * 0.05 * (t > 0.85 ? 1 : 0); const fl = sin(t * 17) * (1 - k); arms(limb(2.2 * k + fl, 0.9, 0.2), limb(2.2 * k - fl, 0.9, 0.2)); legs(limb(0.3 * (1 - k) + 0.1, 0.1, 0.2), limb(0.1, 0.14, 0.1)); p.mouth = 0.7 * (1 - smooth(1, 1.4, t)); break; }
    case 'float': { const a = sin(t * 1.5 + s); p.lift = 0.42 + a * 0.07 + smooth(0, 1, t) * 0.1; legs(limb(0.15 + a * 0.06, 0.06, 0.45), limb(-0.05 - a * 0.06, 0.06, 0.6)); arms(limb(0.35, 0.7 + a * 0.08, 0.25), limb(0.35, 0.7 - a * 0.08, 0.25)); p.lean = -0.06; break; }
    case 'fly': { const a = sin(t * 2.3 + s); p.lift = 0.9 + a * 0.08; p.go = t * 1.5; p.lean = 1.15; p.nod = -0.85; legs(limb(-0.1, 0.05, 0.15), limb(-0.2, 0.05, 0.3)); arms(limb(2.9, 0.1, 0.05), limb(0.1, 0.15, 0.1)); p.side = a * 0.08; p.wing = t; break; }
    case 'hold-up': { const k = spring(t - 0.1, 6); arms(limb(2.75 * k, 0.02, 0.15), limb(2.75 * k, 0.02, 0.15)); p.nod = -0.4 * k; p.lean = -0.04; p.lift = 0; break; }
    case 'give': { const k = smooth(0.1, 0.7, t); arms(limb(1.28 * k, -0.14, 0.35), limb(1.28 * k, -0.14, 0.35)); p.lean = 0.14 * k; p.nod = 0.05; break; }
    case 'eat': { const c = sin(t * 3.4 + s); arms(limb(1.35 + c * 0.1, -0.2, 2.05 + c * 0.15), limb(1.35 + c * 0.1, -0.2, 2.05 + c * 0.15)); p.mouth = 0.5 + 0.5 * sin(t * 13); p.nod = 0.1 + c * 0.06; break; }
    case 'read': { arms(limb(1.05, -0.18, 1.1), limb(1.05, -0.18, 1.1)); p.nod = 0.42; p.look = sin(t * 1.6) * 0.16; break; }
    case 'fight': { const c = (t * 1.15 + 0.15) % 1, wind = smooth(0, 0.35, c) * (1 - smooth(0.38, 0.5, c)), hit = smooth(0.38, 0.5, c) * (1 - smooth(0.65, 1, c)); arms(limb(0.7, 0.1, 1.2), limb(0.9 + wind * 1.9 + hit * 0.35, 0.15 + wind * 0.3 - hit * 0.5, 0.9 * wind + 0.15)); p.twist = -wind * 0.5 + hit * 0.65; p.lean = -wind * 0.1 + hit * 0.3; legs(limb(0.45, 0.06, 0.35), limb(-0.35, 0.06, 0.2)); p.mouth = hit * 0.6; break; }
    case 'cast': { const k = spring(t - 0.2, 6), q = sin(t * 30) * 0.02; arms(limb(1.65 * k + q, 0.3, 0.15), limb(1.65 * k - q, 0.3, 0.15)); p.lean = -0.08; p.nod = -0.08; p.glow = k; p.lift = 0.02 * k; break; }
    case 'push': { const a = sin(t * 3.5); arms(limb(1.5, 0.02, 0.2 + a * 0.12), limb(1.5, 0.02, 0.2 + a * 0.12)); p.lean = 0.5; p.nod = -0.1; legs(limb(0.5, 0.05, 0.65), limb(-0.55, 0.05, 0.2)); break; }
    case 'reach': { const k = smooth(0.1, max(0.9, d * 0.6), t); p.lean = 0.55 * k; p.nod = 0.28 * k; arms(limb(0.3, 0.12, 0.4), limb(1.25 * k, 0.0, 0.25)); legs(limb(0.1, 0.05, 0.2), limb(-0.1, 0.05, 0.15)); break; }
    case 'roar': { const k = spring(t - 0.15, 7), b = sin(t * 33) * 0.02; p.mouth = k; p.jaw = k; p.lean = -0.12 * k + b; p.nod = -0.32 * k + b; arms(limb(0.5 * k, 0.9 * k, 0.9 * k), limb(0.5 * k, 0.9 * k, 0.9 * k)); p.squash = b; p.wing = 0.6 * k; p.glow = k; break; }
    case 'grow': { const k = smooth(0.15, max(1.2, d * 0.8), t); p.scale = mix(1, 3.2, k * k); p.squash = sin(t * 9) * 0.03 * (1 - k); arms(limb(0.2, 0.45, 0.3), limb(0.2, 0.45, 0.3)); p.nod = -0.1; break; }
    case 'shrink': { const k = smooth(0.15, max(1.2, d * 0.75), t); p.scale = mix(1, 0.22, k); p.squash = sin(t * 11) * 0.04 * (1 - k); arms(limb(0.9, 0.3, 1), limb(0.9, 0.3, 1)); p.nod = -0.25 * k; break; }
    case 'appear': { const k = spring(t - 0.12, 7, 0.3); p.scale = max(0.001, k); p.fade = 1 - smooth(0.1, 0.35, t); p.glow = 1 - smooth(0.2, 1.2, t); break; }
    case 'vanish': { const k = smooth(0.35, 1, t / max(0.8, d * 0.8)); p.fade = k; p.scale = 1 + k * 0.06; p.glow = sin(k * PI); break; }
    case 'freeze': { p.stone = smooth(0.3, max(1, d * 0.65), t); const k = 1 - p.stone; arms(limb(1.3, 0.3, 1.2), limb(1.9, 0.25, 0.8)); p.lean = -0.1; p.nod = -0.12; p.side = sin(t * 30) * 0.01 * k; p.look *= k; p.tilt *= k; p.squash *= k; p.mouth = 0.5; break; }
  }
  return p;
}

/** Actions that carry the figure along, and how fast, in its own heights per second. */
export const SPEED: Record<string, number> = { walk: 0.62, run: 1.9, sneak: 0.26, fly: 1.5 };

/** What a face is made of. Lengths are shares of the face. */
export interface Look { eye: number; wide: number; pupil: number; brow: number; raise: number; mouth: 'smile' | 'grin' | 'line' | 'frown' | 'wave' | 'round' | 'teeth' | 'smirk'; open: number; tears: boolean; blush: boolean }
const L = (eye: number, wide: number, pupil: number, brow: number, raise: number, mouth: Look['mouth'], open = 0, tears = false, blush = false): Look => ({ eye, wide, pupil, brow, raise, mouth, open, tears, blush });
export const LOOKS_OF: Record<string, Look> = {
  calm: L(1, 1, 1, 0, 0, 'smile'), happy: L(1.02, 1, 1.05, -0.1, 0.25, 'grin', 0.5, false, true), laughing: L(0, 1, 1, -0.1, 0.4, 'grin', 1, false, true), sad: L(0.82, 1, 1.05, -0.5, 0.1, 'frown'), crying: L(0.7, 1, 1, -0.6, 0.15, 'wave', 0.4, true),
  scared: L(1.25, 1.12, 0.55, -0.42, 0.5, 'wave', 0.35), shocked: L(1.38, 1.18, 0.5, -0.1, 0.8, 'round', 0.8), angry: L(0.74, 1.05, 0.85, 0.62, -0.35, 'teeth', 0.4), evil: L(0.6, 1.05, 0.9, 0.5, -0.1, 'smirk'), brave: L(0.84, 1, 1, 0.32, -0.15, 'line'), sleepy: L(0, 1, 1, 0, -0.05, 'line'), blank: L(1, 1, 0.8, 0, 0, 'line'),
};
/** The share of the eye that is open: everybody blinks, at their own times. */
export function blink(t: number, seed = 0): number { const at = (t + noise(seed) * 3.4) % (2.6 + noise(seed + 3) * 1.8); return at < 0.13 ? abs(at / 0.065 - 1) : 1; }
