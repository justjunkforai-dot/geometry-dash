import type { Pose, SpeedId } from '../types.ts';
import { clamp, fbm, lerp, noise, smooth } from '../math.ts';

export type Family = 'push' | 'zoom' | 'track' | 'orbit' | 'crane' | 'pan' | 'hand' | 'flight' | 'focus' | 'rhythm';
export const FAMILIES: { id: Family; label: string; hint: string }[] = [
  { id: 'push', label: 'Push', hint: 'The camera travels toward or away' },
  { id: 'zoom', label: 'Zoom', hint: 'The lens does the travelling' },
  { id: 'track', label: 'Track', hint: 'Slides past the scene on rails' },
  { id: 'orbit', label: 'Orbit', hint: 'Circles the subject' },
  { id: 'crane', label: 'Crane', hint: 'Rises and falls' },
  { id: 'pan', label: 'Pan', hint: 'Turns on the spot' },
  { id: 'hand', label: 'Handheld', hint: 'Someone is holding this' },
  { id: 'flight', label: 'Flight', hint: 'Drones and dives' },
  { id: 'focus', label: 'Focus', hint: 'Steers attention with blur' },
  { id: 'rhythm', label: 'Rhythm', hint: 'Cuts to a beat' },
];

export interface MoveTime {
  /** Travel 0..1 after the speed curve. */
  u: number;
  /** Seconds into the shot. */
  s: number;
  /** Plain time 0..1. */
  t: number;
  duration: number;
  seed: number;
}
export interface Move {
  id: string; family: Family; label: string; hint: string;
  /** How a cinematographer would ask a video model for it. */
  prompt: string;
  speed: SpeedId;
  duration: number;
  /** Absent for moves that need pictures the photo does not contain: those go to a video model. */
  pose?: (m: MoveTime, amount: number) => Partial<Pose>;
  /** Shaky moves may use the painted margin all the way to its edge. */
  loose?: boolean;
  /** Pairs the move with lens settings it depends on. */
  lens?: { aperture?: number; mm?: number; shutter?: number };
}

const sin = Math.sin, cos = Math.cos, TAU = Math.PI * 2;
/** Hand tremor: slow drift, body sway and a little muscle noise. */
const shake = (s: number, seed: number, rate: number, size: number): Partial<Pose> => ({
  x: fbm(s * rate * 0.55, seed) * 0.05 * size, y: fbm(s * rate * 0.6, seed + 9) * 0.04 * size,
  yaw: fbm(s * rate, seed + 20) * 1.1 * size, pitch: fbm(s * rate * 1.1, seed + 30) * 0.9 * size, roll: fbm(s * rate * 0.8, seed + 40) * 0.8 * size,
});
const plus = (...ps: Partial<Pose>[]): Partial<Pose> => {
  const o: Partial<Pose> = {};
  for (const p of ps) for (const k in p) { const key = k as keyof Pose, v = p[key]!; o[key] = key === 'zoom' ? (o.zoom ?? 1) * v : key === 'hold' || key === 'center' ? Math.max(o[key] ?? 0, v) : (o[key] ?? 0) + v; }
  return o;
};
const stepped = (t: number, n: number, sharp = 0.12) => { const k = t * n, i = Math.floor(k); return (i + smooth(0, sharp, k - i)) / n; };

export const MOVES: Move[] = [
  /* push */
  { id: 'dolly-in', family: 'push', label: 'Dolly in', hint: 'A steady glide toward the subject', prompt: 'smooth cinematic dolly in toward the subject, strong parallax between foreground and background', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ push: 0.3 * a * u, hold: 1, center: 0.45 * u }) },
  { id: 'dolly-out', family: 'push', label: 'Dolly out', hint: 'Pulls away and gives the subject room', prompt: 'smooth cinematic dolly out, the camera pulls back and reveals more of the scene', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ push: 0.3 * a * (1 - u), hold: 1, center: 0.45 * (1 - u) }) },
  { id: 'creep', family: 'push', label: 'Creep', hint: 'So slow you feel it before you see it', prompt: 'extremely slow creeping push in, building tension', speed: 'linear', duration: 6, pose: ({ u, s, seed }, a) => plus({ push: 0.13 * a * u, hold: 1, center: 0.25 * u }, shake(s, seed, 0.35, 0.12)) },
  { id: 'super-push', family: 'push', label: 'Super push', hint: 'Crosses the whole scene to the subject', prompt: 'fast super dolly in, the camera rushes forward through the scene straight to the subject, dramatic parallax', speed: 'slow-fast-slow', duration: 3, pose: ({ u }, a) => ({ push: 0.44 * a * u, hold: 1, center: 0.85 * u }) },
  { id: 'double-push', family: 'push', label: 'Double push', hint: 'Moves in, waits, moves in again', prompt: 'two-stage dolly in: the camera pushes in, pauses, then pushes in again closer', speed: 'linear', duration: 4, pose: ({ t }, a) => { const u = smooth(0, 0.34, t) * 0.5 + smooth(0.56, 0.92, t) * 0.5; return { push: 0.42 * a * u, hold: 1, center: 0.7 * u }; } },
  { id: 'pull-reveal', family: 'push', label: 'Pull reveal', hint: 'Starts on a detail, ends on the scene', prompt: 'starts as an extreme close-up on the subject, then the camera pulls back quickly to reveal the full scene', speed: 'ramp-out', duration: 4, pose: ({ u }, a) => ({ push: 0.5 * a * (1 - u), zoom: 1 + 0.35 * a * (1 - u), hold: 1, center: 1 - u }) },

  /* zoom */
  { id: 'crash-zoom-in', family: 'zoom', label: 'Crash zoom in', hint: 'Slams into the subject', prompt: 'sudden crash zoom in on the subject, aggressive snap zoom with motion blur', speed: 'snap', duration: 2, lens: { shutter: 270 }, pose: ({ u }, a) => ({ zoom: 1 + 1.5 * a * u, push: 0.08 * a * u, hold: 1, center: u }) },
  { id: 'crash-zoom-out', family: 'zoom', label: 'Crash zoom out', hint: 'Snaps back to the wide', prompt: 'sudden crash zoom out from the subject to a wide shot, aggressive snap zoom with motion blur', speed: 'snap', duration: 2, lens: { shutter: 270 }, pose: ({ u }, a) => ({ zoom: 1 + 1.5 * a * (1 - u), hold: 1, center: 1 - u }) },
  { id: 'vertigo-in', family: 'zoom', label: 'Vertigo', hint: 'The world stretches, the subject stays put', prompt: 'dolly zoom, vertigo effect: the camera moves in while the lens zooms out, subject stays the same size while the background stretches away', speed: 'ease', duration: 4, pose: ({ u }, a) => { const p = 0.42 * a * u; return { push: p, zoom: 1 - p, hold: 1 }; } },
  { id: 'vertigo-out', family: 'zoom', label: 'Reverse vertigo', hint: 'The background closes in', prompt: 'reverse dolly zoom: the camera moves back while the lens zooms in, subject stays the same size while the background looms closer', speed: 'ease', duration: 4, pose: ({ u }, a) => { const p = -0.75 * a * u; return { push: p, zoom: 1 - p, hold: 1 }; } },
  { id: 'slow-zoom', family: 'zoom', label: 'Slow zoom', hint: 'The seventies thriller zoom', prompt: 'slow deliberate zoom in, 1970s thriller style, no camera travel', speed: 'linear', duration: 6, pose: ({ u }, a) => ({ zoom: 1 + 0.45 * a * u, hold: 1, center: 0.7 * u }) },
  { id: 'yoyo', family: 'zoom', label: 'Yo-yo zoom', hint: 'In, out, in again', prompt: 'rhythmic yo-yo zoom, the lens punches in and out on the subject repeatedly', speed: 'linear', duration: 3, pose: ({ t }, a) => { const k = 0.5 - cos(t * TAU * 2) / 2; return { zoom: 1 + 0.5 * a * k * k, hold: 1, center: 0.8 * k }; } },
  { id: 'punch-steps', family: 'zoom', label: 'Triple punch', hint: 'Three hard steps closer', prompt: 'three sharp snap zooms in, each one closer to the subject', speed: 'linear', duration: 2.4, lens: { shutter: 220 }, pose: ({ t }, a) => { const k = stepped(clamp(t * 1.25), 3, 0.18); return { zoom: 1 + 1.1 * a * k, hold: 1, center: k }; } },

  /* track */
  { id: 'truck-left', family: 'track', label: 'Truck left', hint: 'Slides left past the scene', prompt: 'camera trucks left on rails, lateral tracking shot with strong foreground parallax', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ x: lerp(0.17, -0.17, u) * a, hold: 0.45 }) },
  { id: 'truck-right', family: 'track', label: 'Truck right', hint: 'Slides right past the scene', prompt: 'camera trucks right on rails, lateral tracking shot with strong foreground parallax', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ x: lerp(-0.17, 0.17, u) * a, hold: 0.45 }) },
  { id: 'slider-push', family: 'track', label: 'Slider push', hint: 'Sideways and closer at once', prompt: 'diagonal slider move: the camera slides sideways while pushing in on the subject', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ x: lerp(-0.18, 0.1, u) * a, push: 0.24 * a * u, hold: 0.8, center: 0.4 * u }) },
  { id: 'pedestal-up', family: 'track', label: 'Pedestal up', hint: 'Lifts straight up, stays level', prompt: 'camera pedestals straight up, staying level', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ y: lerp(-0.12, 0.12, u) * a, hold: 0.45 }) },
  { id: 'pedestal-down', family: 'track', label: 'Pedestal down', hint: 'Sinks straight down, stays level', prompt: 'camera pedestals straight down, staying level', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ y: lerp(0.12, -0.12, u) * a, hold: 0.45 }) },
  { id: 'peek', family: 'track', label: 'Peek', hint: 'Leans out from behind something', prompt: 'camera peeks out from behind a foreground object, sliding sideways to reveal the subject', speed: 'ramp-out', duration: 3, pose: ({ u }, a) => ({ x: 0.24 * a * (1 - u), roll: -2 * a * (1 - u), push: 0.1 * a * u, hold: 0.7 }) },

  /* orbit */
  { id: 'arc-left', family: 'orbit', label: 'Arc left', hint: 'Curves around the subject', prompt: 'camera arcs left around the subject in a smooth partial orbit, subject stays centred', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ orbit: lerp(9, -9, u) * a, push: 0.05 * a, hold: 1, center: 0.3 }) },
  { id: 'arc-right', family: 'orbit', label: 'Arc right', hint: 'Curves around the subject', prompt: 'camera arcs right around the subject in a smooth partial orbit, subject stays centred', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ orbit: lerp(-9, 9, u) * a, push: 0.05 * a, hold: 1, center: 0.3 }) },
  { id: 'bullet-time', family: 'orbit', label: 'Bullet time', hint: 'Time stops, the camera does not', prompt: 'bullet time: the world is frozen mid-motion while the camera sweeps around the subject, slowing to a near stop at the midpoint', speed: 'fast-slow-fast', duration: 4, lens: { shutter: 120 }, pose: ({ u, t }, a) => ({ orbit: lerp(-13, 13, u) * a, climb: 3 * a * sin(t * Math.PI), push: 0.12 * a * sin(t * Math.PI), hold: 1, center: 0.5 }) },
  { id: 'spiral-in', family: 'orbit', label: 'Spiral in', hint: 'Circles while closing in', prompt: 'camera spirals in toward the subject, orbiting and pushing in at the same time', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ orbit: lerp(-12, 6, u) * a, climb: lerp(3, -1, u) * a, push: 0.32 * a * u, roll: lerp(-3, 0, u) * a, hold: 1, center: 0.7 * u }) },
  { id: 'sway', family: 'orbit', label: 'Sway', hint: 'Drifts side to side and loops', prompt: 'gentle floating sway from side to side around the subject, seamless loop', speed: 'linear', duration: 4, pose: ({ t }, a) => ({ orbit: 6.5 * a * sin(t * TAU), climb: 1.6 * a * cos(t * TAU), hold: 1 }) },
  { id: 'over-arc', family: 'orbit', label: 'Rise over', hint: 'Arcs up and looks down', prompt: 'camera arcs up and over the subject, tilting down to keep it in frame', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ climb: lerp(-3, 12, u) * a, push: 0.08 * a * u, hold: 1, center: 0.4 * u }) },

  /* crane */
  { id: 'crane-up', family: 'crane', label: 'Crane up', hint: 'Lifts off and looks out', prompt: 'crane shot rising up and away from the subject, revealing the surroundings', speed: 'ease', duration: 5, pose: ({ u }, a) => ({ y: lerp(-0.1, 0.17, u) * a, push: lerp(0.16, 0, u) * a, pitch: lerp(1.5, -2, u) * a, hold: 0.55 }) },
  { id: 'crane-down', family: 'crane', label: 'Crane down', hint: 'Comes down to meet the subject', prompt: 'crane shot descending from above down to the subject at eye level', speed: 'ease', duration: 5, pose: ({ u }, a) => ({ y: lerp(0.17, -0.05, u) * a, push: lerp(0, 0.18, u) * a, hold: 0.75, center: 0.4 * u }) },
  { id: 'boom-reveal', family: 'crane', label: 'Boom reveal', hint: 'Rises from behind the foreground', prompt: 'camera booms up from behind foreground objects to reveal the subject', speed: 'ramp-out', duration: 4, pose: ({ u }, a) => ({ y: -0.2 * a * (1 - u), pitch: -3 * a * (1 - u), push: 0.08 * a * u, hold: 0.3 + 0.5 * u }) },
  { id: 'jib-swing', family: 'crane', label: 'Jib swing', hint: 'A wide diagonal sweep', prompt: 'sweeping jib move on a long arm, rising diagonally in an arc across the scene', speed: 'ease', duration: 5, pose: ({ u }, a) => ({ x: lerp(-0.17, 0.13, u) * a, y: (-0.09 + 0.22 * sin(u * Math.PI * 0.62)) * a, push: 0.12 * a * u, roll: lerp(-2.2, 1, u) * a, hold: 0.8 }) },

  /* pan */
  { id: 'whip-pan', family: 'pan', label: 'Whip pan', hint: 'Lands on the subject in a blur', prompt: 'whip pan: the camera whips sideways with heavy motion blur and lands on the subject', speed: 'ramp-out', duration: 1.6, loose: true, lens: { shutter: 330 }, pose: ({ t }, a) => { const k = Math.pow(1 - clamp(t * 1.7), 3.2); return { yaw: 20 * a * k, zoom: 1 + 0.22 * a * k, hold: 0.2 }; } },
  { id: 'whip-tilt', family: 'pan', label: 'Whip tilt', hint: 'Drops onto the subject in a blur', prompt: 'whip tilt: the camera whips down vertically with heavy motion blur and lands on the subject', speed: 'ramp-out', duration: 1.6, loose: true, lens: { shutter: 330 }, pose: ({ t }, a) => { const k = Math.pow(1 - clamp(t * 1.7), 3.2); return { pitch: 15 * a * k, zoom: 1 + 0.22 * a * k, hold: 0.2 }; } },
  { id: 'dutch', family: 'pan', label: 'Dutch roll', hint: 'The horizon tips over', prompt: 'camera slowly rolls into a dutch angle, tilting the horizon, unsettling', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ roll: lerp(-2, 11, u) * a, push: 0.12 * a * u, hold: 1, center: 0.5 * u }) },
  { id: 'pan-across', family: 'pan', label: 'Slow pan', hint: 'Surveys the scene from a tripod', prompt: 'slow steady pan across the scene from a fixed tripod', speed: 'ease', duration: 5, pose: ({ u }, a) => ({ yaw: lerp(5, -5, u) * a, zoom: 1 + 0.16 * a }) },
  { id: 'tilt-up', family: 'pan', label: 'Tilt up', hint: 'Looks up from the ground', prompt: 'camera tilts up slowly from the ground to reveal the subject', speed: 'ease', duration: 4, pose: ({ u }, a) => ({ pitch: lerp(-5, 2, u) * a, zoom: 1 + 0.16 * a }) },

  /* hand */
  { id: 'handheld', family: 'hand', label: 'Handheld', hint: 'A steady operator, breathing', prompt: 'subtle handheld camera, natural breathing movement, documentary feel', speed: 'linear', duration: 4, loose: true, pose: ({ s, seed }, a) => plus(shake(s, seed, 1, 0.7 * a), { hold: 0.6 }) },
  { id: 'run', family: 'hand', label: 'On the run', hint: 'Chasing something', prompt: 'shaky handheld running camera, chasing forward toward the subject, chaotic energy', speed: 'linear', duration: 3, loose: true, lens: { shutter: 220 }, pose: ({ s, u, seed }, a) => plus(shake(s, seed, 3.4, 1.5 * a), { push: 0.26 * a * u, y: Math.abs(sin(s * 8.2)) * -0.022 * a, roll: sin(s * 8.2) * 0.9 * a, hold: 0.7 }) },
  { id: 'earthquake', family: 'hand', label: 'Earthquake', hint: 'The ground gives way', prompt: 'violent camera shake as if in an earthquake, intense high-frequency vibration', speed: 'linear', duration: 3, loose: true, lens: { shutter: 240 }, pose: ({ s, t, seed }, a) => { const k = 0.35 + 0.65 * sin(Math.PI * clamp(t * 1.1)); return plus(shake(s, seed, 9, 2.1 * a * k), { hold: 0.3 }); } },
  { id: 'adrift', family: 'hand', label: 'Adrift', hint: 'Floating, slightly drunk', prompt: 'floating drifting camera, woozy and dreamlike, slowly rolling as if underwater', speed: 'linear', duration: 5, loose: true, pose: ({ s, seed }, a) => ({ x: fbm(s * 0.32, seed) * 0.2 * a, y: fbm(s * 0.28, seed + 3) * 0.13 * a, roll: fbm(s * 0.24, seed + 6) * 8 * a, zoom: 1 + 0.08 * a * (1 + noise(s * 0.3, seed + 8)), defocus: 0.1 * a * (0.5 + 0.5 * noise(s * 0.5, seed + 12)), hold: 0.9 }) },

  /* flight */
  { id: 'fpv-dive', family: 'flight', label: 'FPV dive', hint: 'Drops in and levels out', prompt: 'FPV drone dive: the camera plunges down toward the subject, banking hard, then levels out', speed: 'slow-fast-slow', duration: 3, lens: { shutter: 220 }, pose: ({ u, t }, a) => ({ y: 0.24 * a * (1 - u), push: lerp(-0.05, 0.42, u) * a, roll: sin(t * Math.PI) * 12 * a * (1 - t * 0.5), pitch: -2 * a * sin(t * Math.PI), hold: 0.9, center: 0.6 * u }) },
  { id: 'fpv-weave', family: 'flight', label: 'FPV weave', hint: 'Banks left, banks right, keeps going', prompt: 'FPV drone weaving left and right through the scene while flying forward, banking into each turn', speed: 'linear', duration: 4, lens: { shutter: 200 }, pose: ({ u, t }, a) => ({ x: sin(t * TAU) * 0.15 * a, roll: -cos(t * TAU) * 8 * a * sin(Math.PI * clamp(t * 1.02)), push: 0.38 * a * u, y: 0.05 * a * sin(t * TAU * 1.5), hold: 0.75, center: 0.4 * u }) },
  { id: 'drone-rise', family: 'flight', label: 'Drone rise', hint: 'Ascends backwards, slow and grand', prompt: 'aerial drone shot rising up and backwards, grand establishing reveal', speed: 'ease', duration: 6, pose: ({ u }, a) => ({ y: lerp(-0.06, 0.2, u) * a, push: lerp(0.34, 0, u) * a, hold: 0.9, center: 0.5 * (1 - u) }) },
  { id: 'flyby', family: 'flight', label: 'Flyby', hint: 'Sweeps past and looks back', prompt: 'fast flyby: the camera sweeps past the subject, turning to keep it in frame', speed: 'slow-fast-slow', duration: 3, lens: { shutter: 240 }, pose: ({ u }, a) => ({ x: lerp(-0.25, 0.2, u) * a, push: 0.3 * a * sin(u * Math.PI), roll: lerp(6, -5, u) * a, hold: 1, center: 0.5 }) },

  /* focus */
  { id: 'rack-in', family: 'focus', label: 'Rack to subject', hint: 'Background first, then the subject', prompt: 'rack focus from the background to the subject, shallow depth of field', speed: 'slow-fast-slow', duration: 3, lens: { aperture: 1.4 }, pose: ({ u }, a) => ({ focus: -0.8 * (1 - u), push: 0.05 * a * u, hold: 1 }) },
  { id: 'rack-out', family: 'focus', label: 'Rack to background', hint: 'The subject lets go', prompt: 'rack focus from the subject to the background, shallow depth of field', speed: 'slow-fast-slow', duration: 3, lens: { aperture: 1.4 }, pose: ({ u }, a) => ({ focus: -0.8 * u, push: 0.05 * a * u, hold: 1 }) },
  { id: 'focus-in', family: 'focus', label: 'Focus in', hint: 'Out of a blur into sharpness', prompt: 'starts completely out of focus with large soft bokeh, then slowly pulls into sharp focus', speed: 'ramp-out', duration: 3, lens: { aperture: 2 }, pose: ({ u }, a) => ({ defocus: 1.1 * a * (1 - u), push: 0.08 * a * u, hold: 1 }) },
  { id: 'heartbeat', family: 'focus', label: 'Heartbeat', hint: 'Focus and frame pulse together', prompt: 'the frame pulses like a heartbeat, focus breathing in and out with each beat', speed: 'linear', duration: 4, lens: { aperture: 2 }, pose: ({ s }, a) => { const b = (s * 1.15) % 1, k = Math.exp(-b * 7) + 0.6 * Math.exp(-Math.max(0, b - 0.24) * 9) * +(b > 0.24); return { zoom: 1 + 0.07 * a * k, defocus: 0.16 * a * k, hold: 1 }; } },

  /* rhythm */
  { id: 'beat-bump', family: 'rhythm', label: 'Beat bump', hint: 'Kicks forward twice a second', prompt: 'the camera bumps forward on every beat, rhythmic music video energy', speed: 'linear', duration: 4, lens: { shutter: 200 }, pose: ({ s, seed }, a) => { const b = (s * 2) % 1, i = Math.floor(s * 2), k = Math.exp(-b * 6); return { zoom: 1 + 0.16 * a * k, roll: (noise(i * 3.7, seed) * 2.4) * a * k, hold: 1 }; } },
  { id: 'step-in', family: 'rhythm', label: 'Step in', hint: 'Jumps closer on each beat', prompt: 'the camera jumps closer in distinct rhythmic steps', speed: 'linear', duration: 3, pose: ({ t }, a) => { const k = stepped(t, 6, 0.14); return { push: 0.36 * a * k, orbit: (Math.floor(t * 6) % 2 ? 3.2 : -3.2) * a * (t < 1 ? 1 : 0), hold: 1, center: 0.6 * k }; } },
  { id: 'stop-motion', family: 'rhythm', label: 'Stop motion', hint: 'Eight frames a second, hand-animated', prompt: 'stop motion animation style camera move at 8 frames per second, slightly imperfect', speed: 'ease', duration: 4, lens: { shutter: 0 }, pose: ({ t, seed }, a) => { const f = Math.floor(t * 32), q = f / 32; return { orbit: lerp(-8, 8, q) * a + noise(f * 1.7, seed) * 0.5, push: 0.15 * a * q, roll: noise(f * 2.3, seed + 5) * 0.5 * a, hold: 1, center: 0.3 }; } },

  /* need new pictures: a video model */
  { id: 'full-orbit', family: 'orbit', label: '360 orbit', hint: 'All the way around', prompt: 'full 360 degree orbit around the subject at constant distance, one continuous take', speed: 'linear', duration: 5 },
  { id: 'through', family: 'flight', label: 'Fly through', hint: 'Through a window and out the other side', prompt: 'the camera flies forward through a narrow opening in the scene and continues into the space beyond, one continuous take', speed: 'linear', duration: 5 },
  { id: 'head-track', family: 'hand', label: 'Body mount', hint: 'Locked to the person as they move', prompt: 'snorricam shot: the camera is mounted to the person, they stay fixed in frame while the world moves around them', speed: 'linear', duration: 5 },
  { id: 'chase', family: 'flight', label: 'Car chase', hint: 'Low, fast and alongside', prompt: 'low tracking camera car shot racing alongside the moving subject at high speed, motion-blurred ground', speed: 'linear', duration: 5 },
  { id: 'hyperlapse', family: 'push', label: 'Hyperlapse', hint: 'Hours pass as you walk', prompt: 'hyperlapse: the camera advances steadily while time races, clouds stream, light shifts from day to night, crowds blur', speed: 'linear', duration: 5 },
  { id: 'robot-arm', family: 'rhythm', label: 'Robot arm', hint: 'Impossible precision, product style', prompt: 'high-speed motion control robot arm move: fast precise swoops between close-up angles of the product, perfectly smooth stops', speed: 'linear', duration: 5 },
  { id: 'into-eye', family: 'zoom', label: 'Into the eye', hint: 'Keeps going past the surface', prompt: 'continuous extreme zoom into the eye of the subject until the iris fills the frame and becomes a new world', speed: 'linear', duration: 5 },
  { id: 'earth-zoom', family: 'zoom', label: 'Earth zoom out', hint: 'From the street to orbit', prompt: 'the camera rises straight up from the subject, past rooftops, city and clouds, until the whole Earth is visible from space', speed: 'linear', duration: 5 },
];

export const moveById = new Map(MOVES.map((m) => [m.id, m]));
export const LOCAL_MOVES = MOVES.filter((m) => m.pose);
