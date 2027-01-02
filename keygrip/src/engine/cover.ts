import { cardText, cardTitle, isCard, stackOf } from './cards.ts';
import { plainLine } from './narration.ts';
import type { Aspect, Cover, Film, Title } from './types.ts';

export const COVER_SHAPES: { value: Aspect; label: string; title: string; file: string; width: number; height: number }[] = [
  { value: '9:16', label: 'Tall', title: 'Reels, TikTok and Shorts', file: 'tall', width: 1080, height: 1920 }, { value: '16:9', label: 'Wide', title: 'YouTube', file: 'wide', width: 1920, height: 1080 }, { value: '1:1', label: 'Square', title: 'Feeds and podcasts', file: 'square', width: 1080, height: 1080 },
];
/** Profile pages cut tall covers down to 3:4, so this much disappears at the top and at the bottom. */
export const CROP = (1 - (4 / 3) * (9 / 16)) / 2;

const SHORT = 24;
/** Words a cover could carry: the big words of the film, what its first line stresses, and its name. */
export function coverWords(f: Film): string[] {
  const cards = f.shots.flatMap((s) => s.titles.filter(isCard).map(cardText)), first = f.shots[0]?.line ?? '', stressed = [...first.matchAll(/\*([^*]+)\*/g)].map((m) => m[1]), whole = plainLine(first).replace(/[.!?…।]+$/, '');
  const all = [...cards.slice(0, 4), ...(whole.length <= SHORT ? [whole] : []), ...stressed, ...(f.name.length <= SHORT + 6 ? [f.name] : [])].map((t) => t.replace(/[.,!…।]+$/, '').toUpperCase().trim()); return [...new Set(all.filter(Boolean))].slice(0, 6);
}
/** A first proposal: the shot with the first big word, a little way into its move. */
export function startCover(f: Film): Cover { const s = f.shots.find((x) => x.titles.some(isCard)) ?? f.shots[0], words = coverWords(f); return { shot: s?.id ?? '', t: 0.4, title: cardTitle(words[0] ?? '') }; }
/** Words that place themselves stay inside the part that profile pages show. */
export function insideCrop(t: Title, aspect: number): Title { const half = stackOf(t.text, aspect, 1, t.size).h / 2; return { ...t, y: Math.min(1 - CROP - 0.02 - half, Math.max(CROP + 0.02 + half, t.y)) }; }
