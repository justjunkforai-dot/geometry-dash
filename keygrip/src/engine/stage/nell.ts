import { ADULT, KID, type Build } from './figure.ts';

/** The people of the harbour. */
export const NELL: Build = {
  ...KID, skin: '#b9825c', hair: '#241a1c', hairStyle: 'bangs', outfit: 'raincoat', top: '#f2b21c', bottom: '#2c3a55', boots: '#c8372f', accent: '#1f8f8a', hat: 'hood', hatColour: '#f2b21c', scarf: '#1f8f8a',
  face: { iris: '#3f8f86', line: '#1d1216', brows: '#2a1b1c', lash: 1, freckles: true, lips: '#6a2a2c' }, fine: true,
};
/** The one the stories are about. Nobody knows what he keeps in his coat. */
export const ROOK: Build = {
  leg: 0.6, torso: 0.47, head: { w: 0.37, h: 0.4, d: 0.35, n: 3.0 }, chest: [0.43, 0.245], hips: [0.33, 0.24], arm: 0.5, thick: 0.112,
  skin: '#a06d4b', hair: '#e3e7ee', hairStyle: 'none', outfit: 'longcoat', top: '#0f1014', bottom: '#15161c', boots: '#101117', accent: '#cfd4dc', hat: 'none', hatColour: '#000000', fine: true,
  face: { iris: '#8fc4ff', line: '#120d10', brows: '#e6e9ef', lash: 0, lips: '#4a2a24', cosmic: true, mark: '#eef3ff' },
};
/** Rook at sixteen, before the glasses and the coat: a boy who brings the bread and hopes for something. */
export const BOY: Build = {
  leg: 0.52, torso: 0.43, head: { w: 0.39, h: 0.41, d: 0.37, n: 3.1 }, chest: [0.38, 0.23], hips: [0.33, 0.24], arm: 0.46, thick: 0.108,
  skin: '#a06d4b', hair: '#d4d9e3', hairStyle: 'mane', outfit: 'sweater', top: '#4f6a86', bottom: '#3b3a42', boots: '#5a3b2a', accent: '#cfd4dc', hat: 'none', hatColour: '#000000', fine: true, apron: '#e9dfca',
  face: { iris: '#5b93d6', line: '#1a1216', brows: '#c9cdd6', lash: 0.4, lips: '#5a2f28', mark: '#eef3ff' },
};
/** Nell ten years later. The coat is still yellow. */
export const TEEN: Build = {
  ...NELL, hat: 'none', hairStyle: 'long', leg: 0.52, torso: 0.45, head: { w: 0.42, h: 0.41, d: 0.39, n: 3.3 }, chest: [0.37, 0.25], hips: [0.36, 0.26], arm: 0.46, thick: 0.108, sharp: 4096,
};
const person = (b: Partial<Build> & { face?: Build['face'] }): Build => ({ ...ADULT, skin: '#d9a07c', hair: '#4a3227', hairStyle: 'short', outfit: 'sweater', top: '#33506b', bottom: '#3c3f49', boots: '#2b2c33', accent: '#d8d2c4', hat: 'none', hatColour: '#33506b', face: { iris: '#5b6f8a', line: '#1d1416', brows: '#3a2721', lash: 0 }, ...b });
export const FOLKS: Build[] = [
  person({ hat: 'beanie', hatColour: '#8b3a32', top: '#3a5a74', beard: '#b9b4ab', face: { iris: '#5b7fa0', line: '#1d1416', brows: '#a8a39a', lash: 0, old: true } }),
  person({ hairStyle: 'bun', hair: '#8d8b90', outfit: 'dress', top: '#5c4a6e', scarf: '#c9b9a0', skin: '#e3b596', face: { iris: '#5f7a5a', line: '#1d1416', brows: '#7d7a80', lash: 0.7, old: true } }),
  person({ outfit: 'overalls', top: '#a9743f', bottom: '#2f4a63', hat: 'cap', hatColour: '#27394d', skin: '#8a5a3e', hair: '#1c1516' }),
  person({ hairStyle: 'curly', hair: '#5a2b1c', outfit: 'coat', top: '#2f5d57', scarf: '#d48a4a', skin: '#c98d66' }),
  person({ hat: 'sou', hatColour: '#5d6b4a', outfit: 'coat', top: '#5d6b4a', hair: '#2b2220', beard: '#3a2a24', hairStyle: 'none' }),
];
/** Found summer. She is the brightest thing in every picture she is in. */
export const JUNO: Build = { ...person({ hair: '#b4481f', hairStyle: 'long', outfit: 'dress', top: '#e8573a', bottom: '#f0e2c8', boots: '#7b2f22', scarf: '#f6d27a', skin: '#e8b591', face: { iris: '#d98a1f', line: '#2a1410', brows: '#8a3517', lash: 1.1, freckles: true, lips: '#a33a34' }, fine: true }), leg: 0.54, torso: 0.46, head: { w: 0.4, h: 0.41, d: 0.38, n: 3.2 }, chest: [0.37, 0.24], hips: [0.34, 0.25], arm: 0.46, thick: 0.104 };
/** Found lightning. */
export const CASS: Build = { ...person({ hair: '#14151c', hairStyle: 'curly', outfit: 'coat', top: '#2c4f9e', bottom: '#20242e', boots: '#15161c', skin: '#6a4430', scarf: '#e9e4d6', face: { iris: '#3f7fd8', line: '#120c0e', brows: '#101015', lash: 0.3 } }), leg: 0.56, torso: 0.48, arm: 0.48 };
/** Found the tide. */
export const CAPTAIN: Build = person({ hair: '#d9dbe0', hairStyle: 'bun', outfit: 'coat', top: '#1f3a4d', bottom: '#14222e', boots: '#101317', hat: 'wide', hatColour: '#16222c', scarf: '#c8d6da', skin: '#8d5f45', face: { iris: '#2f8f92', line: '#1a1014', brows: '#c9ccd2', lash: 0.6, old: true } });
/** Calls the names and reads the board. */
export const CALLER: Build = person({ hat: 'cap', hatColour: '#5c1f2b', outfit: 'coat', top: '#7b2436', bottom: '#2a2026', boots: '#17141a', hair: '#2a1d1a', beard: '#3a2822', skin: '#d6a07e' });
