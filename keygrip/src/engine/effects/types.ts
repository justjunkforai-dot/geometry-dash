import type { Pose } from '../types.ts';

export type EffectFamily = 'weather' | 'light' | 'material' | 'break' | 'element' | 'signal';
export const EFFECT_FAMILIES: { id: EffectFamily; label: string; hint: string }[] = [
  { id: 'weather', label: 'Weather', hint: 'Falls, drifts and blows through the scene' },
  { id: 'light', label: 'Light', hint: 'Relights the photo in 3D' },
  { id: 'material', label: 'Material', hint: 'Turns the subject into something else' },
  { id: 'element', label: 'Elements', hint: 'Fire, water, smoke' },
  { id: 'break', label: 'Break', hint: 'Takes the subject apart' },
  { id: 'signal', label: 'Signal', hint: 'Screens, scanners and glitches' },
];

/**
 * An effect is a few GLSL functions plus optional particles. Every hook gets `vec4 p`:
 * p.x progress 0..1 over the shot, p.y amount, p.z seconds, p.w seed.
 * Hooks are pure functions of that, so a frame always renders the same way, in any order.
 */
export interface Effect {
  id: string; family: EffectFamily; label: string; hint: string;
  /** How to ask a video model for the same thing. */
  prompt: string;
  /** `void fx(inout Surface s, vec4 p)`: runs on every surface point of both layers. */
  surface?: string;
  /** Set when `surface` or `screen` reads normals; they cost a few texture reads. */
  normals?: boolean;
  /** `void fx(inout vec3 world, Vertex v, vec4 p)`: moves geometry. */
  displace?: string;
  /** `void fx(inout vec3 color, Screen s, vec4 p)`: full-screen pass with depth. */
  screen?: string;
  /** The screen pass is the camera itself (a sensor, a display), so it also sees rain, sparks and smoke. */
  lens?: boolean;
  particles?: Particles[];
  /** Water surface height 0..1 from bottom to top of frame at the subject, or null for none. */
  water?: (progress: number, amount: number) => number | null;
  /** Shakes or kicks the camera along with the picture. */
  kick?: (m: { t: number; s: number; seed: number }, amount: number) => Partial<Pose>;
  /** Darkens (<1) or lifts the exposure of the whole frame. */
  exposure?: (progress: number, amount: number) => number;
}

export interface Particles {
  /** At amount 1. */
  count: number;
  blend: 'add' | 'alpha';
  /** `void fx(inout Particle q, vec4 h, vec4 p)`: h is four random numbers for this particle. */
  vertex: string;
  /** `vec4 fx(vec2 c, vec4 tint, vec4 data, vec4 p)`: c is -1..1 across the sprite; returns premultiplied colour. */
  fragment: string;
}
