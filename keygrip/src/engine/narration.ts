import type { Film, Shot, SpokenWord } from './types.ts';
import { layout, type Placed } from './film.ts';
import { guess, wordsOf } from './voice/text.ts';

/** How a spoken line sits in its shot: a breath before it, a little rest after it. */
export const LEAD = 0.1, REST = 0.2;
export interface Timing { duration: number; words: SpokenWord[] }
export type TimingOf = (shot: Shot) => Timing | null;

/** `*word*` in a line is emphasis for the captions. It is never read aloud. */
export const plainLine = (line: string) => line.replace(/\*([^*\s][^*]*)\*/g, '$1').replace(/\s+/g, ' ').trim();
/** Which words of the plain line are emphasised. */
export function strongWords(line: string): boolean[] {
  const out: boolean[] = []; let on = false;
  for (const w of wordsOf(line)) { const open = /(^|[^\w*])\*\S/.test(w) || w.startsWith('*'), shut = /\S\*[^\w*]*$/.test(w); if (open) on = true; out.push(on); if (shut) on = false; }
  return out;
}

/** Word times for a line nobody has spoken yet, so captions and lengths are right from the first moment. */
export function estimate(text: string, speed = 1): Timing {
  const words = wordsOf(text); if (!words.length) return { duration: 0, words: [] };
  const weight = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1.6), pause = words.map((w, i): number => (i === words.length - 1 ? 0 : /[.!?…।]["')]*$/.test(w) ? 5 : /[,;:]["')]*$/.test(w) ? 2.5 : 0));
  const total = weight.reduce((a, b) => a + b, 0) + pause.reduce((a, b) => a + b, 0), duration = guess(text, speed), k = duration / total; let at = 0;
  return { duration, words: words.map((t, i) => { const w = { text: t, at, end: at + weight[i] * k }; at = w.end + pause[i] * k; return w; }) };
}

const planned = (film: Pick<Film, 'joins' | 'shots'>, i: number) => { const j = i >= 0 && i < film.shots.length - 1 ? film.joins[film.shots[i].id] : undefined; return j && j.kind !== 'cut' ? j.duration : 0; };
/** The shortest each shot can be and still let its line finish before the next one starts. 0 for shots without a line. */
export function leastLengths(film: Pick<Film, 'joins' | 'shots'>, timing: TimingOf): number[] {
  return film.shots.map((s, i) => { const t = timing(s); return t && t.duration ? Math.round((LEAD + planned(film, i - 1) / 2 + t.duration + REST + planned(film, i) / 2) * 1000) / 1000 : 0; });
}
/** Gives every narrated shot the length of its line plus whatever pause the person added. */
export function settleLengths(film: Film, timing: TimingOf, available: (shot: Shot) => number = () => Infinity): Film {
  const least = leastLengths(film, timing); let changed = false;
  const shots = film.shots.map((s, i) => {
    if (!least[i]) return s;
    const duration = Math.round((least[i] + (s.pause ?? 0)) * 1000) / 1000, clip = s.clip && { ...s.clip, length: Math.max(0.3, Math.min(duration, available(s) - s.clip.start)) };
    if (Math.abs(s.duration - duration) < 0.002 && (!clip || Math.abs(clip.length - s.clip!.length) < 0.002)) return s;
    changed = true; return { ...s, duration, ...(clip ? { clip } : null) };
  });
  return changed ? { ...film, shots } : film;
}

export interface Cue { placed: Placed; at: number; timing: Timing }
/** When each line starts in the film. */
export function cues(film: Film, timing: TimingOf, lay = layout(film)): Cue[] {
  const out: Cue[] = [];
  for (const p of lay.placed) { const t = timing(p.shot); if (t && t.words.length) out.push({ placed: p, at: p.start + LEAD + (lay.placed[p.index - 1]?.overlap ?? 0) / 2, timing: t }); }
  return out;
}

/** Splits a script into lines of a length that suits one picture each: whole sentences when they are short, clauses when not. */
export function splitScript(text: string, most = 17): string[] {
  const out: string[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n+/)) {
    const line = block.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    const sentences = line.match(/(?:\b(?:[A-Z]|Mr|Mrs|Ms|Dr|St|vs|No|Prof|etc|e\.g|i\.e)\.|\d\.\d|[^.!?…।])+(?:[.!?…।]+["'”’)]*|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [line];
    for (const s of sentences) out.push(...clauses(wordsOf(s), most));
  }
  // A stray word or two belongs to the sentence before it.
  return out.reduce<string[]>((a, s) => { const last = a[a.length - 1]; if (last && wordsOf(s).length < 3 && wordsOf(last).length + wordsOf(s).length <= most && !/[.!?…।]["'”’)]*$/.test(last)) a[a.length - 1] = `${last} ${s}`; else a.push(s); return a; }, []);
}
function clauses(words: string[], most: number): string[] {
  if (words.length <= most) return [words.join(' ')];
  // Cut once, where it hurts least, as near the middle as the sentence allows.
  let best = Math.round(words.length / 2), cost = Infinity;
  for (let i = 3; i <= words.length - 3; i++) {
    const before = words[i - 1], after = words[i].toLowerCase(), c = Math.abs(i - words.length / 2) / words.length + (/[;:,–—]["'”’)]*$/.test(before) ? 0 : /^(and|but|because|so|which|who|when|while|until|then|where|after|before|if|or|that|as)$/.test(after) ? 0.18 : 0.6);
    if (c < cost) { cost = c; best = i; }
  }
  return [...clauses(words.slice(0, best), most), ...clauses(words.slice(best), most)];
}
