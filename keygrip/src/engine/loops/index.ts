import { drawShader } from './shader.ts';
import { drawMarbles, drawRhythm, drawRings } from './sims.ts';
import { toneOf, type Ctx } from './tone.ts';

export { LOOPS, loopById, type LoopId } from './list.ts';
/** Draws a loop into the rectangle from 0,0 to w,h of the context. `fine` below 1 paints the costly ones more coarsely. */
export function drawLoop(g: Ctx, id: string, t: number, w: number, h: number, accent: string, fine = 1) {
  const tone = toneOf(accent); g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  if (id === 'runner' || id === 'liquid') { if (!drawShader(g, id, t, w, h, tone, fine)) drawRhythm(g, t, w, h, tone); } else if (id === 'marbles') drawMarbles(g, t, w, h, tone); else if (id === 'rhythm') drawRhythm(g, t, w, h, tone); else drawRings(g, t, w, h, tone);
  g.restore();
}
