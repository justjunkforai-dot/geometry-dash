import type { Family } from '../../engine/moves/catalog.ts';
import type { EffectFamily } from '../../engine/effects/types.ts';
import { moveById } from '../../engine/moves/catalog.ts';
import { effectById } from '../../engine/effects/catalog.ts';

/**
 * The colours of the 24-patch chart photographers hold in front of a lens. They are the only colours in the interface,
 * and each one means a family of moves or effects. Everything else is neutral grey, so the picture is judged fairly.
 */
export const PATCH: Record<Family | EffectFamily, { fill: string; ink: string }> = {
  push: { fill: '#383d96', ink: '#f3f3f2' }, zoom: { fill: '#af363c', ink: '#f3f3f2' }, track: { fill: '#469449', ink: '#141414' }, orbit: { fill: '#bb5695', ink: '#141414' }, crane: { fill: '#0885a1', ink: '#141414' },
  pan: { fill: '#d67e2c', ink: '#141414' }, hand: { fill: '#735244', ink: '#f3f3f2' }, flight: { fill: '#627a9d', ink: '#141414' }, focus: { fill: '#5e3c6c', ink: '#f3f3f2' }, rhythm: { fill: '#e7c71f', ink: '#141414' },
  weather: { fill: '#67bdaa', ink: '#141414' }, light: { fill: '#e0a32e', ink: '#141414' }, material: { fill: '#c29682', ink: '#141414' }, element: { fill: '#c15a63', ink: '#141414' }, break: { fill: '#505ba6', ink: '#f3f3f2' }, signal: { fill: '#9dbc40', ink: '#141414' },
};
export const movePatch = (id: string) => PATCH[moveById.get(id)?.family ?? 'push'];
export const effectPatch = (id: string) => PATCH[effectById.get(id)?.family ?? 'weather'];
