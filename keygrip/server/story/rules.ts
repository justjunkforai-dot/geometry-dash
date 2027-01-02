/** What a story has to look like, whoever wrote it: what code can clean it cleans, and what only a rewrite can fix it names. */
import { EFFECTS } from '../../src/engine/effects/catalog.ts';
import { formatById, type Format } from '../../src/engine/formats.ts';
import { MOVES } from '../../src/engine/moves/catalog.ts';
import type { Post, Story, StoryBrief, StoryLine } from '../../src/engine/types.ts';
import { clean } from '../claude.ts';
import { Problem } from '../problem.ts';

export const WORDS_A_SECOND = 2.5;
const CAMERA = MOVES.filter((move) => move.pose);
/** Steady moves that suit almost any line. They stand in where a move is missing or repeated. */
const CALM = ['dolly-in', 'truck-right', 'pedestal-up', 'arc-left', 'slow-zoom', 'truck-left', 'dolly-out', 'creep'];

export interface Rules {
  format: Format | undefined;
  /** Most words in a line, and how many lines are about right. */
  most: number; lines: number; words: number;
  moves: typeof CAMERA; effects: typeof EFFECTS;
  /** One effect in this many lines at most. */
  every: number;
  cards: boolean;
}
/** The rules of a brief. A format brings its own pace, moves and effects. */
export function rulesFor({ format: id, seconds }: Pick<StoryBrief, 'format' | 'seconds'>): Rules {
  const format = id ? formatById.get(id) : undefined;
  if (id && !format) throw new Problem(400, `There is no kind of video called "${id}".`);
  const most = format?.most ?? 12, words = Math.round(seconds * WORDS_A_SECOND);
  // A new picture every two to three seconds, unless the lines are shorter than that anyway.
  const lines = Math.max(1, Math.round(words / Math.min(7.5, most * 0.75)));
  const only = <T extends { id: string }>(all: T[], ids: string[] | undefined) => { const some = all.filter((item) => ids?.includes(item.id)); return some.length ? some : all; };
  return { format, most, words, lines, moves: only(CAMERA, format?.moves), effects: only(EFFECTS, format?.effects), every: format?.every ?? 4, cards: format?.kit.cards !== false };
}

/* ---- Cleaning ---- */

const emojiless = (text: string) => text.replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\u200d\ufe0f\u20e3]/gu, (mark) => (/[\u00a9\u00ae\u2122]/.test(mark) ? mark : ''));
const plain = (text: string) => text.replaceAll('*', '');
export const tidyLine = (text: string) => clean(emojiless(text)).replace(/\s+([,.;:!?])/g, '$1').replace(/,\s*,/g, ',').replace(/^[,\s]+/, '');
export const wordsOf = (text: string) => text.trim().split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
/** What a word is once capitals, accents in other encodings, stars and punctuation are set aside. */
export const bare = (word: string) => word.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** Splits "again." into what comes before the word, the word and what follows it, so that a star hugs the word alone. */
const around = (text: string) => /^([^\p{L}\p{N}$\u00a3\u20ac#]*)([\s\S]*?)([^\p{L}\p{N}%\u00b0]*)$/u.exec(text)!.slice(1);
/** Keeps one stressed place of up to three words in a line, and drops every other star. */
export function oneStar(text: string): string {
  let found = false;
  const marked = text.replace(/\*+/g, '*').replace(/\*([^*]+)\*/g, (_, inner: string) => {
    const [before, word, after] = around(inner.trim());
    if (found || !word || wordsOf(word).length > 3) return inner;
    found = true;
    return `${before}\u0001${word}\u0001${after}`;
  });
  return plain(marked).replaceAll('\u0001', '*').replace(/\s+/g, ' ').trim();
}

/** Text for a stamp on the picture. Anything longer than a stamp is dropped, because cutting it would change what it says. */
function cardText(card: string | null | undefined): string | null {
  const text = plain(emojiless(card ?? '')).replace(/\s+/g, ' ').replace(/^["'\s]+|["'.,\s]+$/g, '').trim();
  return text && text.length <= 16 && wordsOf(text).length <= 3 && !/^(null|none|n\/a|card)$/i.test(text) ? text : null;
}

export function tidyPost({ titles, description, tags }: Post): Post {
  const seen = new Set<string>();
  return {
    titles: [...new Set(titles.map((title) => plain(tidyLine(title)).replace(/^["']|["']$/g, '')))].filter((title) => title && title.length < 70).slice(0, 3),
    description: plain(emojiless(description)).replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '').split(/\n+/).map(clean).filter(Boolean).join('\n\n'),
    tags: tags.flatMap((tag) => tag.split(/[,#]/)).map((tag) => plain(clean(emojiless(tag)))).filter((tag) => tag && tag.length <= 40 && !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase())).slice(0, 10),
  };
}
export const postFaults = (post: Post): string[] => [
  post.titles.length < 3 ? 'Three titles are needed, each under 70 characters.' : '',
  post.tags.length < 5 ? 'Between 5 and 10 different tags are needed.' : '',
  post.description ? '' : 'The description is empty.',
].filter(Boolean);

export const searchWords = (text: string) => wordsOf(text.replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ')).slice(0, 4).join(' ').toLowerCase();

export interface RawLine { say: string; picture: string; search: string; move: string; effect: string | null; card: string | null; action?: string }

/** Applies every rule that code can enforce without spoiling the writing. Returns null when a script that must not change was changed. */
export function tidyLines(raw: RawLine[], brief: StoryBrief, rules: Rules): StoryLine[] | null {
  const say = brief.verbatim ? ownWords(brief.topic, raw.map((line) => line.say)) : raw.map((line) => oneStar(tidyLine(line.say)));
  if (!say) return null;
  const lines = raw.map((line, i): StoryLine => ({
    say: say[i], picture: plain(tidyLine(line.picture)), ...(line.action?.trim() ? { action: plain(tidyLine(line.action)) } : null), search: searchWords(line.search), move: line.move, effect: line.effect, card: rules.cards ? cardText(line.card) : null,
  })).filter((line) => line.say);

  let shown = '';
  const moves = rules.moves.map((move) => move.id), calm = CALM.filter((id) => moves.includes(id)), spare = calm.length > 1 ? calm : moves;
  lines.forEach((line, i) => {
    if (line.card && line.card.toLowerCase() === shown) line.card = null; else if (line.card) shown = line.card.toLowerCase();
    const before = lines[i - 1]?.move, after = lines[i + 1]?.move;
    if (!moves.includes(line.move) || line.move === before) line.move = [...spare.slice(i % spare.length), ...spare].find((id) => id !== before && id !== after) ?? moves[0];
  });
  // Stars on every line would be stars on none. Lines next to one that has a star lose theirs first.
  const starred = () => lines.filter((line) => line.say.includes('*')).length, limit = Math.ceil(lines.length * 0.45);
  if (!brief.verbatim || !brief.topic.includes('*')) for (let i = 1; i < lines.length && starred() > limit; i++) if (lines[i - 1].say.includes('*')) lines[i].say = plain(lines[i].say);
  let effects = Math.max(1, Math.round(lines.length / rules.every));
  for (const line of lines) if (line.effect && (!rules.effects.some((effect) => effect.id === line.effect) || effects-- <= 0)) line.effect = null;
  return lines;
}

/* ---- Judging ---- */

const WORN = /did you know|in this video|buckle up|let['\u2019]s dive|dive in(?:to)? (?:the|this)|stay tuned|without further ado|like and subscribe|smash that/i;

/** What is wrong with the words, in sentences a writer can act on. */
export function scriptFaults(say: string[], { most, words, lines }: Rules): string[] {
  const faults: string[] = [], lengths = say.map((line) => wordsOf(line).length), total = lengths.reduce((a, b) => a + b, 0);
  if (Math.abs(total - words) > words * 0.25) faults.push(`The script has ${total} words and needs about ${words}. ${total > words ? 'Cut the weakest lines.' : `Write more lines, about ${lines} in all.`}`);
  say.forEach((line, i) => {
    const phrase = WORN.exec(line)?.[0];
    if (phrase) faults.push(`Line ${i + 1} uses the worn phrase "${phrase}".`);
    if (lengths[i] > most + 2) faults.push(`Line ${i + 1} has ${lengths[i]} words. Keep it to ${most}, or split it.`);
  });
  const same = say.findIndex((line, i) => say.slice(0, i).some((other) => bare(other) === bare(line)));
  if (same > 0) faults.push(`Line ${same + 1} repeats an earlier line.`);
  return faults;
}

export function pictureFaults(lines: StoryLine[]): string[] {
  const faults: string[] = [], seen = new Map<string, number>();
  lines.forEach(({ picture, search }, i) => {
    const key = bare(picture), same = seen.get(key);
    if (same !== undefined) faults.push(`Lines ${same + 1} and ${i + 1} have the same picture.`);
    seen.set(key, i);
    if (wordsOf(picture).length < 10) faults.push(`The picture of line ${i + 1} is too thin: add foreground, subject, background and light.`);
    if (!search) faults.push(`Line ${i + 1} has no search words.`);
  });
  return faults;
}

export const storyFaults = ({ lines, post }: Story, { verbatim }: StoryBrief, rules: Rules): string[] =>
  [...(verbatim ? [] : scriptFaults(lines.map((line) => line.say), rules)), ...pictureFaults(lines), ...postFaults(post)];

/* ---- The user's own words ---- */

/**
 * Puts the user's own words back into the lines, with the stars where the writer set them. Returns null when the lines say something
 * else, so that cutting the script at their ends would leave pictures next to the wrong words.
 */
export function ownWords(script: string, lines: string[]): string[] | null {
  // A dash or a quote that stands alone belongs to the word before it.
  const own: string[] = [];
  let lead = '';
  for (const token of script.trim().split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) { own.push(lead + token); lead = ''; } else if (own.length) own[own.length - 1] += ` ${token}`; else lead += `${token} `;
  }
  const stars = !script.includes('*');
  const said = lines.flatMap((line, at) => {
    let on = false;
    return wordsOf(oneStar(line)).map((word) => {
      const opens = word.indexOf('*') >= 0 && !on, twice = word.indexOf('*') !== word.lastIndexOf('*'), star = on || opens;
      on = word.includes('*') ? opens && !twice : on;
      return { word: bare(word), at, star: star && stars };
    });
  });
  const mine = own.map(bare), rows = mine.length + 1, columns = said.length + 1;
  if (!mine.length || !said.length || columns > rows * 2) return null;

  // The longest run of words both have in common, in order, tells which line each of the user's words went to.
  const common = new Uint16Array(rows * columns);
  for (let i = mine.length - 1; i >= 0; i--) for (let j = said.length - 1; j >= 0; j--) {
    common[i * columns + j] = mine[i] === said[j].word ? common[(i + 1) * columns + j + 1] + 1 : Math.max(common[(i + 1) * columns + j], common[i * columns + j + 1]);
  }
  if (common[0] < 0.9 * Math.max(mine.length, said.length)) return null;
  const parts: string[][] = lines.map(() => []);
  let line = 0;
  for (let i = 0, j = 0; i < mine.length; i++) {
    while (j < said.length && mine[i] !== said[j].word && common[i * columns + j + 1] >= common[(i + 1) * columns + j]) j++;
    let star = false;
    if (j < said.length && mine[i] === said[j].word) ({ at: line, star } = said[j++]);
    const [before, word, after] = around(own[i]);
    parts[line].push(star ? `${before}*${word}*${after}` : own[i]);
  }
  // Two starred words in a row are one place to land on.
  return parts.map((words) => words.join(' ').replace(/\* \*/g, ' '));
}
