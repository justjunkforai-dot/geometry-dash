import type { Effect } from './types.ts';

/** Materials and elements. */
export const PHYSICAL: Effect[] = [
  {
    id: 'flood', family: 'element', label: 'Flood', hint: 'Water rises and mirrors the scene', prompt: 'the scene slowly floods, water rising with realistic reflections and ripples',
    water: (t, a) => 0.02 + 0.3 * a * (t * t * (3 - 2 * t)),
  },
];
