export type V3 = [number, number, number];
/** Everything the finish pass needs. Neutral values leave the photo exactly as it was. */
export interface Grade {
  exposure: number; contrast: number; saturation: number; balance: V3;
  lift: V3; gamma: V3; gain: V3; shadowTint: V3; lightTint: V3;
  crossR: V3; crossG: V3; crossB: V3;
  grain: number; vignette: number; glow: number; halation: number; fringe: number; fade: number; tape: number; mono: number;
}
export const NEUTRAL: Grade = {
  exposure: 1, contrast: 1, saturation: 1, balance: [1, 1, 1], lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], shadowTint: [0, 0, 0], lightTint: [0, 0, 0],
  crossR: [1, 0, 0], crossG: [0, 1, 0], crossB: [0, 0, 1], grain: 0, vignette: 0, glow: 0, halation: 0, fringe: 0, fade: 0, tape: 0, mono: 0,
};

export interface Look { id: string; label: string; hint: string; prompt: string; grade: Partial<Grade> }
export const LOOKS: Look[] = [
  { id: 'none', label: 'As shot', hint: 'The photo, untouched', prompt: '', grade: {} },
  { id: 'print', label: 'Warm print', hint: 'Projected film, soft shoulders', prompt: 'warm 35mm film print look, soft highlight roll-off, fine grain', grade: { contrast: 1.1, saturation: 0.96, balance: [1.05, 1, 0.92], shadowTint: [0.008, 0.004, -0.006], lightTint: [0.012, 0.004, -0.014], grain: 0.35, glow: 0.18, halation: 0.3, vignette: 0.22, fade: 0.12 } },
  { id: 'teal', label: 'Teal and amber', hint: 'The blockbuster split', prompt: 'teal shadows and amber highlights, blockbuster colour grade, high contrast', grade: { contrast: 1.18, saturation: 1.06, shadowTint: [-0.035, 0.008, 0.032], lightTint: [0.038, 0.012, -0.034], glow: 0.2, grain: 0.18, vignette: 0.3 } },
  { id: 'bleach', label: 'Silver retention', hint: 'Bleach bypass: harsh and drained', prompt: 'bleach bypass look, desaturated, harsh contrast, silvery highlights', grade: { contrast: 1.42, saturation: 0.42, balance: [1.01, 1, 1.01], gain: [1.03, 1.03, 1.03], grain: 0.5, vignette: 0.3 } },
  { id: 'noir', label: 'Noir', hint: 'Black, white and one lamp', prompt: 'high contrast black and white film noir, deep shadows, hard light', grade: { mono: 1, contrast: 1.5, crossR: [1.25, 0.1, -0.1], grain: 0.6, vignette: 0.6, glow: 0.35 } },
  { id: 'silver', label: 'Silver gelatin', hint: 'Gentle black and white', prompt: 'soft silver gelatin black and white photograph, rich midtones', grade: { mono: 1, contrast: 1.1, lightTint: [0.012, 0.006, -0.006], shadowTint: [0.004, 0.002, 0.008], grain: 0.35, fade: 0.25, vignette: 0.2 } },
  { id: 'day-for-night', label: 'Day for night', hint: 'Noon becomes midnight', prompt: 'day for night, deep blue moonlit grade, underexposed', grade: { exposure: 0.34, contrast: 1.16, saturation: 0.5, balance: [0.62, 0.86, 1.32], shadowTint: [-0.012, 0, 0.03], glow: 0.35, vignette: 0.5, grain: 0.3 } },
  { id: 'tungsten', label: 'Tungsten', hint: 'Lamps on, rain outside', prompt: 'warm tungsten interior light, amber glow', grade: { contrast: 1.08, balance: [1.18, 0.98, 0.7], shadowTint: [0, -0.004, 0.018], glow: 0.35, halation: 0.35, grain: 0.3, vignette: 0.35 } },
  { id: 'nordic', label: 'Nordic', hint: 'Overcast, clean, cold', prompt: 'cold nordic light, muted blue-grey palette, clean and sparse', grade: { contrast: 1.06, saturation: 0.66, balance: [0.94, 1, 1.08], lift: [0.012, 0.018, 0.026], fade: 0.25, grain: 0.15 } },
  { id: 'pastel', label: 'Pastel stock', hint: 'Overexposed on purpose', prompt: 'overexposed pastel film, airy highlights, soft pink and mint tones', grade: { exposure: 1.22, contrast: 0.86, saturation: 0.86, shadowTint: [0.02, 0.022, 0.03], lightTint: [0.014, 0, 0.006], fade: 0.45, glow: 0.35, grain: 0.28 } },
  { id: 'dust', label: 'Desert dust', hint: 'Baked, yellow, dry', prompt: 'dusty desert grade, bleached yellow highlights, warm haze', grade: { contrast: 1.12, saturation: 0.78, balance: [1.12, 1.02, 0.76], lift: [0.03, 0.02, 0], glow: 0.25, grain: 0.4, vignette: 0.25 } },
  { id: 'slide', label: 'Slide film', hint: 'Dense colour, deep black', prompt: 'saturated slide film, dense blacks, vivid reds and blues', grade: { contrast: 1.24, saturation: 1.28, crossR: [1.08, -0.05, -0.03], crossG: [-0.03, 1.06, -0.03], crossB: [-0.02, -0.06, 1.08], grain: 0.14, vignette: 0.2 } },
  { id: 'cross', label: 'Cross process', hint: 'The wrong chemistry', prompt: 'cross processed film, green shadows, yellow highlights, unpredictable colour', grade: { contrast: 1.28, saturation: 1.1, gamma: [1.05, 0.94, 1.18], shadowTint: [-0.02, 0.02, 0.03], lightTint: [0.03, 0.03, -0.06], grain: 0.35, vignette: 0.35 } },
  { id: 'instant', label: 'Instant', hint: 'Shaken out of the camera', prompt: 'instant film photo look, faded blacks, creamy highlights, cyan shadows', grade: { contrast: 0.94, saturation: 0.84, balance: [1.04, 1, 0.94], shadowTint: [-0.006, 0.02, 0.032], lightTint: [0.02, 0.012, -0.012], fade: 0.7, glow: 0.25, vignette: 0.42, grain: 0.3 } },
  { id: 'sixteen', label: '16 mm', hint: 'Grain you can count', prompt: 'grainy 16mm film, visible grain, slight halation, vintage documentary', grade: { contrast: 1.14, saturation: 0.9, balance: [1.04, 1, 0.94], grain: 1.1, halation: 0.55, glow: 0.2, fade: 0.25, vignette: 0.3, fringe: 0.35 } },
  { id: 'neon', label: 'Neon night', hint: 'Magenta and cyan after dark', prompt: 'neon-soaked night, magenta and cyan light, wet reflections', grade: { exposure: 0.84, contrast: 1.26, saturation: 1.3, shadowTint: [0.014, -0.02, 0.055], lightTint: [0.035, -0.014, 0.03], glow: 0.75, fringe: 0.4, vignette: 0.4, grain: 0.25 } },
  { id: 'infrared', label: 'Infrared', hint: 'Leaves turn white, skies go black', prompt: 'infrared film photograph, white foliage, dark sky, surreal', grade: { crossR: [-0.25, 1.35, -0.1], crossG: [0.35, 0.7, -0.05], crossB: [0.3, 0.3, 0.4], contrast: 1.22, saturation: 0.7, glow: 0.5, grain: 0.4 } },
  { id: 'tape', label: 'Tape 1989', hint: 'Recorded over twice', prompt: 'VHS camcorder footage, scanlines, colour bleed, tape noise', grade: { contrast: 0.94, saturation: 1.18, lift: [0.02, 0.016, 0.03], tape: 1, fringe: 0.5, grain: 0.7, glow: 0.3, fade: 0.3 } },
];
export const lookById = new Map(LOOKS.map((l) => [l.id, l]));

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export function gradeFor(look: { id: string; amount: number }, adjust: { exposure: number; contrast: number; saturation: number; warmth: number; grain: number; vignette: number; glow: number; fringe: number }): Grade {
  const g = { ...NEUTRAL, ...lookById.get(look.id)?.grade }, o = { ...NEUTRAL } as Grade;
  for (const k in NEUTRAL) { const key = k as keyof Grade, a = NEUTRAL[key], b = g[key]; (o as unknown as Record<string, number | V3>)[key] = Array.isArray(a) ? mix3(a, b as V3, look.amount) : mix(a as number, b as number, look.amount); }
  o.exposure *= Math.pow(2, adjust.exposure); o.contrast *= 1 + adjust.contrast * 0.6; o.saturation *= 1 + adjust.saturation;
  o.balance = [o.balance[0] * (1 + adjust.warmth * 0.22), o.balance[1], o.balance[2] * (1 - adjust.warmth * 0.26)];
  o.grain += adjust.grain; o.vignette = Math.min(1, o.vignette + adjust.vignette); o.glow += adjust.glow; o.fringe += adjust.fringe;
  return o;
}
