import { CAPTIONS, restingHeight } from '../engine/captions.ts';
import { effectById, EFFECTS } from '../engine/effects/catalog.ts';
import { newFilm } from '../engine/film.ts';
import { lookById, LOOKS } from '../engine/looks/catalog.ts';
import { LOCAL_MOVES, moveById } from '../engine/moves/catalog.ts';
import { splitScript } from '../engine/narration.ts';
import { SCORES } from '../engine/sound/score.ts';
import { ASPECTS, type Asset, type Film, type Idea, type Job, type JoinKind, type Kit, type ModelDetail, type ModelSummary, type Post, type Shot, type StockPicture, type Story, type StoryBrief, type StoryLine } from '../engine/types.ts';
import { claudeHere } from './host.ts';
import { NARRATION, settled } from './play/voice.ts';
import { withMove } from './state/film.ts';
import { api, assetOf, useLibrary } from './state/library.ts';
import { SAMPLES } from './state/samples.ts';
import { SPOKEN_MOVES } from './state/script.ts';
import { shotFrom } from './ui/Pictures.tsx';
import { useDraft } from './views/draft.ts';

export const KIT: Kit = { narration: NARRATION, captions: CAPTIONS, shape: '9:16', music: 'auto', musicVolume: 0.5, look: 'auto', cuts: 'hard', seconds: 45, pictures: 'stock' };

/* ---- Writing ---- */

const DULL = new Set('a an the and or but so if then than that this these those there here it its he him his she her they them their we us our you your i me my is are was were be been being am do does did done has have had having will would can could should may might must not no nor of in on at to from by for with without into onto over under about after before during until while as up down out off again once only just very more most much many some any each every all both few other another such own same too also still never ever always now when where why how what which who whom whose nobody everyone everybody something nothing anything someone one two three first last even back because through between against around'.split(' '));
/** Plain search words from a spoken line, for when no writer supplied any. */
export function keywords(line: string, most = 3): string {
  const words = line.replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !DULL.has(w.toLowerCase()) && !/^\d+$/.test(w));
  // Names first, then the longest words: they say most about what could be in a picture.
  return [...new Set(words)].map((w, i) => ({ w, i, v: (i > 0 && /^\p{Lu}/u.test(w) ? 6 : 0) + Math.min(9, w.length) })).sort((a, b) => b.v - a.v).slice(0, most).sort((a, b) => a.i - b.i).map((x) => x.w).join(' ');
}

/** A script becomes a story without any help: one line per thought, moves that alternate, and search words from the text. */
export function plainStory(text: string): Story {
  const lines = splitScript(text).map((say, i): StoryLine => ({ say, picture: say, search: keywords(say), move: SPOKEN_MOVES[i % SPOKEN_MOVES.length], effect: null }));
  return { title: (lines[0]?.say ?? 'Untitled').replace(/[*.!?…]+/g, '').slice(0, 60), lines, look: 'none', music: 'drift', post: { titles: [], description: '', tags: [] } };
}

const BRIEF = `You write short narrated videos that people watch to the end. Write like a person talking, not like an article.
The first line is the hook: under two seconds of reading, it opens a real question or a contradiction. One idea per line, 6 to 16 words, spoken rhythm, concrete names and numbers. Something turns in the middle. The last line lands, or leads back into the first. Never write "did you know", "in this video", "let's dive in" or "buckle up". No emoji, no em dashes, no headings. Only state facts you are sure are true; leave the rest out.
For every line describe one picture to show while it is said: a distinct, concrete scene with something near, a subject, and something far away, in the same style throughout. Never text in the picture, never a recognisable real person. "search" is two to four plain words that find such a picture in a photo library.
Camera moves must differ between neighbours. Most lines need no effect; use one on at most one line in four.`;
const list = (l: { id: string; label: string; hint: string }[]) => l.map((m) => `${m.id}: ${m.hint}`).join('\n');
const str = (v: unknown, most = 400) => (typeof v === 'string' ? v.trim().slice(0, most) : '');

function check(raw: unknown, brief: StoryBrief): Story {
  const r = (raw ?? {}) as Partial<Story>; let last = '';
  const lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, 80).map((l, i): StoryLine => {
    let move = moveById.get(l?.move)?.pose ? l.move : SPOKEN_MOVES[i % SPOKEN_MOVES.length]; if (move === last) move = SPOKEN_MOVES.find((m) => m !== last)!; last = move;
    return { say: str(l?.say), picture: str(l?.picture, 1200), search: str(l?.search, 80), move, effect: l?.effect && effectById.has(l.effect) ? l.effect : null };
  }).filter((l) => l.say);
  if (!lines.length) throw new Error('Claude did not return a script. Say a little more about the video and try again.');
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (brief.verbatim && bare(lines.map((l) => l.say).join('')) !== bare(brief.topic)) return plainStory(brief.topic);
  const p = (r.post ?? {}) as Partial<Post>, texts = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean) : []);
  return { title: str(r.title, 90) || lines[0].say, lines, look: lookById.has(r.look ?? '') ? r.look! : 'none', music: SCORES.some((s) => s.id === r.music) ? r.music! : 'drift', post: { titles: texts(p.titles), description: str(p.description, 1500), tags: texts(p.tags).map((t) => t.replace(/^#/, '')) } };
}
const SHAPE = '{"title":string,"look":id,"music":id,"lines":[{"say":string,"picture":string,"search":string,"move":id,"effect":id or null}],"post":{"titles":[3 strings under 70 characters],"description":string,"tags":[5 to 10 strings without #]}}';

export type Writer = 'server' | 'here' | null;
export async function writer(): Promise<Writer> { if (useLibrary.getState().status?.claude) return 'server'; return (await claudeHere()) ? 'here' : null; }
async function ask<T>(prompt: string, signal?: AbortSignal): Promise<T> {
  const claude = await claudeHere(); if (!claude) throw new Error('No Claude is connected. Paste a finished script, or add a Claude key under Keys.');
  return (await claude.json(prompt, { signal })) as T;
}

export async function writeStory(brief: StoryBrief, signal?: AbortSignal): Promise<Story> {
  const who = await writer();
  if (!who) { if (brief.verbatim) return plainStory(brief.topic); throw new Error('Writing needs Claude. Paste a finished script instead, or add a Claude key under Keys.'); }
  if (who === 'server') return check(await api('api/story', { json: { brief }, signal }), brief);
  const words = Math.round(brief.seconds * 2.5), task = brief.verbatim ? `Use the person's own words exactly as written. Do not add, drop or change a word. Only divide them into lines and describe a picture for each.` : `Write about ${words} spoken words in total.`;
  return check(await ask(`${BRIEF}\n${task}\n\nReply with JSON only: ${SHAPE}\n\nMoves:\n${list(LOCAL_MOVES)}\n\nEffects:\n${list(EFFECTS)}\n\nLooks:\n${list(LOOKS)}\n\nMusic:\n${list(SCORES)}\n\n${brief.channel ? `The channel, in its owner's words:\n${brief.channel}\n\n` : ''}${brief.verbatim ? 'The script:' : 'What the video is about:'}\n${brief.topic}`, signal), brief);
}
export async function suggestIdeas(channel: string, count: number, avoid: string[], signal?: AbortSignal): Promise<Idea[]> {
  const who = await writer(); if (!who) throw new Error('Ideas come from Claude. Add a Claude key under Keys, or write your own topics.');
  const r = who === 'server' ? await api<{ ideas: Idea[] }>('api/story/ideas', { json: { channel, count, avoid: avoid.slice(0, 100) }, signal }) : await ask<{ ideas: Idea[] }>(`You plan a channel of short narrated videos. Suggest ${count} videos that are each about one specific, true, surprising thing, not a broad subject. "hook" is the first sentence of the video. No emoji, no em dashes.\nReply with JSON only: {"ideas":[{"title":string,"hook":string}]}\n\nThe channel:\n${channel}\n\nAlready made, do not repeat:\n${avoid.slice(0, 100).join('\n') || 'nothing yet'}`, signal);
  return (r?.ideas ?? []).map((i) => ({ title: str(i?.title, 120), hook: str(i?.hook, 240) })).filter((i) => i.title).slice(0, count);
}
export async function writePost(script: string, channel?: string, signal?: AbortSignal): Promise<Post> {
  const who = await writer(); if (!who) throw new Error('The post text comes from Claude. Add a Claude key under Keys, or write your own.');
  const r = who === 'server' ? await api<Post>('api/story/post', { json: { script, channel }, signal }) : await ask<Post>(`Write the text that goes with this short video. Plain, specific, no hype, no emoji, no em dashes.\nReply with JSON only: {"titles":[3 strings under 70 characters],"description":string of two or three sentences,"tags":[5 to 10 strings without #]}\n\nThe script:\n${script}`, signal);
  return check({ lines: [{ say: 'x' }], post: r }, { topic: '', seconds: 0 }).post;
}

/* ---- Pictures ---- */

/** Makes one picture with the image model chosen under Generate, and waits for it. */
export async function paint(prompt: string, aspect: string, signal?: AbortSignal): Promise<Asset> {
  const chosen = useDraft.getState().models['text-to-image'], id = chosen ?? (await api<{ models: ModelSummary[] }>('api/models?task=text-to-image', { signal })).models[0]?.id;
  if (!id) throw new Error('No image model is available right now.');
  const { aspects } = await api<ModelDetail>(`api/models/detail?id=${encodeURIComponent(id)}`, { signal }), job = await api<Job>('api/generate', { json: { model: id, task: 'text-to-image', prompt, aspect: aspects.includes(aspect) ? aspect : undefined, count: 1 }, signal });
  return new Promise<Asset>((ok, no) => {
    const look = () => { const j = useLibrary.getState().jobs.find((x) => x.id === job.id); if (j?.status === 'done' && j.assets[0]) done(() => ok(j.assets[0])); else if (j?.status === 'failed' || j?.status === 'cancelled') done(() => no(new Error(j.error ?? 'The picture could not be made.'))); };
    const stop = useLibrary.subscribe(look), quit = () => done(() => no(new DOMException('Stopped', 'AbortError'))), done = (f: () => void) => { stop(); signal?.removeEventListener('abort', quit); f(); };
    signal?.addEventListener('abort', quit); look();
  });
}

const fit = (p: StockPicture, aspect: number) => Math.abs(Math.log(p.width / p.height / aspect));
async function find(line: StoryLine, aspect: number, used: Set<string>, signal?: AbortSignal): Promise<Asset | null> {
  const words = (line.search || keywords(line.say)).split(/\s+/).filter(Boolean), tries = [words.join(' '), words.slice(-2).join(' '), words[words.length - 1] ?? ''].filter((q, i, a) => q && a.indexOf(q) === i), shape = aspect < 0.85 ? 'tall' : aspect > 1.2 ? 'wide' : 'square';
  for (const q of tries) {
    const { pictures } = await api<{ pictures: StockPicture[] }>(`api/stock?q=${encodeURIComponent(q)}&shape=${shape}&page=1`, { signal });
    // Share-alike pictures would pass their licence on to the video, so only a person may choose one.
    // The first few are the best match; among those, the one that loses least when it is cropped.
    for (const p of pictures.filter((x) => !used.has(`${x.source}:${x.id}`) && !/\bSA\b/i.test(x.license)).slice(0, 6).sort((a, b) => fit(a, aspect) - fit(b, aspect)).slice(0, 3)) {
      used.add(`${p.source}:${p.id}`);
      try { return await api<Asset>('api/stock/import', { json: { source: p.source, id: p.id }, signal }); } catch (e) { if (e instanceof DOMException) throw e; }
    }
  }
  return null;
}

/** One source per line. Lines nothing was found for borrow from their neighbours, and are counted. */
export async function picturesFor(story: Story, how: Kit['pictures'], shape: Kit['shape'], mine: string[], onEach?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ sources: string[]; missing: number }> {
  const own = mine.length ? mine : SAMPLES.map((s) => `sample:${s.id}`), total = story.lines.length, { mode, status } = useLibrary.getState();
  if (how === 'mine' || mode !== 'server' || (how === 'make' && !status?.fal)) return { sources: story.lines.map((_, i) => own[i % own.length]), missing: 0 };
  const aspect = shape === 'source' ? 9 / 16 : ASPECTS[shape], used = new Set<string>(), got = new Array<string | null>(total).fill(null); let done = 0, problem: unknown = null;
  onEach?.(0, total);
  const work = async (i: number) => {
    try { const a = how === 'make' ? await paint(story.lines[i].picture, shape === 'source' ? '9:16' : shape, signal) : await find(story.lines[i], aspect, used, signal); if (a) got[i] = `asset:${a.id}`; } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') throw e; problem = e; }
    onEach?.(++done, total);
  };
  const queue = story.lines.map((_, i) => i), hand = async () => { for (let i = queue.shift(); i !== undefined; i = queue.shift()) { signal?.throwIfAborted(); await work(i); } };
  await Promise.all(Array.from({ length: how === 'make' ? 4 : 3 }, hand));
  const found = got.filter((g): g is string => !!g);
  if (!found.length) throw problem instanceof Error ? problem : new Error('No pictures were found for this story. Try again, or use your own.');
  return { sources: got.map((g, i) => g ?? [...got.slice(0, i)].reverse().find(Boolean) ?? got.slice(i).find(Boolean) ?? found[0]), missing: total - found.length };
}

/* ---- Cutting it together ---- */

const SOFT: JoinKind[] = ['dissolve'], MIXED: JoinKind[] = ['cut', 'cut', 'whip', 'cut', 'cut', 'through', 'cut', 'flash', 'cut', 'cut', 'depth'];
const FOR: Partial<Record<JoinKind, number>> = { dissolve: 0.5, whip: 0.36, through: 0.44, flash: 0.28, depth: 0.7 };

export async function buildStory(story: Story, sources: string[], kit: Kit, channel?: string): Promise<Film> {
  const film = newFilm(story.title), shots: Shot[] = [], look = kit.look === 'auto' ? story.look : kit.look; let before = '';
  for (const [i, l] of story.lines.entries()) {
    let s = await shotFrom(sources[i]), again = sources[i] === sources[i - 1];
    if (!s.clip) { const move = again && l.move === before ? SPOKEN_MOVES.find((m) => m !== before)! : l.move; before = move; s = withMove(s, move, 'replace'); s.speed = 'ease'; s.effects = l.effect && effectById.has(l.effect) ? [{ id: l.effect, amount: 0.9 }] : []; }
    // The voice carries the film; the camera and the weather stay in the room behind it.
    shots.push({ ...s, line: l.say, brief: { picture: l.picture, search: l.search }, look: { id: lookById.has(look) ? look : 'none', amount: 1 }, sound: { ...s.sound, volume: 0.45 } });
  }
  const cuts = kit.cuts === 'hard' ? [] : kit.cuts === 'soft' ? SOFT : MIXED;
  if (cuts.length) shots.slice(0, -1).forEach((s, i) => { const kind = cuts[i % cuts.length]; if (kind !== 'cut') film.joins[s.id] = { kind, duration: FOR[kind] ?? 0.5 }; });
  const wanted = kit.music === 'auto' ? story.music : kit.music, score = SCORES.find((s) => s.id === wanted), aspect = kit.shape === 'source' ? 9 / 16 : ASPECTS[kit.shape];
  return settled({ ...film, shape: kit.shape, fps: 30, shots, channel, narration: { ...kit.narration }, captions: { ...kit.captions, y: kit.captions.y || restingHeight(aspect) }, music: score ? { file: `score:${score.id}`, name: score.label, offset: 0, volume: kit.musicVolume } : null, post: story.post.titles.length || story.post.description ? story.post : undefined });
}

export type Step = { at: 'writing' } | { at: 'pictures'; done: number; total: number } | { at: 'cutting' };
export async function makeStory(o: { brief: StoryBrief; kit: Kit; mine: string[]; channel?: string; onStep?: (s: Step) => void; signal?: AbortSignal }): Promise<{ film: Film; missing: number }> {
  o.onStep?.({ at: 'writing' });
  const story = await writeStory(o.brief, o.signal), { sources, missing } = await picturesFor(story, o.kit.pictures, o.kit.shape, o.mine, (done, total) => o.onStep?.({ at: 'pictures', done, total }), o.signal);
  o.onStep?.({ at: 'cutting' });
  return { film: await buildStory(story, sources, o.kit, o.channel), missing };
}

/* ---- Credits ---- */

const WHERE = { pexels: 'Pexels', openverse: 'Openverse', commons: 'Wikimedia Commons', nasa: 'NASA' };
/** The photographers whose licence asks for a credit, as lines for the description. */
export function creditsOf(film: Film): string[] {
  const out = new Map<string, string>();
  for (const s of film.shots) { const p = (assetOf(s.source)?.recipe as { stock?: StockPicture } | null)?.stock; if (p?.mustCredit) out.set(`${p.source}:${p.id}`, `${p.title ? `"${p.title}" by ` : 'Photo by '}${p.author || 'unknown'}, ${p.license}, ${WHERE[p.source]}, ${p.page}`); }
  return [...out.values()];
}
