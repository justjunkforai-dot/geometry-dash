import { guessLang, isFiller, writeRule } from './voice/languages.ts';
import { EFFECTS } from './effects/catalog.ts';
import { ACTION } from './filming.ts';
import { formatById, type Format } from './formats.ts';
import { LOOKS } from './looks/catalog.ts';
import { LOCAL_MOVES } from './moves/catalog.ts';
import { plainLine, splitScript } from './narration.ts';
import { SCORES } from './sound/score.ts';
import type { Hook, Post, Story, StoryBrief, StoryLine } from './types.ts';

/** Camera moves that suit a voice: each goes somewhere, none fights the words, and neighbours differ. */
export const SPOKEN_MOVES = ['dolly-in', 'truck-right', 'arc-left', 'dolly-out', 'pedestal-up', 'arc-right', 'truck-left', 'slider-push', 'crane-up', 'creep'];
const MOVES = new Set(LOCAL_MOVES.map((m) => m.id)), FX = new Set(EFFECTS.map((e) => e.id)), LOOK = new Set(LOOKS.map((l) => l.id)), SONG = new Set(SCORES.map((s) => s.id));
/** Words in one line when no format says otherwise. */
const MOST = 13;
const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
const str = (v: unknown, most = 400) => (typeof v === 'string' ? v.replace(/\s*—\s*/g, ', ').trim().slice(0, most) : '');

/* ---- Reading a script without any help ---- */

const DULL = new Set('a an the and or but so if then than that this these those there here it its he him his she her they them their we us our you your i me my is are was were be been being am do does did done has have had having will would can could should may might must not no nor of in on at to from by for with without into onto over under about after before during until while as up down out off again once only just very more most much many some any each every all both few other another such own same too also still never ever always now when where why how what which who whom whose nobody everyone everybody something nothing anything someone one two three first last even back because through between against around like get got make made go goes went came come take took'.split(' '));
/** Plain search words from a spoken line, for when no writer supplied any. */
export function keywords(line: string, most = 3): string {
  const words = plainLine(line).replace(/['’]s\b/g, '').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !DULL.has(w.toLowerCase()) && !isFiller(w, guessLang(line)) && !/^\d+$/.test(w));
  // Names first, then the longest words: they say most about what could be in a picture.
  return [...new Set(words)].map((w, i) => ({ w, i, v: (i > 0 && /^\p{Lu}/u.test(w) ? 6 : 0) + Math.min(9, w.length) })).sort((a, b) => b.v - a.v).slice(0, most).sort((a, b) => a.i - b.i).map((x) => x.w).join(' ');
}
const stem = (w: string) => { const s = w.toLowerCase().replace(/(ies)$/, 'y').replace(/(?<=\w{3})(ings?|ers?|ed|es|s|e)$/, ''); return s; };
const stems = (text: string) => new Set(text.replace(/['’]s\b/g, '').split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 2 && !DULL.has(w.toLowerCase())).map(stem));
/** Gives every line the picture that shows what it talks about. Lines without one take turns with `rest`, and no picture comes twice in a row if that can be helped. */
export function matchPictures(lines: Pick<StoryLine, 'say' | 'search' | 'picture'>[], shelf: { source: string; words: string }[], rest: string[]): string[] {
  const known = shelf.map((p) => ({ source: p.source, words: stems(p.words) })), out: (string | null)[] = [], uses = new Map<string, number>(), use = (s: string) => { uses.set(s, (uses.get(s) ?? 0) + 1); return s; };
  for (const [i, l] of lines.entries()) {
    const says = stems(plainLine(l.say)), asks = stems(`${l.search} ${l.picture}`), best = known.filter((p) => p.source !== out[i - 1]).map((p) => ({ source: p.source, v: [...p.words].reduce((n, w) => n + (says.has(w) ? 2 : 0) + (asks.has(w) ? 1 : 0), 0) })).filter((p) => p.v > 0).sort((a, b) => b.v - (uses.get(b.source) ?? 0) * 0.5 - (a.v - (uses.get(a.source) ?? 0) * 0.5))[0];
    out.push(best ? use(best.source) : null);
  }
  return out.map((s, i) => { if (s) return s; const free = rest.filter((r) => r !== out[i - 1] && r !== out[i + 1]), from = free.length ? free : rest; return (out[i] = use([...from].sort((a, b) => (uses.get(a) ?? 0) - (uses.get(b) ?? 0))[0])); });
}
/** Puts stars around the word a line lands on: the last one that means something. */
export function stress(line: string): string {
  if (line.includes('*')) return line;
  const words = line.split(' '), lang = guessLang(line);
  for (let i = words.length - 1; i >= 0; i--) {
    const m = /^([("'“‘]*)([\p{L}\p{N}$£€][\p{L}\p{M}\p{N}'’,.:%-]*?)([.,!?;:…।)"'”’]*)$/u.exec(words[i]);
    if (m && m[2].length > 2 && !DULL.has(m[2].toLowerCase()) && !isFiller(m[2], lang)) { words[i] = `${m[1]}*${m[2]}*${m[3]}`; return words.join(' '); }
  }
  return line;
}
const UNIT = 'percent|%|miles?|feet|foot|inches|metres?|meters?|kilometres?|kilometers?|km|mph|years?|months?|weeks?|days?|nights?|hours?|minutes?|seconds?|degrees|people|men|women|soldiers|tons?|tonnes|pounds|kilos|times|million|billion|trillion|stars|galaxies|bodies';
/** The number a line is about, if it has one worth showing big: a time, a year or an amount with its unit. */
export function cardFor(line: string): string | null {
  const t = plainLine(line), time = /\b(\d{1,2}:\d{2})(\s?[ap]\.?m\b)?/i.exec(t); if (time) return `${time[1]}${time[2] ? ` ${time[2].replace(/[\s.]/g, '')}` : ''}`.toUpperCase();
  const amount = new RegExp(`\\b(\\d[\\d,.]*\\d|\\d)[\\s-]?(${UNIT})(?![\\p{L}])`, 'iu').exec(t); if (amount) { const c = `${amount[1]}${amount[2] === '%' ? '' : ' '}${amount[2]}`.toUpperCase(); if (c.length <= 16) return c; }
  return /\b(1[0-9]\d\d|20\d\d)\b(?!,)/.exec(t)?.[1] ?? null;
}

/** A script becomes a story by itself: one line per thought, moves that alternate, and search words, numbers and stress from the text. */
export function plainStory(text: string, format?: string): Story {
  const f = formatById.get(format ?? ''), moves = f?.moves ?? SPOKEN_MOVES, says = splitScript(text, f?.most ?? MOST), own = says.some((s) => s.includes('*')); let card: string | null = null, since = 9;
  const lines = says.map((s, i): StoryLine => {
    const c = cardFor(s), show: string | null = c && c !== card && since > 1 ? c : null; since = show ? 0 : since + 1; if (show) card = show;
    return { say: own || i % 2 ? s : stress(s), picture: plainLine(s), search: keywords(s), move: moves[i % moves.length], effect: f && i % f.every === 1 ? f.effects[Math.floor(i / f.every) % f.effects.length] : null, card: show };
  });
  return { title: plainLine(lines[0]?.say ?? 'Untitled').replace(/[.!?…]+$/g, '').slice(0, 70), lines, look: f?.kit.look && f.kit.look !== 'auto' ? f.kit.look : 'none', music: f?.kit.music && f.kit.music !== 'auto' ? f.kit.music : 'drift', post: plainPost(says) };
}
/** Something honest to start from when nobody writes the post text. */
export function plainPost(says: string[]): Post {
  const lines = says.map(plainLine), seen = new Map<string, number>();
  for (const l of lines) for (const w of keywords(l, 4).toLowerCase().split(' ')) if (w.length > 3) seen.set(w, (seen.get(w) ?? 0) + 1);
  const tags = [...seen].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 7).map(([w]) => w);
  return { titles: [lines[0]?.slice(0, 90) ?? ''].filter(Boolean), description: lines.slice(0, 2).join(' '), tags };
}

/* ---- Asking someone to write ---- */

const RULES = `You write short narrated videos for Instagram, TikTok and YouTube Shorts that people watch to the end and send to a friend. Write like a person talking, never like an article.
The first line is the hook: it works within one second and opens a question the viewer needs answered. One idea per line. Concrete names, numbers and things you can touch. Something turns in the middle. The last line lands hard, or leads straight back into the first so the video loops.
Never write "did you know", "in this video", "let's dive in", "buckle up", "little did they know" or "the truth will shock you". No emoji, no em dashes, no headings, no stage directions.
Unless the format asks for an invented story, only state facts you are sure are true, and leave out what you are not sure of.
Put *stars* around the single word a line lands on, in about one line in three.
"card" is one to three big words on screen as the line starts, at most 16 characters: a number, a time, a year, a place. Use null on most lines.
"picture" describes one real scene to show during the line: something near, a subject and something far away, with the same style, light and cast throughout. Never text in the picture and never a recognisable real person. "search" is two to four plain English words that find such a picture in a photo library: things, not ideas.
Moves must differ between neighbours. Most lines have no effect.`;
const list = (l: { id: string; label: string; hint: string }[], short: boolean) => l.map((m) => (short ? m.id : `${m.id}: ${m.hint}`)).join(short ? ', ' : '\n');
const SHAPE = (hooks: boolean, filmed = false) => `{"title":string,"look":id,"music":id,"lines":[{"say":string,"card":string or null,"picture":string,${filmed ? '"action":string,' : ''}"search":string,"move":id,"effect":id or null}],"post":{"titles":[3 strings under 70 characters],"description":string,"tags":[5 to 10 strings without #]}${hooks ? ',"hooks":[{"say":string,"card":string or null}]' : ''}}`;
export const wordsFor = (seconds: number) => Math.round(seconds * 2.5);

function task(b: StoryBrief, f?: Format): string {
  const length = b.verbatim ? 'Use the person\'s own words exactly as written. Do not add, drop or change a word; you may only put stars around words. Divide them into lines and describe a picture for each.' : `Write about ${wordsFor(b.seconds)} spoken words in total, in ${Math.round(wordsFor(b.seconds) / ((f?.most ?? MOST) * 0.72))} to ${Math.round(wordsFor(b.seconds) / ((f?.most ?? MOST) * 0.55))} lines.`;
  return `${f ? `The format is "${f.label}": ${f.hint}. Its rules win over the general ones:\n${f.write}\n` : ''}No line is longer than ${f?.most ?? MOST} words. ${length}`;
}
/** The full instructions for one video, or for several at once. `small` leaves out what a small model would trip over. */
export function storyPrompt(briefs: StoryBrief[], small = false): { system: string; prompt: string } {
  const f = formatById.get(briefs[0].format ?? ''), moves = f ? LOCAL_MOVES.filter((m) => f.moves.includes(m.id)) : small ? LOCAL_MOVES.filter((m) => SPOKEN_MOVES.includes(m.id)) : LOCAL_MOVES, effects = f ? EFFECTS.filter((e) => f.effects.includes(e.id)) : small ? [] : EFFECTS, many = briefs.length > 1, b = briefs[0], more = small ? 1 : b.openings ?? 1;
  return {
    system: RULES,
    prompt: [
      task(b, f), writeRule(b.language, b.verbatim ? '"title", "card" and everything in "post"' : '"title", every "say", every "card" and everything in "post"', ` "picture"${b.filmed ? ', "action"' : ''} and "search" stay in English.`),
      wantHooks(more), b.filmed ? ACTION : '',
      many ? `Write ${briefs.length} separate videos, one for each subject below, in the same order. Every one follows all the rules and has the full length.` : '',
      `Answer with JSON only, without any text around it: ${many ? `{"videos":[${SHAPE(more > 1, b.filmed)}, ...]}` : SHAPE(more > 1, b.filmed)}`,
      `Moves:\n${list(moves, small)}`, effects.length ? `Effects, on about one line in ${f?.every ?? 5}:\n${list(effects, small)}` : 'Use null for every effect.',
      `Looks:\n${list(LOOKS, small)}`, `Music:\n${list(SCORES, small)}`,
      b.channel ? `The channel, in its owner's words:\n${b.channel}` : '',
      b.verbatim ? `The script:\n${b.topic}` : many ? `The subjects:\n${briefs.map((x, i) => `${i + 1}. ${x.topic}`).join('\n')}` : `The subject:\n${b.topic}`,
    ].filter(Boolean).join('\n\n'),
  };
}
export const ideasPrompt = (channel: string, n: number, avoid: string[], format?: string, plain = false, language?: string) => { const f = formatById.get(format ?? ''); return `You plan a channel of short narrated videos. Suggest ${n} videos, each about one specific, surprising thing that people would send to a friend, not about a broad subject.${f ? `\nThe format is "${f.label}": ${f.hint}. Examples of the tone: ${f.ideas.join('; ')}.` : ''} No emoji, no em dashes.${language ? ` ${writeRule(language, 'every title and hook')}` : ''}\n${plain ? `Answer with the ${n} topics only, one per line, without numbers.` : '"hook" is the first sentence of the video.\nAnswer with JSON only: {"ideas":[{"title":string,"hook":string}]}'}\n\nThe channel:\n${channel}\n\nAlready made, do not repeat:\n${avoid.slice(0, 100).join('\n') || 'nothing yet'}`; };
export const postPrompt = (script: string, channel?: string) => `Write the text that goes with this short video, in the language of the script. Plain and specific, no hype, no emoji, no em dashes.\nAnswer with JSON only: {"titles":[3 strings under 70 characters],"description":string of two or three sentences,"tags":[5 to 10 strings without #]}\n${channel ? `\nThe channel:\n${channel}\n` : ''}\nThe script:\n${script}`;

const WAYS = 'put the viewer in the middle of it; say the strangest thing first; claim what sounds wrong but is true; begin at the end without giving it away';
const wantHooks = (n: number) => (n > 1 ? `Also write ${n - 1} other first ${n === 2 ? 'line' : 'lines'} in "hooks". Each could stand in for the first line while everything after it stays word for word, so it leads straight into the second line. Every one finds another way in: ${WAYS}.` : '');
/** Asks for other first lines of a script that is finished. */
export const hooksPrompt = (says: string[], n: number, format?: string, plain = false) => `Below is the script of a short narrated video, one line per picture. Write ${n} other first ${n === 1 ? 'line' : 'lines'}, to find out which one keeps people watching.
Each replaces line 1 while everything after it stays word for word, so it must lead straight into line 2. Each works within one second and opens a question the viewer needs answered, in at most ${formatById.get(format ?? '')?.most ?? MOST} words, in the language of the script. Every one finds another way in: ${WAYS}.
Say nothing that the script does not support. Write like a person talking. Never "did you know", "in this video", "imagine" or "wait for it". No emoji, no em dashes. Put *stars* around the one word the line lands on.
${plain ? `Answer with the ${n === 1 ? 'line' : `${n} lines`} only, one per line, without numbers.` : '"card" is one to three big words on screen with the line, at most 16 characters, such as a number, a time or a place, or null.\nAnswer with JSON only: {"hooks":[{"say":string,"card":string or null}]}'}

The script:
${says.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;

const text = { type: 'string' }, maybe = (ids: string[]) => ({ anyOf: [{ type: 'string', enum: ids }, { type: 'null' }] });
export function storySchema(format?: string, filmed = false): object {
  const f = formatById.get(format ?? ''), post = { type: 'object', properties: { titles: { type: 'array', items: text }, description: text, tags: { type: 'array', items: text } }, required: ['titles', 'description', 'tags'], additionalProperties: false };
  const line = { type: 'object', properties: { say: text, card: { anyOf: [text, { type: 'null' }] }, picture: text, ...(filmed ? { action: text } : {}), search: text, move: { type: 'string', enum: f?.moves ?? SPOKEN_MOVES }, effect: f ? maybe(f.effects) : { type: 'null' } }, required: ['say', 'card', 'picture', ...(filmed ? ['action'] : []), 'search', 'move', 'effect'], additionalProperties: false };
  return { type: 'object', properties: { title: text, look: { type: 'string', enum: [...LOOK] }, music: { type: 'string', enum: [...SONG] }, lines: { type: 'array', items: line }, post }, required: ['title', 'look', 'music', 'lines', 'post'], additionalProperties: false };
}
export const IDEAS_SCHEMA = { type: 'object', properties: { ideas: { type: 'array', items: { type: 'object', properties: { title: text, hook: text }, required: ['title', 'hook'], additionalProperties: false } } }, required: ['ideas'], additionalProperties: false };

export const HOOKS_SCHEMA = { type: 'object', properties: { hooks: { type: 'array', items: { type: 'object', properties: { say: text, card: { anyOf: [text, { type: 'null' }] } }, required: ['say', 'card'], additionalProperties: false } } }, required: ['hooks'], additionalProperties: false };

/* ---- Reading an answer ---- */

/** Other first lines from a writer, or from text with one on each line. */
export function readHooks(raw: unknown): Hook[] {
  const all = typeof raw === 'string' ? raw.split('\n').map((t) => ({ say: t.replace(/^\s*(?:[-*\u2022]\s|\d+[.)]\s|[A-F][.):]\s)\s*/, '') })) : (Array.isArray(raw) ? raw : Array.isArray((raw as { hooks?: unknown })?.hooks) ? (raw as { hooks: unknown[] }).hooks : []) as unknown[];
  return all.map((h): Hook => {
    const o = (typeof h === 'string' ? { say: h } : h ?? {}) as Partial<Hook>, say = str(o.say, 300).replace(/^["“](.*)["”]$/, '$1').replace(/\s+/g, ' '), card = str(o.card, 40).replace(/\*/g, '').toUpperCase();
    return { say: say && stress(say), card: card && card.length <= 18 && !/^(NULL|NONE)$/.test(card) ? card : cardFor(say) };
  }).filter((h) => plainLine(h.say)).slice(0, 12);
}

/** Finds the JSON in whatever a chat assistant answered: fenced, introduced, followed by a goodbye, with typographic quotes or stray commas. */
export function looseJson(answer: string): unknown {
  const from = answer.search(/[{[]/); if (from < 0) throw new Error('There is no plan in this answer. Copy the whole answer, including the curly brackets.');
  const close = (t: string): string | null => { let depth = 0, quoted = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') { if (--depth === 0) return t.slice(0, i + 1); } } return null; };
  const raw = answer.slice(from), straight = raw.replace(/[“”„]/g, '"');
  for (const t of [raw, straight]) { const whole = close(t); if (!whole) continue; for (const fix of [whole, whole.replace(/,\s*([}\]])/g, '$1'), whole.replace(/,\s*([}\]])/g, '$1').replace(/[\r\n\t]+/g, ' ')]) try { return JSON.parse(fix); } catch { /* the next repair may do it */ } }
  throw new Error(close(raw) || close(straight) ? 'The answer is damaged somewhere. Ask the chat for "valid JSON only", then copy it again.' : 'The answer stops in the middle. Ask the chat to send the whole plan again, then copy all of it.');
}

/** Turns an answer into a story the app can film, repairing what can be repaired. */
export function readStory(raw: unknown, brief: StoryBrief): Story {
  const r = (raw ?? {}) as Partial<Story>, f = formatById.get(brief.format ?? ''), most = f?.most ?? MOST, pool = f?.moves ?? SPOKEN_MOVES, lines: StoryLine[] = []; let last = '', card = '';
  for (const l of (Array.isArray(r.lines) ? r.lines : []).slice(0, 90)) {
    const say = str(l?.say, 600).replace(/^["“](.*)["”]$/, '$1'); if (!plainLine(say)) continue;
    // A line that runs long is cut where it breathes, and each part gets its own picture.
    const parts = brief.verbatim || count(say) <= most + 3 ? [say] : splitScript(say, most);
    parts.forEach((part, k) => {
      let move = !k && MOVES.has(l?.move) ? l.move : pool[lines.length % pool.length]; if (move === last) move = pool.find((m) => m !== last)!; last = move;
      const c = str(l?.card, 40).replace(/\*/g, '').toUpperCase(), show = !k && c && c.length <= 18 && c !== card && !/^(NULL|NONE)$/.test(c) ? c : null; if (show) card = show;
      lines.push({ say: part, picture: str(l?.picture, 1200) || plainLine(part), ...(brief.filmed && str(l?.action, 800) ? { action: str(l?.action, 800) } : null), search: str(l?.search, 80) || keywords(part), move, effect: !k && l?.effect && FX.has(l.effect) ? l.effect : null, card: show });
    });
  }
  if (!lines.length) throw new Error('There is no script in this answer. Say a little more about the video and try again.');
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (brief.verbatim && bare(lines.map((l) => l.say).join('')) !== bare(brief.topic)) return plainStory(brief.topic, brief.format);
  return { title: plainLine(str(r.title, 90)) || plainLine(lines[0].say), lines, ...(Array.isArray(r.hooks) ? { hooks: readHooks(r.hooks) } : null), look: LOOK.has(r.look ?? '') ? r.look! : 'none', music: SONG.has(r.music ?? '') ? r.music! : f?.kit.music ?? 'drift', post: readPost(r.post, lines.map((l) => l.say)) };
}
export function readPost(raw: unknown, says: string[] = []): Post {
  const p = (raw ?? {}) as Partial<Post>, texts = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean) : []), own = plainPost(says);
  const titles = texts(p.titles), tags = texts(p.tags).map((t) => t.replace(/^#+/, ''));
  return { titles: titles.length ? titles : own.titles, description: str(p.description, 1500) || own.description, tags: tags.length ? tags : own.tags };
}
/** Reads what was pasted back from a chat: one plan, several, or simply a script. */
export function readAnswer(answer: string, briefs: StoryBrief[]): Story[] {
  if (!/[{[]\s*"|[{[]\s*[“{]/.test(answer)) { const texts = answer.trim().split(/\n\s*\n/).filter((t) => splitScript(t).length); return briefs.length > 1 && texts.length >= briefs.length ? texts.map((t) => plainStory(t, briefs[0].format)) : [plainStory(answer, briefs[0].format)]; }
  const raw = looseJson(answer), all = Array.isArray(raw) ? raw : Array.isArray((raw as { videos?: unknown })?.videos) ? (raw as { videos: unknown[] }).videos : [raw];
  return all.map((r, i) => readStory(r, briefs[Math.min(i, briefs.length - 1)]));
}
