/** Endless moving pictures for the other half of a split film. They are drawn here, so nobody else owns them. */
export type LoopId = 'rings' | 'runner' | 'marbles' | 'rhythm' | 'liquid';
export const LOOPS: { id: LoopId; label: string; hint: string; /** A moment that shows what it is. */ look: number }[] = [
  { id: 'runner', label: 'Runner', hint: 'A ball races through gates', look: 14 },
  { id: 'rings', label: 'Escape', hint: 'A ball looks for the way out', look: 9 },
  { id: 'marbles', label: 'Marbles', hint: 'Marbles drop through pins', look: 9.5 },
  { id: 'liquid', label: 'Liquid', hint: 'Paint that never stops folding', look: 14 },
  { id: 'rhythm', label: 'Rhythm', hint: 'Dots drift apart and meet again', look: 9 },
];
export const loopById = new Map(LOOPS.map((l) => [l.id as string, l]));
