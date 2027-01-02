import type { Hit } from '../hits.ts';
import type { Channels } from './material.ts';
import { random, seedFor } from './random.ts';
import { addBurst, addDrop, impact, saturate, silence, taper, whip } from './synth.ts';

/** Where the sound of a hit peaks, in seconds from its start: a whoosh has to begin before the cut it belongs to. */
const AHEAD = { open: 0, card: 0.26, word: 0.02, cut: 0.15 };
/** Loudness set by ear against a voice at -14 LUFS: felt, never in front of it. */
const LEVEL = { open: 0.5, card: 0.4, word: 0.34, cut: 0.2 };

function word(rate: number, rand: () => number): Channels {
  const out = silence(rate, 0.6);
  addDrop(out, rate, { at: 0.02, from: 105, to: 46, bend: 0.05, decay: 0.15, amp: 0.95 });
  addBurst(out, rate, { at: 0.02, length: 0.2, mode: 'low', f: (t) => 160 + 900 * Math.exp(-t / 0.02), gain: (t) => 0.7 * Math.min(1, t / 0.002) * Math.exp(-t / 0.03), width: 0.4 }, rand);
  return taper(saturate(out, 1.6), rate, 0.1);
}
function card(rate: number, rand: () => number): Channels {
  const swish = whip(rate, rand, AHEAD.card), boom = impact(rate, rand, { size: 0.45, bright: 2600 }), at = Math.round(AHEAD.card * rate), out = silence(rate, AHEAD.card + boom[0].length / rate);
  for (let c = 0; c < 2; c++) { for (let i = 0; i < swish[c].length && i < out[c].length; i++) out[c][i] += swish[c][i] * 0.55; for (let i = 0; i < boom[c].length && at + i < out[c].length; i++) out[c][at + i] += boom[c][i]; }
  return out;
}

/** Every hit of a film in one stereo bed, ready to be mixed under the voice. */
export function renderHits(hits: readonly Hit[], seconds: number, rate = 48000): Channels {
  const out = silence(rate, seconds), rand = random(seedFor(11, 'hits')), made = new Map<string, Channels>();
  // Three takes of each keep a run of cuts from sounding like a machine.
  const take = (kind: Hit['kind'], n: number): Channels => {
    const key = `${kind}${n % 3}`; let b = made.get(key);
    if (!b) made.set(key, (b = kind === 'open' ? impact(rate, rand, { size: 0.8, bright: 3200 }) : kind === 'card' ? card(rate, rand) : kind === 'word' ? word(rate, rand) : whip(rate, rand, AHEAD.cut)));
    return b;
  };
  hits.forEach((h, n) => {
    const b = take(h.kind, n), from = Math.round((h.at - AHEAD[h.kind]) * rate), g = LEVEL[h.kind] * h.strength;
    for (let c = 0; c < 2; c++) for (let i = Math.max(0, -from); i < b[c].length && from + i < out[c].length; i++) out[c][from + i] += b[c][i] * g;
  });
  return taper(out, rate, Math.min(0.05, seconds / 2));
}
