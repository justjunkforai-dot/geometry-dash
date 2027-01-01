import { fbm } from '../math.ts';

export type Random = () => number;

/** Mulberry32: tiny, fast and identical in every browser. */
export function random(seed: number): Random {
  let a = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, so every effect gets its own stream of numbers and adding one never changes the others. */
export function seedFor(seed: number, name: string): number {
  let h = 2166136261 ^ Math.floor(seed * 1009);
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Slow wandering between 0 and 1. */
export const wander = (x: number, seed: number) => 0.5 + 0.5 * Math.max(-1, Math.min(1, fbm(x, seed) * 1.5));
