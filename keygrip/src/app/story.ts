import { CAPTIONS, restingHeight } from '../engine/captions.ts';
import { cardTitle } from '../engine/cards.ts';
import { effectById } from '../engine/effects/catalog.ts';
import { newFilm } from '../engine/film.ts';
import { withFormat } from '../engine/formats.ts';
import { lookById } from '../engine/looks/catalog.ts';
import { moveById } from '../engine/moves/catalog.ts';
import { plainLine } from '../engine/narration.ts';
import { addOpenings, openingsOf } from '../engine/openings.ts';
import { SCORES } from '../engine/sound/score.ts';
import { hooksPrompt, HOOKS_SCHEMA, ideasPrompt, IDEAS_SCHEMA, keywords, looseJson, matchPictures, plainPost, plainStory, postPrompt, readHooks, readPost, readStory, SPOKEN_MOVES, storyPrompt, storySchema } from '../engine/story.ts';
import { ASPECTS, type Asset, type Film, type Hook, type Idea, type Job, type JoinKind, type Kit, type ModelDetail, type ModelSummary, type Post, type Shot, type Split, type StockPicture, type Story, type StoryBrief, type StoryLine } from '../engine/types.ts';
import { askChrome, chromeWriter, claudeHere } from './host.ts';
import { dressed, exampleById } from './examples.ts';
import { NARRATION, settled } from './play/voice.ts';
import { prefs } from './state/db.ts';
import { withMove } from './state/film.ts';
import { api, assetOf, useLibrary } from './state/library.ts';
import { SAMPLES, SHELF } from './state/samples.ts';
import { canSearch, searchStock, SOURCES, takeStock, type Kind } from './state/stock.ts';
import { writeIn, type Lang } from '../engine/voice/languages.ts';
import { voiceFor } from '../engine/voice/voices.ts';
import { captionRest, pickLoop, sharedAspect, SPLIT } from '../engine/split.ts';
import { shotFrom } from './ui/Pictures.tsx';
import { useDraft } from './views/draft.ts';

export const KIT: Kit = { narration: NARRATION, captions: CAPTIONS, shape: '9:16', music: 'auto', musicVolume: 0.5, look: 'auto', cuts: 'mixed', seconds: 45, pictures: 'stock', format: null, edit: { punch: 0.7, hits: 0.8 }, cards: true, overlay: { handle: '', bar: false }, split: null, openings: 1 };
/** Settings stored by an earlier version get whatever has been added since. */
export const fullKit = (k: Partial<Kit> | undefined): Kit => ({ ...KIT, ...k, narration: { ...KIT.narration, ...k?.narration }, captions: { ...KIT.captions, ...k?.captions }, edit: { ...KIT.edit, ...k?.edit }, overlay: { ...KIT.overlay, ...k?.overlay } });

/* ---- Who writes ---- */

export type Writer = 'here' | 'claude' | 'local' | 'chrome' | 'chat';
export interface WriterInfo { id: Writer; label: string; note: string }
/** Every way to get a script right now, best first. Pasting from a chat always works, and nobody is ever asked to pay. */
export async function writers(): Promise<WriterInfo[]> {
  const { status } = useLibrary.getState(), out: WriterInfo[] = [], local = status?.local?.writer;
  if (await claudeHere()) out.push({ id: 'here', label: 'Claude, right here', note: 'Uses your own Claude plan.' });
  if (status?.claude) out.push({ id: 'claude', label: 'Claude, with your key', note: 'Anthropic bills your key.' });
  if (local) out.push({ id: 'local', label: `${local}, on this computer`, note: 'Free and private. A longer video can take a few minutes.' });
  const c = await chromeWriter(); if (c) out.push({ id: 'chrome', label: 'The model inside Chrome', note: c === 'ready' ? 'Free and private. It is a small model, so read what it writes.' : 'Free and private. Chrome downloads it once, which takes a while.' });
  out.push({ id: 'chat', label: 'Any chat, by copy and paste', note: 'Works with the free plan of any chat assistant.' });
  return out;
}
/** The writer the person chose last, if it is still there. */
export async function writer(): Promise<WriterInfo> { const all = await writers(), want = prefs.get<Writer | null>('writer', null); return all.find((w) => w.id === want) ?? all[0]; }
/** The best one that needs no hands, for batches and small jobs. */
export const automatic = async (): Promise<WriterInfo | null> => { const w = await writer(); return w.id !== 'chat' ? w : (await writers()).find((x) => x.id !== 'chat') ?? null; };
const nobody = () => new Error('Nobody is here to write this. Use a free model on this computer, or copy the prompt into any chat.');

async function ask(who: Writer, system: string, prompt: string, schema: object, signal?: AbortSignal, onDownload?: (share: number) => void): Promise<unknown> {
  if (who === 'here') { const c = await claudeHere(); if (!c) throw nobody(); return c.json(`${system}\n\n${prompt}`, { signal }); }
  if (who === 'chrome') return looseJson(await askChrome(system, prompt, schema, signal, onDownload));
  throw nobody();
}

/** A finished script only asks the writer for pictures and camera moves, so it goes ahead without one when the writer fails. */
export async function writeStory(brief: StoryBrief, signal?: AbortSignal, who?: Writer, onDownload?: (share: number) => void): Promise<Story> {
  try { return await written(brief, signal, who, onDownload); } catch (e) { if (!brief.verbatim || signal?.aborted) throw e; return plainStory(brief.topic, brief.format); }
}
async function written(brief: StoryBrief, signal?: AbortSignal, who?: Writer, onDownload?: (share: number) => void): Promise<Story> {
  const w = who ?? (await automatic())?.id;
  if (!w || w === 'chat') { if (brief.verbatim) return plainStory(brief.topic, brief.format); throw nobody(); }
  if (w === 'claude' || w === 'local') return readStory(await api('api/story', { json: { brief }, signal }), brief);
  const { system, prompt } = storyPrompt([brief], w === 'chrome');
  return readStory(await ask(w, system, prompt, storySchema(brief.format, brief.filmed), signal, onDownload), brief);
}
export async function suggestIdeas(channel: string, count: number, avoid: string[], format: string | null, language?: Lang, signal?: AbortSignal): Promise<Idea[]> {
  const w = (await automatic())?.id; if (!w) throw nobody();
  const r = (w === 'claude' || w === 'local' ? await api('api/story/ideas', { json: { channel, count, avoid: avoid.slice(0, 100), format: format ?? undefined, language }, signal }) : await ask(w, 'You plan videos.', ideasPrompt(channel, count, avoid, format ?? undefined, false, language), IDEAS_SCHEMA, signal)) as { ideas?: Partial<Idea>[] };
  const str = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '');
  return (r?.ideas ?? []).map((i) => ({ title: str(i?.title, 120), hook: str(i?.hook, 240) })).filter((i) => i.title).slice(0, count);
}
export async function writePost(film: Film, channel?: string, signal?: AbortSignal): Promise<Post> {
  const says = film.shots.map((s) => plainLine(s.line ?? '')).filter(Boolean), script = says.join(' '), w = (await automatic())?.id;
  if (!w) return plainPost(says);
  const schema = { type: 'object', properties: { titles: { type: 'array', items: { type: 'string' } }, description: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['titles', 'description', 'tags'], additionalProperties: false };
  return readPost(w === 'claude' || w === 'local' ? await api('api/story/post', { json: { script, channel: channel || undefined }, signal }) : await ask(w, 'You write for social media, plainly.', postPrompt(script, channel), schema, signal), says);
}

/** Other first lines for a film that is already written. */
export async function writeHooks(film: Film, count: number, signal?: AbortSignal, format?: string | null): Promise<Hook[]> {
  const says = film.shots.map((s) => plainLine(s.line ?? '')).filter(Boolean), w = (await automatic())?.id; if (!w) throw nobody(); if (!says.length) throw new Error('Write the script first.');
  const raw = w === 'claude' || w === 'local' ? await api('api/story/hooks', { json: { lines: says, count, format: format ?? undefined }, signal }) : await ask(w, 'You write the first lines of short videos.', hooksPrompt(says, count, format ?? undefined), HOOKS_SCHEMA, signal), hooks = readHooks(raw).slice(0, count);
  if (!hooks.length) throw new Error('No openings came back. Try again.'); return hooks;
}

/* ---- Pictures ---- */

export const canPaint = () => { const { status } = useLibrary.getState(); return !!status?.fal || !!status?.local?.painter; };
/** Makes one picture with the image model chosen under Generate, and waits for it. */
export async function paint(prompt: string, aspect: string, signal?: AbortSignal): Promise<Asset> {
  const { models } = await api<{ models: ModelSummary[] }>('api/models?task=text-to-image', { signal }), chosen = useDraft.getState().models['text-to-image'], id = models.find((m) => m.id === chosen)?.id ?? models[0]?.id ?? chosen;
  if (!id) throw new Error('No image model is available right now.');
  const { aspects } = await api<ModelDetail>(`api/models/detail?id=${encodeURIComponent(id)}`, { signal }), job = await api<Job>('api/generate', { json: { model: id, task: 'text-to-image', prompt, aspect: aspects.includes(aspect) ? aspect : undefined, count: 1 }, signal });
  return new Promise<Asset>((ok, no) => {
    const look = () => { const j = useLibrary.getState().jobs.find((x) => x.id === job.id); if (j?.status === 'done' && j.assets[0]) done(() => ok(j.assets[0])); else if (j?.status === 'failed' || j?.status === 'cancelled') done(() => no(new Error(j.error ?? 'The picture could not be made.'))); };
    const stop = useLibrary.subscribe(look), quit = () => done(() => no(new DOMException('Stopped', 'AbortError'))), done = (f: () => void) => { stop(); signal?.removeEventListener('abort', quit); f(); };
    signal?.addEventListener('abort', quit); look();
  });
}

const fit = (p: StockPicture, aspect: number) => Math.abs(Math.log(p.width / p.height / aspect));
export const shapeWord = (a: number) => (a < 0.85 ? 'tall' : a > 1.2 ? 'wide' : 'square');
async function find(line: StoryLine, aspect: number, kind: Kind, used: Set<string>, signal?: AbortSignal): Promise<Asset | null> {
  const words = (line.search || keywords(line.say)).split(/\s+/).filter(Boolean), tries = [words.join(' '), words.slice(-2).join(' '), words.slice(0, 2).join(' '), words[words.length - 1] ?? ''].filter((q, i, a) => q && a.indexOf(q) === i); let trouble = '';
  for (const q of kind === 'video' ? tries.slice(0, 2) : tries) {
    let { pictures, notes } = await searchStock({ q, shape: shapeWord(aspect), kind }, signal);
    // A picture of another shape still works, because the camera only ever shows a part of it.
    if (!pictures.length) ({ pictures, notes } = await searchStock({ q, kind }, signal));
    trouble ||= notes[0] ?? '';
    // Share-alike files would pass their licence on to the video, so only a person may choose one.
    // The first few are the best match; among those, the one that loses least when it is cropped.
    for (const p of pictures.filter((x) => !used.has(`${x.source}:${x.id}`) && !/\bSA\b/i.test(x.license)).slice(0, 6).sort((a, b) => fit(a, aspect) - fit(b, aspect)).slice(0, 3)) {
      used.add(`${p.source}:${p.id}`);
      try { return await takeStock(p, signal); } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') throw e; }
    }
  }
  if (trouble) throw new Error(trouble);
  return null;
}

/** What came of looking for pictures: lines that got none of their own are listed, with the reason when a library failed. */
export interface Found { sources: string[]; missing: number[]; why: string }
const turned = <T>(list: T[]) => { const n = Math.floor(Math.random() * list.length); return [...list.slice(n), ...list.slice(0, n)]; };
/** Nobody chose pictures, so each line gets whichever one shows what it says: the person's own by name, ours by what is in them. */
function fromShelf(story: Story): string[] {
  const { assets } = useLibrary.getState(), own = assets.filter((a) => a.origin !== 'render').map((a) => ({ source: `asset:${a.id}`, words: a.name.replace(/\.\w+$/, '') }));
  return matchPictures(story.lines, [...own, ...SAMPLES.map((s) => ({ source: `sample:${s.id}`, words: `${s.label} ${s.words}` }))], turned(own.length ? own.map((a) => a.source) : SHELF.map((s) => `sample:${s.id}`)));
}
const frameOf = (k: Pick<Kit, 'shape'>) => (k.shape === 'source' ? 9 / 16 : ASPECTS[k.shape]);
const splitOf = (k: Pick<Kit, 'split'>): Split | undefined => (k.split ? { ...SPLIT, with: k.split } : undefined);
/** The shape of the part of the frame that shows the pictures. */
const partOf = (k: Pick<Kit, 'shape' | 'split'>) => sharedAspect(splitOf(k), frameOf(k));
/** One source per line. A line nothing was found for borrows from a neighbour, or from the shelf, so there is always a film. */
export async function picturesFor(story: Story, kit: Pick<Kit, 'pictures' | 'shape' | 'split'>, mine: string[], onEach?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Found> {
  // A film of AI clips starts out as pictures, so that it can be watched while the clips are made one by one.
  const how = kit.pictures !== 'film' ? kit.pictures : useLibrary.getState().status?.local?.painter ? 'make' : 'stock', aspect = partOf(kit), own = mine.length ? mine : fromShelf(story), total = story.lines.length;
  if (how === 'mine' || (how === 'make' ? !canPaint() : !canSearch())) return { sources: story.lines.map((_, i) => own[i % own.length]), missing: [], why: '' };
  const used = new Set<string>(), got = new Array<string | null>(total).fill(null); let done = 0, problem: unknown = null;
  onEach?.(0, total);
  const work = async (i: number) => {
    const l = story.lines[i];
    try { const a = how === 'make' ? await paint(l.picture, kit.split ? '1:1' : kit.shape === 'source' ? '9:16' : kit.shape, signal) : (how === 'footage' ? await find(l, aspect, 'video', used, signal) : null) ?? (await find(l, aspect, 'image', used, signal)); if (a) got[i] = `asset:${a.id}`; } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') throw e; problem = e; }
    onEach?.(++done, total);
  };
  const queue = story.lines.map((_, i) => i), hand = async () => { for (let i = queue.shift(); i !== undefined; i = queue.shift()) { signal?.throwIfAborted(); await work(i); } };
  await Promise.all(Array.from({ length: how === 'make' ? 2 : 3 }, hand));
  const any = got.some(Boolean);
  return { sources: got.map((g, i) => g ?? (any ? got.slice(0, i).findLast(Boolean) ?? got.slice(i).find(Boolean) : null) ?? own[i % own.length]), missing: got.flatMap((g, i) => (g ? [] : [i])), why: !(problem instanceof Error) ? '' : problem instanceof TypeError ? 'The picture libraries could not be reached.' : problem.message };
}

/* ---- Cutting it together ---- */

const SOFT: JoinKind[] = ['dissolve'], MIXED: JoinKind[] = ['cut', 'cut', 'whip', 'cut', 'cut', 'through', 'cut', 'flash', 'cut', 'cut', 'depth'];
const FOR: Partial<Record<JoinKind, number>> = { dissolve: 0.5, whip: 0.36, through: 0.44, flash: 0.28, depth: 0.7 };
/** Moves that are fast by nature keep their own timing; the rest glide under the voice. */
const SHARP = new Set(['crash-zoom-in', 'crash-zoom-out', 'punch-steps', 'whip-pan', 'whip-tilt', 'step-in', 'heartbeat', 'handheld', 'run', 'earthquake', 'fpv-dive', 'fpv-weave', 'flyby', 'super-push']);

export async function buildStory(story: Story, sources: string[], kit: Kit, channel?: string): Promise<Film> {
  const film = newFilm(story.title), shots: Shot[] = [], look = kit.look === 'auto' ? story.look : kit.look; let before = '';
  for (const [i, l] of story.lines.entries()) {
    let s = await shotFrom(sources[i]); const again = sources[i] === sources[i - 1];
    if (!s.clip) { const move = (again && l.move === before) || !moveById.has(l.move) ? SPOKEN_MOVES.find((m) => m !== before)! : l.move; before = move; s = withMove(s, move, 'replace'); if (!SHARP.has(move)) s.speed = 'ease'; s.effects = l.effect && effectById.has(l.effect) ? [{ id: l.effect, amount: 0.9 }] : []; }
    // Footage rarely starts where it gets interesting.
    else if (s.clip.length > 8) s.clip = { ...s.clip, start: s.clip.length * 0.2, length: s.clip.length * 0.8 };
    const titles = kit.cards && l.card ? [cardTitle(l.card)] : [];
    // The voice carries the film; the camera and the weather stay in the room behind it.
    shots.push({ ...s, line: l.say, titles, brief: { picture: l.picture, search: l.search, ...(l.action ? { action: l.action } : null) }, look: { id: lookById.has(look) ? look : 'none', amount: 1 }, sound: { ...s.sound, volume: 0.45 } });
  }
  const cuts = kit.cuts === 'hard' ? [] : kit.cuts === 'soft' ? SOFT : MIXED;
  if (cuts.length) shots.slice(0, -1).forEach((s, i) => { const kind = cuts[i % cuts.length]; if (kind !== 'cut') film.joins[s.id] = { kind, duration: FOR[kind] ?? 0.5 }; });
  const wanted = kit.music === 'auto' ? story.music : kit.music, score = SCORES.find((s) => s.id === wanted), aspect = frameOf(kit), rest = restingHeight(aspect), put = kit.captions.y || rest;
  // Every film of a channel starts somewhere else in its loop or its clip, so that no two open alike.
  const beside = kit.split ? { ...SPLIT, with: pickLoop(kit.split, Math.random()), from: 0 } : undefined, clip = beside && assetOf(beside.with); if (beside) beside.from = Math.round(Math.random() * (clip ? Math.max(0, clip.duration - 60) : 40) * 10) / 10;
  return settled({
    ...film, shape: kit.shape, fps: 30, shots, channel, narration: { ...kit.narration, voice: voiceFor(kit.narration.voice, story.lines.map((l) => l.say).join(' ')) }, captions: { ...kit.captions, y: Math.abs(put - rest) < 0.015 ? captionRest(beside, aspect) : put }, split: beside, edit: { ...kit.edit }, overlay: kit.overlay.handle || kit.overlay.bar ? { ...kit.overlay } : undefined,
    music: score ? { file: `score:${score.id}`, name: score.label, offset: 0, volume: kit.musicVolume } : null, post: story.post,
  });
}

/** Looks for a picture for some lines of a film that already exists, by what the writer wanted to see or by the words themselves. */
export async function lookFor(shots: Shot[], aspect: number, onEach: (done: number, total: number) => void, signal?: AbortSignal): Promise<Map<string, string>> {
  const lines = shots.map((s) => ({ say: plainLine(s.line ?? ''), picture: s.brief?.picture ?? '', search: s.brief?.search ?? '', move: '', effect: null, card: null })), out = new Map<string, string>(), used = new Set<string>(), queue = shots.map((_, i) => i); let done = 0, problem: unknown = null;
  onEach(0, shots.length);
  const hand = async () => { for (let i = queue.shift(); i !== undefined; i = queue.shift()) { signal?.throwIfAborted(); try { const a = await find(lines[i], aspect, 'image', used, signal); if (a) out.set(shots[i].id, `asset:${a.id}`); } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') throw e; problem = e; } onEach(++done, shots.length); } };
  await Promise.all([hand(), hand(), hand()]);
  if (!out.size && problem) throw problem instanceof TypeError ? new Error('The picture libraries could not be reached. Check the connection and try again.') : problem;
  return out;
}

export type Step = { at: 'writing'; download?: number } | { at: 'pictures'; done: number; total: number } | { at: 'cutting' };
export async function makeStory(o: { brief: StoryBrief; kit: Kit; mine: string[]; /** A plan that is already written. */ story?: Story; writer?: Writer; channel?: string; onStep?: (s: Step) => void; signal?: AbortSignal }): Promise<{ film: Film; missing: number; why: string; /** Openings that were asked for and could not be written. */ short: number }> {
  o.onStep?.({ at: 'writing' });
  const story = o.story ?? (await writeStory({ ...o.brief, filmed: o.kit.pictures === 'film' || undefined, format: o.kit.format ?? undefined, openings: o.kit.openings, language: o.brief.language ?? writeIn(o.brief.topic, o.kit.narration.voice) }, o.signal, o.writer, (download) => o.onStep?.({ at: 'writing', download }))), { sources, missing, why } = await picturesFor(story, o.kit, o.mine, (done, total) => o.onStep?.({ at: 'pictures', done, total }), o.signal);
  o.onStep?.({ at: 'cutting' });
  const built = await buildStory(story, sources, o.kit, o.channel), more = o.kit.openings - 1; let film: Film = { ...built, shots: built.shots.map((s, i) => (missing.includes(i) && o.kit.pictures !== 'film' ? { ...s, standIn: true } : s)) };
  if (more > 0) {
    const hooks = (story.hooks?.length ? story.hooks : await writeHooks(film, more, o.signal, o.kit.format).catch((e: unknown) => { if (o.signal?.aborted) throw e; return []; })).slice(0, more);
    film = addOpenings(film, o.kit.cards ? hooks : hooks.map((h) => ({ ...h, card: null })));
  }
  return { film, missing: o.kit.pictures === 'film' ? 0 : missing.length, why, short: Math.max(0, more + 1 - openingsOf(film).length) };
}

/** One of the stories that come with the app, cut by the same rules as every other film. */
export async function makeExample(id: string): Promise<Film> {
  const e = exampleById.get(id)!, film = await buildStory(e.story, e.shots.map((s) => s.source), { ...withFormat(KIT, e.format), shape: e.shape });
  return settled({ ...film, shots: film.shots.map((s, i) => dressed(s, e.shots[i])) });
}

/* ---- Credits ---- */

/** The photographers whose licence asks for a credit, as lines for the description. */
export function creditsOf(film: Film): string[] {
  const out = new Map<string, string>();
  for (const s of film.shots) {
    for (const source of new Set([s.source, s.brief?.still ?? s.source])) {
    const p = (assetOf(source)?.recipe as { stock?: StockPicture } | null)?.stock; if (p?.mustCredit) out.set(`${p.source}:${p.id}`, `${p.title ? `"${p.title}" by ` : p.kind === 'video' ? 'Video by ' : 'Photo by '}${p.author || 'unknown'}, ${p.license}, ${SOURCES[p.source]}, ${p.page}`);
    const sample = source.startsWith('sample:') ? SAMPLES.find((x) => x.id === source.slice(7)) : undefined; if (sample?.set) out.set(source, `Image: ${sample.by}`);
    }
  }
  return [...out.values()];
}
