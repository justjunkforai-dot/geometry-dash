import type { Effect } from './types.ts';
import { SCENIC } from './scenic.ts';
import { PHYSICAL } from './physical.ts';
import { DIGITAL } from './digital.ts';

export const EFFECTS: Effect[] = [...SCENIC, ...PHYSICAL, ...DIGITAL];
export const effectById = new Map(EFFECTS.map((e) => [e.id, e]));
