import type { CaptionStyle, Captions, Film } from './types.ts';
import { cues, strongWords, type TimingOf } from './narration.ts';
import { layout } from './film.ts';

export interface CaptionWord { text: string; at: number; end: number; strong: boolean }
/** Words that are on screen together. Times are seconds of the film. */
export interface Chunk { words: CaptionWord[]; start: number; end: number; index: number }

export const CAPTION_STYLES: { id: CaptionStyle; label: string; hint: string; most: number; chars: number }[] = [
  { id: 'punch', label: 'Punch', hint: 'Two or three big words at a time', most: 3, chars: 15 },
  { id: 'marker', label: 'Marker', hint: 'A highlighter follows the voice', most: 4, chars: 21 },
  { id: 'single', label: 'One word', hint: 'Nothing but the word being said', most: 1, chars: 99 },
  { id: 'karaoke', label: 'Karaoke', hint: 'The line fills as it is spoken', most: 7, chars: 34 },
  { id: 'tape', label: 'Tape', hint: 'Words stuck on, one by one', most: 5, chars: 24 },
  { id: 'quiet', label: 'Quiet', hint: 'A documentary subtitle', most: 11, chars: 56 },
];
export const captionStyle = new Map(CAPTION_STYLES.map((s) => [s.id, s]));
export const ACCENTS = [['#ffd60a', 'Yellow'], ['#3ddc84', 'Green'], ['#39c6f0', 'Blue'], ['#ff8a3d', 'Orange'], ['#ff5d8f', 'Pink'], ['#f3f3f2', 'White']];
export const CAPTIONS: Captions = { on: true, style: 'punch', accent: '#ffd60a', y: 0.66, size: 1 };
/** Where the text sits when nothing was chosen: clear of the buttons in tall videos, low in wide ones. */
export const restingHeight = (aspect: number) => (aspect < 0.8 ? 0.66 : aspect < 1.2 ? 0.78 : 0.84);

const STOP = /[.!?…।]["'”’)]*$/, BREATH = /[,;:–—]["'”’)]*$/;
/** Groups words so that every group is a thought of its own and none is left with a single stray word. */
export function chunkWords(words: CaptionWord[], most: number, chars: number): CaptionWord[][] {
  if (most === 1) return words.map((w) => [w]);
  const out: CaptionWord[][] = []; let phrase: CaptionWord[] = [];
  const flush = () => { if (phrase.length) out.push(...balance(phrase, most, chars)); phrase = []; };
  words.forEach((w, i) => { phrase.push(w); const next = words[i + 1]; if (STOP.test(w.text) || (next && next.at - w.end > 0.45) || (BREATH.test(w.text) && phrase.length >= Math.min(3, most))) flush(); });
  flush();
  return out;
}
function balance(words: CaptionWord[], most: number, chars: number): CaptionWord[][] {
  const n = words.length, len = words.map((w) => w.text.length + 1), total = len.reduce((a, b) => a + b, 0), parts = Math.max(Math.ceil(n / most), Math.ceil(total / chars)), target = total / parts;
  const best = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0); best[0] = 0;
  for (let i = 1; i <= n; i++) for (let j = i - 1, sum = 0; j >= 0 && i - j <= most; j--) {
    sum += len[j];
    if (sum > chars * 1.15 && i - j > 1) break;
    // Small words lean on the word after them, so a group should not end on one.
    const weak = i < n && /^(a|an|the|of|to|in|on|at|and|or|is|was|its|his|her|their|my|your|our|for|with|by)$/i.test(words[i - 1].text) ? 30 : 0, c = best[j] + (sum - target) ** 2 + weak;
    if (c < best[i]) { best[i] = c; from[i] = j; }
  }
  const out: CaptionWord[][] = [];
  for (let i = n; i > 0; i = from[i]) out.unshift(words.slice(from[i], i));
  return out;
}

const EARLY = 0.04, LINGER = 0.3, HOLD = 0.55;
/** Everything the captions will show in this film, in order and without overlaps. */
export function captionTrack(film: Film, timing: TimingOf, lay = layout(film)): Chunk[] {
  const style = captionStyle.get(film.captions?.style ?? 'punch')!, out: Chunk[] = [], cuts: number[] = [];
  for (const cue of cues(film, timing, lay)) {
    const i = lay.placed.indexOf(cue.placed), next = lay.placed[i + 1], cut = next ? (cue.placed.end + next.start) / 2 : Infinity;
    const strong = strongWords(cue.placed.shot.line ?? ''), words = cue.timing.words.map((w, i) => ({ text: w.text, at: cue.at + w.at, end: cue.at + w.end, strong: !!strong[i] })).filter((w) => /[\p{L}\p{N}$€£%&@#]/u.test(w.text));
    for (const g of chunkWords(words, style.most, style.chars)) out.push({ words: g, start: Math.max(0, g[0].at - EARLY), end: g[g.length - 1].end + LINGER, index: out.length }), cuts.push(cut);
  }
  // Words stay until the next ones come, but never hang over into the next picture.
  for (let i = 0; i < out.length - 1; i++) { const gap = out[i + 1].start - out[i].words[out[i].words.length - 1].end; out[i].end = gap < HOLD ? out[i + 1].start : Math.min(out[i].end, out[i + 1].start); const said = out[i].words[out[i].words.length - 1].end; out[i].end = Math.min(out[i].end, Math.max(said, cuts[i])); }
  return out;
}
export function chunkAt(track: Chunk[], t: number): Chunk | null {
  let a = 0, b = track.length - 1;
  while (a <= b) { const m = (a + b) >> 1, c = track[m]; if (t < c.start) b = m - 1; else if (t >= c.end) a = m + 1; else return c; }
  return null;
}

const stamp = (t: number) => { const ms = Math.round(Math.max(0, t) * 1000), p = (v: number, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
/** A subtitle file for platforms that take one, in readable phrases whatever style is burned in. */
export function toSrt(film: Film, timing: TimingOf): string {
  return captionTrack({ ...film, captions: { ...CAPTIONS, style: 'quiet' } }, timing).map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.words.map((w) => w.text).join(' ')}\n`).join('\n');
}
