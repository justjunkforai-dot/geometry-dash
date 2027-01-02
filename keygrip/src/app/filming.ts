import { clipLength, filmPrompt } from '../engine/filming.ts';
import { moveById } from '../engine/moves/catalog.ts';
import { ASPECTS, type Film, type FilmModel, type Kit, type GenerateRequest, type Job, type Shot } from '../engine/types.ts';
import { shotAspect } from './play/frame.ts';
import { prefs } from './state/db.ts';
import { edit, undo, useFilm } from './state/film.ts';
import { addAsset, api, assetOf, lookForFilm, useLibrary } from './state/library.ts';
import { sampleUrl, SAMPLES } from './state/samples.ts';
import { problem, toast } from './state/ui.ts';
import { isLive, place, stillOf, takesOf } from './takes.ts';

export { isLive, stillOf, takeOfShot, takesOf } from './takes.ts';

/**
 * AI clips for the shots of a film, made on the person's own graphics card. A clip takes minutes, so nobody waits for it: the request carries
 * the film and the shot it is for, and the clip takes its place there when it is done, even if the page was closed in between.
 */
export type From = 'image' | 'text';
export const canFilm = () => !!useLibrary.getState().status?.local?.filmer;
export const filmModels = (film = useLibrary.getState().film): FilmModel[] => film?.models.filter((m) => m.makes === 'video' && m.ready.length) ?? [];
/** The one the person chose, or the first that works. */
export const filmModel = (from?: From): FilmModel | undefined => { const all = filmModels().filter((m) => !from || m.ready.includes(from)), want = prefs.get('filmModel', ''); return all.find((m) => m.id === want) ?? all[0]; };

/** How far it is, in a few words. */
export const progressOf = (j: Job): string => { const share = /(\d+)%/.exec(j.log); return j.status === 'queued' ? 'Waiting its turn' : j.status === 'saving' ? 'Saving' : share ? `${share[1]}%` : /model ready/.test(j.log) ? 'Loading the model' : /description/.test(j.log) ? 'Reading' : /finishing/.test(j.log) ? 'Finishing' : 'Filming'; };

const sent = new Map<string, Promise<string>>();
/** The library id of the picture a shot shows. The pictures that come with Keygrip go to the server the first time. */
async function pictureId(source: string): Promise<string> {
  if (source.startsWith('asset:')) { const a = assetOf(source); if (a?.kind !== 'image') throw new Error('This shot has no picture to start from. Choose one first.'); return a.id; }
  const id = source.slice(7), name = SAMPLES.find((s) => s.id === id)?.label ?? 'Picture', had = useLibrary.getState().assets.find((a) => (a.recipe as { sample?: string } | null)?.sample === id); if (had) return had.id;
  let p = sent.get(id);
  if (!p) { p = fetch(sampleUrl(id)).then((r) => { if (!r.ok) throw new Error('The picture could not be read.'); return r.blob(); }).then((b) => addAsset(b, { name, recipe: { sample: id } })).then((a) => a.id); sent.set(id, p); p.catch(() => sent.delete(id)); }
  return p;
}
const shapeOf = (film: Film) => { const a = shotAspect(film); return (Object.entries(ASPECTS) as [string, number][]).reduce((b, [k, v]) => (Math.abs(Math.log(v / a)) < Math.abs(Math.log((ASPECTS as Record<string, number>)[b] / a)) ? k : b), '9:16'); };

export interface Direct { action: string; /** What is in the picture, in words. Everything when there is no picture. */ scene: string; /** A camera move by its id, or nothing. */ camera: string; from: From; model: FilmModel; seconds?: string; resolution?: string; sound: boolean }
export async function filmShot(film: Film, shot: Shot, d: Direct, signal?: AbortSignal): Promise<Job> {
  const still = d.from === 'image' ? stillOf(shot) : undefined, image = still ? await pictureId(still) : undefined, narrated = film.shots.some((s) => s.line);
  const json: GenerateRequest = {
    model: d.model.id, task: image ? 'image-to-video' : 'text-to-video', prompt: filmPrompt({ scene: d.scene, action: d.action, camera: moveById.get(d.camera)?.prompt, sound: d.model.sound && d.sound, narrated, fromPicture: !!image }),
    ...(image ? { image, focus: shot.clip ? undefined : shot.focus } : null), duration: d.seconds ?? clipLength(d.model.durations, shot.duration), aspect: shapeOf(film), resolution: d.resolution && d.model.resolutions.includes(d.resolution) ? d.resolution : undefined, count: 1,
    ...(d.model.sound ? { audio: d.sound, params: { fuller: false } } : null), for: { film: film.id, shot: shot.id, source: shot.source },
  };
  // The film has to exist when the clip comes back, also when it is the example that nobody has changed yet.
  const { film: open, untouched } = useFilm.getState(); if (untouched && open.id === film.id) useFilm.setState({ film: { ...open }, untouched: false });
  const job = await api<Job>('api/generate', { json, signal }); useLibrary.setState((s) => ({ jobs: s.jobs.some((j) => j.id === job.id) ? s.jobs : [job, ...s.jobs] })); return job;
}
/** What is known about a shot without asking: what the writer wanted, or what is said. */
export const sceneOf = (s: Shot) => s.brief?.picture || (s.line ?? '').replace(/\*/g, '');
export const cameraOf = (s: Shot) => s.moves[0]?.id ?? '';

/* ---- Putting clips where they belong ---- */

const placed = new Set<string>(prefs.get<string[]>('placed', []));
const settle = (j: Job) => { placed.add(j.id); prefs.set('placed', [...placed].slice(-400)); };

const told = new Set<string>();
function check() {
  const { film } = useFilm.getState(), { jobs, mode } = useLibrary.getState(); if (mode !== 'server') return;
  const mine = takesOf(jobs, film.id), fresh = mine.filter((j) => !placed.has(j.id) && !isLive(j)).reverse(); if (!fresh.length) return;
  const done = fresh.filter((j) => j.status === 'done' && j.assets[0]), failed = fresh.filter((j) => j.status === 'failed'), next = place(film, done, jobs); fresh.forEach(settle);
  for (const j of failed) { const text = j.error ?? 'The clip could not be made.'; if (!told.has(text)) { told.add(text); setTimeout(() => told.delete(text), 60_000); toast(text, { kind: 'problem', for: 12_000 }); } }
  if (next !== film) edit(() => next);
  if (!done.length || mine.some(isLive)) return;
  toast(next === film ? 'The clip is in your library. Its shot shows something else now.' : takesOf(jobs, film.id).filter((j) => j.status === 'done').length > 1 ? 'The clips are in the film.' : 'The clip is in the film.', next === film ? {} : { action: { label: 'Undo', run: undo } });
}
/** The first time a video model works here, new films and channels use it. People can choose something else, and that stays. */
function welcome() {
  if (!canFilm() || prefs.get('filmReady', false)) return; prefs.set('filmReady', true);
  const kit = prefs.get<Partial<Kit>>('kit', { format: 'what-if' }); if (kit.pictures !== 'mine') prefs.set('kit', { ...kit, pictures: 'film' });
  toast('AI video works on this computer now. Films you make from here on use it.', { for: 9000 });
}
export function startFilming() {
  useLibrary.subscribe((s, old) => { if (s.status !== old.status) welcome(); if (s.jobs !== old.jobs || s.mode !== old.mode) check(); if (s.status?.local?.filmer && !s.film && s.status !== old.status) void lookForFilm().catch(() => {}); });
  useFilm.subscribe((s, old) => { if (s.film.id !== old.film.id) check(); });
  if (canFilm()) void lookForFilm().catch(() => {}); welcome(); check();
}

/* ---- Whole films ---- */

/** Where a whole film starts from: pictures when a model here painted them, because then every shot looks as planned; otherwise the words. */
export const bestStart = (model: FilmModel, painted: boolean): From => (painted && model.ready.includes('image') ? 'image' : model.ready.includes('text') ? 'text' : 'image');
/** Asks for a clip for every shot that has none. A second call goes on where the first one stopped. */
export async function filmAll(film: Film, from: From | 'best', signal?: AbortSignal): Promise<Job[]> {
  if (!useLibrary.getState().film) await lookForFilm(signal);
  const painted = (s: Shot) => (assetOf(stillOf(s) ?? '')?.recipe as { task?: string } | null)?.task?.startsWith('text-to-image') ?? false, out: Job[] = [];
  for (const s of film.shots) {
    const had = takesOf(useLibrary.getState().jobs, film.id).find((j) => j.request.for!.shot === s.id && (isLive(j) || (j.status === 'done' && !placed.has(j.id)))); if (had) { out.push(had); continue; }
    if (s.clip) continue;
    const model = filmModel(from === 'best' ? undefined : from); if (!model) throw new Error('No video model is ready on this computer. Set one up under Generate.');
    out.push(await filmShot(film, s, { action: s.brief?.action ?? '', scene: sceneOf(s), camera: cameraOf(s), from: from === 'best' ? bestStart(model, painted(s)) : from, model, sound: true, resolution: prefs.get(`filmSize.${model.id}`, '') || undefined }, signal));
  }
  return out;
}
/** Waits for all of them and returns the film with its clips. For videos that are made in the background. */
export async function filmedWhole(film: Film, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<Film> {
  const jobs = await filmAll(film, 'best', signal), ids = new Set(jobs.map((j) => j.id)), total = jobs.length; if (!total) return film;
  const now = () => useLibrary.getState().jobs.filter((j) => ids.has(j.id));
  await new Promise<void>((ok, no) => {
    const look = () => { const live = now().filter(isLive), share = live.reduce((a, j) => a + Number(/(\d+)%/.exec(j.log)?.[1] ?? 0) / 100, 0); onProgress(total - live.length + share, total); if (!live.length) finish(ok); };
    const quit = () => { void stopTakes(film.id); finish(() => no(new DOMException('Stopped', 'AbortError'))); }, finish = (f: () => void) => { stop(); signal.removeEventListener('abort', quit); f(); };
    const stop = useLibrary.subscribe((s, old) => { if (s.jobs !== old.jobs) look(); }); signal.addEventListener('abort', quit); look();
  });
  const end = now(), done = end.filter((j) => j.status === 'done' && j.assets[0]), bad = end.find((j) => j.status === 'failed'); if (!done.length) throw new Error(bad?.error ?? 'The clips were stopped.');
  const next = place(film, done, useLibrary.getState().jobs); end.forEach(settle); return next;
}
export const stopTakes = (film: string) => Promise.all(takesOf(useLibrary.getState().jobs, film).filter(isLive).map((j) => api(`api/jobs/${j.id}/cancel`, { method: 'POST' }).catch(problem)));
