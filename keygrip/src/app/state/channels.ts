import { create } from 'zustand';
import { withFormat } from '../../engine/formats.ts';
import { versionName, versionsOf } from '../../engine/openings.ts';
import { newId } from '../../engine/shot.ts';
import type { Asset, Channel, Film, Idea, Kit, Project } from '../../engine/types.ts';
import { filmedWhole } from '../filming.ts';
import { exportFilm, type Size } from '../play/export.ts';
import { speakFilm } from '../play/voice.ts';
import { sourceOf } from '../ui/KitFields.tsx';
import { fullKit, KIT, makeStory, type Step } from '../story.ts';
import { db, prefs } from './db.ts';
import { storeFilm, useFilms } from './films.ts';
import { addAsset, api, useLibrary } from './library.ts';
import { problem } from './ui.ts';

/** Channels keep what every video of a series shares. They are stored next to the films. */
const KEY = 'channels';
interface State {
  channels: Channel[];
  /** The channel whose page is open. */
  open: string | null;
  orders: Order[];
}
export type Stage = 'waiting' | 'making' | 'speaking' | 'filming' | 'rendering' | 'done' | 'failed';
/** One video on its way: written, illustrated, spoken and, when asked, rendered. */
export interface Order { id: string; channel: string; idea: Idea; stage: Stage; step: Step | null; note: string; render: boolean; film?: string; progress: number; stop: AbortController }
export const useChannels = create<State>(() => ({ channels: [], open: prefs.get<string | null>('channel', null), orders: [] }));

export async function loadChannels() {
  try {
    const raw = useLibrary.getState().mode === 'server' ? (await api<{ projects: Project[] }>('api/projects')).projects.find((p) => p.id === KEY)?.data : await db.get<unknown>('films', KEY), list = (raw as { channels?: Channel[] } | undefined)?.channels;
    useChannels.setState({ channels: (Array.isArray(list) ? list : []).filter((c) => c && typeof c.id === 'string').map((c) => ({ ...c, name: String(c.name ?? ''), about: String(c.about ?? ''), ideas: Array.isArray(c.ideas) ? c.ideas : [], kit: fullKit(c.kit) })) });
  } catch (e) { problem(e); }
}
let timer = 0;
function keep() {
  clearTimeout(timer);
  timer = window.setTimeout(async () => {
    const data = { channels: useChannels.getState().channels };
    try { if (useLibrary.getState().mode === 'server') await api(`api/projects/${KEY}`, { method: 'PUT', json: { name: 'Channels', data } }); else await db.put('films', KEY, data); } catch (e) { problem(e); }
  }, 500);
}
export const openChannel = (id: string | null) => { prefs.set('channel', id); useChannels.setState({ open: id }); };
export function addChannel(name: string): Channel { const c: Channel = { id: `c_${newId()}`, name, about: '', kit: fullKit(prefs.get<Partial<Kit>>('kit', withFormat(KIT, 'what-if'))), ideas: [], createdAt: Date.now() }; useChannels.setState((s) => ({ channels: [...s.channels, c] })); openChannel(c.id); keep(); return c; }
export function patchChannel(id: string, p: Partial<Channel>) { useChannels.setState((s) => ({ channels: s.channels.map((c) => (c.id === id ? { ...c, ...p } : c)) })); keep(); }
export function removeChannel(id: string) { useChannels.setState((s) => { const channels = s.channels.filter((c) => c.id !== id); return { channels, open: s.open === id ? channels[0]?.id ?? null : s.open }; }); keep(); }

/* ---- Production ---- */

const patch = (id: string, p: Partial<Order>) => useChannels.setState((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, ...p } : o)) }));
export function order(channel: string, ideas: Idea[], render: boolean) {
  useChannels.setState((s) => ({ orders: [...s.orders, ...ideas.map((idea): Order => ({ id: newId(), channel, idea, stage: 'waiting', step: null, note: '', render, progress: 0, stop: new AbortController() }))] }));
  void work();
}
/** Renders films that are already made. */
export function orderRender(films: Film[]) {
  const busy = new Set(useChannels.getState().orders.filter((o) => o.stage !== 'done' && o.stage !== 'failed').map((o) => o.film));
  useChannels.setState((s) => ({ orders: [...s.orders.filter((o) => !films.some((f) => f.id === o.film) || busy.has(o.film)), ...films.filter((f) => !busy.has(f.id)).map((f): Order => ({ id: newId(), channel: f.channel ?? '', idea: { title: f.name, hook: '' }, stage: 'waiting', step: null, note: '', render: true, film: f.id, progress: 0, stop: new AbortController() }))] }));
  void work();
}
export function cancelOrder(id: string) { const o = useChannels.getState().orders.find((x) => x.id === id); o?.stop.abort(); useChannels.setState((s) => ({ orders: s.orders.filter((x) => x.id !== id) })); }
export function retryOrder(id: string) { patch(id, { stage: 'waiting', note: '', stop: new AbortController() }); void work(); }

const mineToo = (a: Asset) => a.kind === 'image' && a.origin !== 'render';
/** So that two videos of one batch do not open on the same picture. */
const shuffled = <T,>(list: T[]): T[] => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };

let busy = false;
/** One at a time: the voice, the depth model and the renderer each want the whole machine. */
async function work() {
  if (busy) return; busy = true;
  try {
    for (;;) {
      const o = useChannels.getState().orders.find((x) => x.stage === 'waiting'); if (!o) break;
      const { signal } = o.stop, channel = useChannels.getState().channels.find((c) => c.id === o.channel);
      try {
        let film = o.film ? useFilms.getState().films.find((f) => f.id === o.film) : undefined;
        if (!film) {
          if (!channel) throw new Error('This channel no longer exists.');
          patch(o.id, { stage: 'making' });
          const { assets } = useLibrary.getState(), mine = shuffled(assets.some(mineToo) ? assets.filter(mineToo).map((a) => `asset:${a.id}`) : []), made = await makeStory({ story: o.idea.story, brief: { ...(o.idea.script ? { verbatim: true } : {}), topic: o.idea.script ? o.idea.script : o.idea.hook ? `${o.idea.title}\nA possible first line: ${o.idea.hook}` : o.idea.title, seconds: channel.kit.seconds, channel: channel.about || undefined }, kit: { ...channel.kit, pictures: sourceOf(channel.kit) }, mine, channel: channel.id, signal, onStep: (step) => patch(o.id, { step }) });
          film = made.film; await storeFilm(film); patch(o.id, { film: film.id });
        }
        patch(o.id, { stage: 'speaking' });
        film = await speakFilm(film, (done, total) => patch(o.id, { progress: done / Math.max(1, total) }), signal); await storeFilm(film);
        // After the voice, because only then it is known how long each clip has to be.
        if (channel && sourceOf(channel.kit) === 'film' && film.shots.some((s) => !s.clip)) { patch(o.id, { stage: 'filming', progress: 0 }); film = await filmedWhole(film, (done, total) => patch(o.id, { progress: done / total }), signal); await storeFilm(film); }
        if (o.render) {
          patch(o.id, { stage: 'rendering', progress: 0 });
          const all = versionsOf(film);
          for (const [n, v] of all.entries()) {
            const file = await exportFilm({ film: v.film, size: prefs.get<Size>('batchSize', 1080), quality: 'high', sound: true, prefer: 'mp4', signal, onStage: () => {}, onProgress: (done, total) => patch(o.id, { progress: (n + done / total) / all.length }) });
            await addAsset(file.blob, { name: versionName(film, v.name), origin: 'render', recipe: { film: v.film, opening: v.name } });
          }
        }
        patch(o.id, { stage: 'done', progress: 1 });
      } catch (e) { if (!signal.aborted) patch(o.id, { stage: 'failed', note: e instanceof Error ? e.message : 'It did not work.' }); }
    }
  } finally { busy = false; }
}
