import { ADULT, KID, type Build } from './figure.ts';

/** The people of the harbour. */
export const NELL: Build = {
  ...KID, skin: '#b9825c', hair: '#241a1c', hairStyle: 'bangs', outfit: 'raincoat', top: '#f2b21c', bottom: '#2c3a55', boots: '#c8372f', accent: '#1f8f8a', hat: 'hood', hatColour: '#f2b21c', scarf: '#1f8f8a',
  face: { iris: '#3f8f86', line: '#1d1216', brows: '#2a1b1c', lash: 1, freckles: true, lips: '#6a2a2c' }, fine: true,
};
const person = (b: Partial<Build> & { face?: Build['face'] }): Build => ({ ...ADULT, skin: '#d9a07c', hair: '#4a3227', hairStyle: 'short', outfit: 'sweater', top: '#33506b', bottom: '#3c3f49', boots: '#2b2c33', accent: '#d8d2c4', hat: 'none', hatColour: '#33506b', face: { iris: '#5b6f8a', line: '#1d1416', brows: '#3a2721', lash: 0 }, ...b });
export const FOLKS: Build[] = [
  person({ hat: 'beanie', hatColour: '#8b3a32', top: '#3a5a74', beard: '#b9b4ab', face: { iris: '#5b7fa0', line: '#1d1416', brows: '#a8a39a', lash: 0, old: true } }),
  person({ hairStyle: 'bun', hair: '#8d8b90', outfit: 'dress', top: '#5c4a6e', scarf: '#c9b9a0', skin: '#e3b596', face: { iris: '#5f7a5a', line: '#1d1416', brows: '#7d7a80', lash: 0.7, old: true } }),
  person({ outfit: 'overalls', top: '#a9743f', bottom: '#2f4a63', hat: 'cap', hatColour: '#27394d', skin: '#8a5a3e', hair: '#1c1516' }),
  person({ hairStyle: 'curly', hair: '#5a2b1c', outfit: 'coat', top: '#2f5d57', scarf: '#d48a4a', skin: '#c98d66' }),
  person({ hat: 'sou', hatColour: '#5d6b4a', outfit: 'coat', top: '#5d6b4a', hair: '#2b2220', beard: '#3a2a24' }),
];
