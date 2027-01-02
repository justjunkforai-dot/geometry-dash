import { TALL } from './voice/languages.ts';
import { createRig, rotate } from './moves/rig.ts';
import type { Scene } from './scene.ts';
import type { Shot, Title } from './types.ts';

/** How long a big word stays. */
const STAY = 3;
/** A number over its unit reads from across the room; a time or a place stays on one line. */
const stacked = (t: string) => { const m = /^([#$£€−-]?[\d.,:]+[KMB%]?)\s+(.{3,})$/.exec(t); return m ? `${m[1]}\n${m[2]}` : t.length > 9 ? t.replace(/\s+(?=\S+$)/, '\n') : t; };
/** A writer's card as a title: huge, at the top, standing in the scene. `auto` lets it move once the picture is known. */
export function cardTitle(text: string): Title {
  return { text: stacked(text.trim().toUpperCase()), style: 'stack', x: 0.5, y: 0.25, size: 1, color: '#f3f3f2', start: 0, end: STAY, behind: true, auto: true };
}
/** A big word that opens a shot, as opposed to a title someone placed later on. */
export const isCard = (t: Title) => t.style === 'stack' && t.start < 0.4;
export const withCard = (s: Shot, text: string): Shot => ({ ...s, titles: [...(text.trim() ? [cardTitle(text)] : []), ...s.titles.filter((t) => !isCard(t))] });
export const cardText = (t: Title) => t.text.replace(/\n/g, ' ');

/** Widths of the condensed heavy face in ems, close enough to plan with. */
const em = (line: string) => [...line].reduce((n, c) => n + (/[.,:;'!|I1]/.test(c) ? 0.3 : /[MW%#@]/.test(c) ? 0.72 : c === ' ' ? 0.2 : 0.52), 0);
export interface Stack { lines: { text: string; px: number; w: number; /** Middle of the capitals, from the middle of the block. */ y: number }[]; w: number; h: number }
/** Sets every line as wide as the block, like a poster: short lines become enormous. */
export function stackOf(text: string, w: number, h: number, size: number, measure: (line: string) => number = em): Stack {
  const short = Math.sqrt(w * h) * 0.75, wide = Math.min(w * 0.92, short * 0.84 * size), most = short * 0.56 * size, lines = text.split('\n').map((t) => { const e = Math.max(0.2, measure(t)), px = Math.min(most, wide / e); return { text: t, px, w: px * e, y: 0 }; });
  // Capitals are 0.69 of the size high; the gap follows the smaller neighbour. Devanagari reaches higher and lower.
  const high = TALL.test(text), caps = (px: number) => px * (high ? 0.98 : 0.69), gaps = lines.map((l, i) => (i ? Math.min(l.px, lines[i - 1].px) * 0.13 : 0)), tall = lines.reduce((n, l, i) => n + caps(l.px) + gaps[i], 0), k = Math.min(1, (h * 0.5) / tall); let y = (-tall * k) / 2;
  for (const [i, l] of lines.entries()) { l.px *= k; l.w *= k; y += gaps[i] * k; l.y = y + caps(l.px) / 2; y += caps(l.px); }
  return { lines, w: Math.max(...lines.map((l) => l.w)), h: tall * k };
}

/** Follows a point of the frame into the picture, at a few moments of the shot, and says whether something stands in front of a word there. */
export type Sight = (x: number, y: number) => boolean[];
/** Where in the photo a point of the frame lands, at a few moments of the shot. */
function through(scene: Scene, shot: Shot, aspect: number) {
  const rig = createRig(scene, shot, aspect), { tanX, tanY, k, at } = rig.relief, last = Math.min(0.95, STAY / Math.max(0.5, shot.duration)), frames = [0.12, 0.4, 0.7, 1].map((f) => rig.at(f * last));
  return { k, at, spots: (x: number, y: number) => frames.map((f) => {
    const [l, r, b, t] = f.edges, ray = rotate(f.orientation, [l + (r - l) * x, t + (b - t) * y, -1]), far = (-1 - f.position[2]) / Math.min(-0.001, ray[2]), u = (f.position[0] + ray[0] * far) / (2 * tanX) + 0.5, v = 0.5 - (f.position[1] + ray[1] * far) / (2 * tanY); return { u, v };
  }) };
}
export function sightOf(scene: Scene, shot: Shot, aspect: number): Sight {
  const { maps } = scene, { k, at, spots } = through(scene, shot, aspect);
  return (x, y) => spots(x, y).map(({ u, v }) => {
    const px = Math.round(maps.padX + u * (maps.w - 2 * maps.padX)), py = Math.round(maps.padY + v * (maps.h - 2 * maps.padY)), i = py * maps.w + px;
    return px >= 0 && py >= 0 && px < maps.w && py < maps.h && (maps.subject[i] > 128 || 1 + k * (maps.front[i] - at) > 1.06);
  });
}

/** A coarse picture of how bright the photo is, 0..1, row by row. */
export interface Light { w: number; h: number; at: ArrayLike<number> }
const INK = '#161616';
/** White words vanish in a bright sky, so there they are printed dark. */
export function inked(t: Title, scene: Scene, shot: Shot, aspect: number, light: Light): Title {
  const { spots } = through(scene, shot, aspect), box = stackOf(t.text, aspect, 1, t.size); let bright = 0, all = 0;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) for (const { u, v } of spots(t.x + ((i + 0.5) / 9 - 0.5) * (box.w / aspect), t.y + ((j + 0.5) / 5 - 0.5) * box.h)) {
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    all++; if (light.at[Math.floor(v * light.h) * light.w + Math.floor(u * light.w)] > 0.66) bright++;
  }
  return all && bright / all > 0.7 ? { ...t, color: INK } : t;
}

/** Share of each line that would be covered, at the worst moment of the shot. */
export function covered(t: Title, y: number, sight: Sight, aspect: number): number[] {
  return stackOf(t.text, aspect, 1, t.size).lines.map((l) => {
    const hit: number[] = []; for (let i = 0; i < 20; i++) for (let j = 0; j < 7; j++) sight(t.x + ((i + 0.5) / 20 - 0.5) * (l.w / aspect), y + l.y + ((j + 0.5) / 7 - 0.5) * l.px * 0.69).forEach((h, k) => { hit[k] = (hit[k] ?? 0) + (h ? 1 : 0); });
    return Math.max(...hit) / 140;
  });
}

/** Puts a card where the subject overlaps it a little, which is what makes it look built into the place. If no such spot exists, it stands in front. */
/** Cards nobody has touched, ready to be placed again in a frame of another shape. */
export const loosened = (list: Title[]): Title[] => list.map((t) => { if (!t.placed || t.placed[0] !== t.y || t.placed[1] !== t.size) return t; const { placed: _, ...rest } = t; return { ...rest, size: 1, color: t.color === INK ? cardTitle('').color : t.color, auto: true }; });
export function placeCard(t: Title, sight: Sight, aspect: number): Title {
  const { auto: _, ...rest } = t, tall = aspect < 0.8, head = tall ? 0.085 : 0.06, foot = tall ? 0.56 : 0.66, at = (y: number, size: number, behind: boolean): Title => ({ ...rest, y, size, behind, placed: [y, size] });
  // A smaller word behind something looks better than a large one in front of everything.
  const spots = [1, 0.76].flatMap((k) => { const size = t.size * k, half = stackOf(t.text, aspect, 1, size).h / 2, top = head + half; return Array.from({ length: 9 }, (_, i) => top + Math.max(0, foot - half - top) * (i / 8)).map((y) => { const hide = covered({ ...t, size }, y, sight, aspect); return { y, size, most: Math.max(...hide), any: hide.reduce((a, b) => a + b, 0) / hide.length }; }); });
  const good = spots.filter((s) => s.any > 0.05 && s.most < 0.28).sort((a, b) => b.size - a.size || Math.abs(a.any - 0.16) - Math.abs(b.any - 0.16))[0]; if (good) return at(good.y, good.size, true);
  const clear = spots.find((s) => s.most <= 0.05); return clear ? at(clear.y, clear.size, true) : at(spots[0].y + (tall ? 0.02 : 0), t.size, false);
}
