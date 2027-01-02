import type { Film } from './types.ts';
import { layout } from './film.ts';
import { cues, strongWords, type TimingOf } from './narration.ts';

/** Moments the edit lands on: the opening, hard cuts, big words on screen and stressed words in the voice. */
export interface Hit { at: number; kind: 'open' | 'cut' | 'card' | 'word'; /** 0..1 */ strength: number }

const GAP = 0.34;
export function hitsOf(film: Film, timing: TimingOf, lay = layout(film)): Hit[] {
  const all: Hit[] = [], said = cues(film, timing, lay);
  for (const p of lay.placed) {
    const card = p.shot.titles.some((t) => (t.style === 'stack' || t.style === 'stamp') && t.start < 0.4 && t.text.trim()), before = lay.placed[p.index - 1];
    if (card) all.push({ at: p.start + (before?.overlap ?? 0) / 2, kind: p.index ? 'card' : 'open', strength: 1 });
    else if (!p.index) all.push({ at: said[0]?.placed === p ? said[0].at + (said[0].timing.words[0]?.at ?? 0) : 0, kind: 'open', strength: 0.8 });
    else if (!before.overlap) all.push({ at: p.start, kind: 'cut', strength: 0.6 + 0.4 * ((p.index * 7) % 5) / 4 });
  }
  for (const c of said) {
    const strong = strongWords(c.placed.shot.line ?? '');
    c.timing.words.forEach((w, i) => { if (strong[i] && !strong[i - 1]) all.push({ at: c.at + w.at, kind: 'word', strength: 1 }); });
  }
  // Two hits on top of each other are one mess. The heavier one stays.
  const rank = { open: 3, card: 2, word: 1, cut: 0 }, out: Hit[] = [];
  for (const h of all.sort((a, b) => a.at - b.at)) {
    const last = out[out.length - 1];
    if (last && h.at - last.at < GAP) { if (rank[h.kind] > rank[last.kind]) out[out.length - 1] = h; } else out.push(h);
  }
  return out;
}

const SIZE = { open: 0.1, card: 0.085, word: 0.07, cut: 0.045 }, HOLD = { open: 0.34, card: 0.3, word: 0.22, cut: 0.16 };
/** How much closer the picture is at a moment, as a scale. It snaps in over two frames and eases back. */
export function punchAt(hits: readonly Hit[], t: number, amount: number): number {
  if (amount <= 0) return 1;
  let k = 0;
  for (const h of hits) {
    const u = t - h.at;
    if (u < -0.05) break;
    if (u > HOLD[h.kind] * 6) continue;
    // A cut is already at its closest on its first frame; a word needs a run-up to be felt.
    const rise = h.kind === 'cut' ? (u >= 0 ? 1 : 0) : Math.min(1, Math.max(0, (u + 0.05) / 0.07));
    k = Math.max(k, SIZE[h.kind] * h.strength * rise * (u > 0.02 ? Math.exp(-(u - 0.02) / HOLD[h.kind]) : 1));
  }
  return 1 + k * amount;
}
