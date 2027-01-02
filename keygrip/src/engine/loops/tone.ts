/** Colours of a loop, all derived from one: the colour of the captions, so both halves of a split film belong together. */
export interface Tone { h: number; s: number; l: number }
export function toneOf(hex: string): Tone {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const h = d < 0.08 ? 210 : max === r ? ((g - b) / d + 6) % 6 * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return { h, s: d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0, l: l * 100 };
}
/** A colour `turn` degrees further round the wheel. Greys borrow a little colour, or everything would be white. */
export const shade = (t: Tone, turn: number, light = 60, alpha = 1, rich = Math.max(70, t.s)) => `hsl(${((t.h + turn) % 360 + 360) % 360} ${rich}% ${light}% / ${alpha})`;
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The same numbers for the same seed, so that a film looks the same every time it is played or exported. */
export const dice = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };

/** A simulation that can be asked for any moment. It keeps its place, and goes back to a saved one when time jumps backwards. */
export class Walk<S> {
  private state: S; private steps = 0; private kept: { at: number; state: S }[]; private step: (s: S, dt: number, n: number) => void; private dt: number;
  constructor(first: () => S, step: (s: S, dt: number, n: number) => void, dt = 1 / 240) { this.step = step; this.dt = dt; this.state = first(); this.kept = [{ at: 0, state: structuredClone(this.state) }]; }
  at(t: number): S {
    const want = Math.max(0, Math.round(t / this.dt));
    if (want < this.steps || want - this.steps > 6 / this.dt) { let k = this.kept[0]; for (const x of this.kept) if (x.at <= want && x.at > k.at) k = x; if (want < this.steps || k.at > this.steps) { this.state = structuredClone(k.state); this.steps = k.at; } }
    while (this.steps < want) { this.step(this.state, this.dt, this.steps); this.steps++; if (this.steps % Math.round(3 / this.dt) === 0 && !this.kept.some((k) => k.at === this.steps)) this.kept.push({ at: this.steps, state: structuredClone(this.state) }); }
    return this.state;
  }
}
