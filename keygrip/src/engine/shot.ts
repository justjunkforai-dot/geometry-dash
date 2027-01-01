import type { Scene } from './scene.ts';
import type { Adjust, Lens, Shot } from './types.ts';

export const NO_ADJUST: Adjust = { exposure: 0, contrast: 0, saturation: 0, warmth: 0, grain: 0, vignette: 0, glow: 0, fringe: 0, letterbox: 0 };
export const LENS: Lens = { mm: 36, aperture: 22, shutter: 180, anamorphic: false };

export function newId(): string { const b = crypto.getRandomValues(new Uint8Array(9)); return btoa(String.fromCharCode(...b)).replaceAll('+', 'a').replaceAll('/', 'b'); }

export function defaultShot(source: string, scene: Pick<Scene, 'subject'>): Shot {
  const s = scene.subject;
  return {
    id: newId(), name: 'Untitled shot', source, moves: [{ id: 'dolly-in', amount: 1 }], speed: 'ease', curve: [[0, 0], [0.5, 0.5], [1, 1]], duration: 4, aspect: 'source',
    focus: { x: s.x, y: s.y }, relief: 1, lens: { ...LENS }, effects: [], look: { id: 'none', amount: 1 }, adjust: { ...NO_ADJUST }, titles: [], sound: { on: true, volume: 0.8 }, seed: 7,
  };
}
