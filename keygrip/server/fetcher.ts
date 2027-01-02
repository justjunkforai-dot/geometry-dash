/** Brings the files of a video model into ComfyUI's folders. They are tens of gigabytes, so a broken line or a restart must not cost what is already there. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import type { FilmDownload, FilmStatus } from '../src/engine/types.ts';
import type { Events } from './events.ts';
import { RECIPES, type ModelFile, type Recipe } from './film/recipes.ts';
import type { Filmer } from './filmer.ts';
import { sleep, USER_AGENT } from './net.ts';
import { Problem } from './problem.ts';

const QUIET = 60_000, TRIES = 12, SPARE = 3 * 1024 ** 3;
const hosts = /^(huggingface\.co|[\w.-]+\.hf\.co|[\w.-]+\.huggingface\.co)$/;
const size = (file: string) => stat(file).then((s) => s.size, () => 0);
export interface FetcherDeps { filmer: Filmer; events: Events; /** Where the files come from. */ source: string; wait?: number }

export function createFetcher({ filmer, events, source, wait = 2000 }: FetcherDeps) {
  const own = new URL(source).origin, allowed = (url: string) => { const u = new URL(url); return u.origin === own || (u.protocol === 'https:' && hosts.test(u.hostname)); };
  interface Work { stop: AbortController; state: FilmDownload; finished: Promise<void> }
  const active = new Map<string, Work>(), failed = new Map<string, FilmDownload>();
  let told = 0;
  const filesOf = (r: Recipe) => [...new Map([...r.files('image'), ...r.files('text')].map((f) => [f.name, f])).values()];
  const tell = async (now = false) => { if (!now && Date.now() - told < 700) return; told = Date.now(); events.send('film', await status()); };

  const request = async (url: string, from: number, signal: AbortSignal): Promise<Response> => {
    for (let hop = 0; hop < 6; hop++) {
      if (!allowed(url)) throw new Problem(502, 'The download was sent to an address that Keygrip does not know, so it stopped.');
      const response = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': USER_AGENT, ...(from ? { range: `bytes=${from}-` } : {}) } }), next = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !next) return response;
      await response.body?.cancel(); url = new URL(next, url).href;
    }
    throw new Problem(502, 'The download redirects too many times.');
  };
  /** One connection's worth. Returns how many bytes arrived. */
  const pull = async (f: ModelFile, part: string, signal: AbortSignal, onBytes: (n: number) => void): Promise<number> => {
    let from = await size(part), got = 0; if (from > f.bytes) { await rm(part, { force: true }); from = 0; } if (from === f.bytes) return 0;
    const quiet = new AbortController(), both = AbortSignal.any([signal, quiet.signal]); let timer = setTimeout(() => quiet.abort(), QUIET);
    try {
      const response = await request(`${own}/${f.repo}/resolve/${f.commit}/${f.path}`, from, both);
      if (response.status === 429 || response.status >= 500) { await response.body?.cancel(); throw new Error(`busy ${response.status}`); }
      if (!response.ok || !response.body) { await response.body?.cancel(); throw new Problem(502, `${f.name} is not available at Hugging Face right now (answer ${response.status}). Try again later.`); }
      const append = from > 0 && response.status === 206, file = await open(part, append ? 'a' : 'w'); if (!append && from) onBytes(-from);
      try { for await (const chunk of response.body) { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), QUIET); await file.write(chunk); got += chunk.length; onBytes(chunk.length); } } finally { await file.close(); }
      return got;
    } finally { clearTimeout(timer); }
  };
  const sumOf = async (file: string, signal: AbortSignal) => { const hash = createHash('sha256'); for await (const chunk of createReadStream(file, { highWaterMark: 4 * 1024 * 1024, signal })) hash.update(chunk as Buffer); return hash.digest('hex'); };

  const bring = async (f: ModelFile, folder: string, state: FilmDownload, signal: AbortSignal) => {
    const end = path.join(folder, f.name), part = `${end}.part`; await mkdir(folder, { recursive: true });
    for (let round = 0; round < 2; round++) {
      let bad = 0;
      const began = { at: Date.now(), bytes: 0 };
      while (await size(part) !== f.bytes) {
        signal.throwIfAborted(); let got = 0;
        try { got = await pull(f, part, signal, (n) => { state.done += n; began.bytes += Math.max(0, n); const seconds = (Date.now() - began.at) / 1000; if (seconds > 2) state.speed = began.bytes / seconds; if (seconds > 20) Object.assign(began, { at: Date.now() - 5000, bytes: (state.speed ?? 0) * 5 }); void tell(); }); } catch (error) {
          signal.throwIfAborted();
          if (error instanceof Problem) throw error;
          const code = (error as NodeJS.ErrnoException).code ?? '';
          if (code === 'ENOSPC') throw new Problem(507, 'The disk is full. Free some space, then continue. What is already here is kept.');
          if (code === 'EACCES' || code === 'EPERM') throw new Problem(403, `Keygrip may not write into ${folder}. Close programs that use this folder, or download the files yourself.`);
        }
        bad = got ? 0 : bad + 1;
        if (bad >= TRIES) throw new Problem(502, 'The connection keeps breaking. Continue later. What is already here is kept.');
        if (await size(part) !== f.bytes) await sleep(Math.min(wait * 2 ** bad, 60_000), signal);
      }
      state.checking = true; state.speed = null; await tell(true);
      const right = await sumOf(part, signal) === f.sha256; state.checking = false;
      if (right) {
        // A virus scanner may still be reading the file it just saw arrive.
        for (let i = 0; ; i++) { try { await rename(part, end); break; } catch (error) { if (i > 30 || !['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error; await sleep(1000, signal); } }
        filmer.again(); return;
      }
      await rm(part, { force: true }); state.done -= f.bytes;
    }
    throw new Problem(502, `${f.name} arrived damaged twice. Try again later.`);
  };

  const status = async (): Promise<FilmStatus> => {
    const found = await filmer.find(), here = found ? await filmer.folderFor(RECIPES[0].files('image')[0]) : null, disk = here ? await statfs(here).catch(() => statfs(path.dirname(here)).catch(() => null)) : null;
    return {
      running: !!found, version: found?.version ?? '', card: found?.card ?? '', vram: found?.vram ?? 0, ram: found?.ram ?? 0, here: !!here, free: disk ? disk.bavail * disk.bsize : null,
      models: RECIPES.map((r) => {
        const part = (task: 'image-to-video' | 'text-to-video') => (found ? filmer.missing(found, r, task) : r.files(task === 'image-to-video' ? 'image' : 'text')), lacks = [...new Map([...part('image-to-video'), ...part('text-to-video')].map((f) => [f.name, f])).values()];
        return {
          id: r.id, name: r.name, about: r.about, licence: r.licence, sound: r.sound, makes: r.makes, durations: r.durations, resolutions: r.resolutions, resolution: r.resolution, bytes: filesOf(r).reduce((a, f) => a + f.bytes, 0), missing: lacks.reduce((a, f) => a + f.bytes, 0), old: !!found && filmer.old(found, r),
          ready: [...(filmer.able(found, r, 'image-to-video') ? ['image' as const] : []), ...(filmer.able(found, r, r.makes === 'picture' ? 'text-to-image' : 'text-to-video') ? ['text' as const] : [])],
          files: lacks.map((f) => ({ name: f.name, folder: f.folder, bytes: f.bytes, url: `${own}/${f.repo}/resolve/${f.commit}/${f.path}` })), download: active.get(r.id)?.state ?? failed.get(r.id) ?? null,
        };
      }),
    };
  };

  return {
    status,
    async start(id: string): Promise<FilmStatus> {
      const r = RECIPES.find((one) => one.id === id); if (!r) throw new Problem(404, 'Keygrip does not know this video model.');
      if (active.has(id)) return status();
      const found = await filmer.find(); if (!found) throw new Problem(409, 'Start ComfyUI first, so that Keygrip knows where the files belong.');
      // What works from a picture comes first, because that is what films are made with.
      const lacks = [...new Map([...filmer.missing(found, r, 'image-to-video'), ...filmer.missing(found, r, 'text-to-video')].map((f) => [f.name, f])).values()], jobs: { f: ModelFile; folder: string; has: number }[] = [];
      for (const f of lacks) { const folder = await filmer.folderFor(f); if (!folder) throw new Problem(409, 'Keygrip cannot reach the folders of ComfyUI, because it runs on another computer. Download the files there.'); jobs.push({ f, folder, has: Math.min(f.bytes, await size(path.join(folder, `${f.name}.part`))) }); }
      if (!jobs.length) return status();
      const open = jobs.reduce((a, j) => a + j.f.bytes - j.has, 0), disk = await statfs(jobs[0].folder).catch(() => statfs(path.dirname(jobs[0].folder)).catch(() => null));
      if (disk && disk.bavail * disk.bsize < open + SPARE) throw new Problem(507, `${r.name} needs ${Math.ceil(open / 1024 ** 3)} GB, but only ${Math.floor((disk.bavail * disk.bsize) / 1024 ** 3)} GB are free on that disk. Free some space first.`);
      const state: FilmDownload = { done: jobs.reduce((a, j) => a + j.has, 0), total: jobs.reduce((a, j) => a + j.f.bytes, 0), speed: null, file: jobs[0].f.name, checking: false, error: null }, stop = new AbortController(); failed.delete(id);
      const finished = (async () => {
        try { for (const { f, folder } of jobs) { state.file = f.name; await bring(f, folder, state, stop.signal); } } catch (error) {
          if (!stop.signal.aborted) { failed.set(id, { ...state, checking: false, speed: null, error: error instanceof Problem ? error.message : 'The download stopped. Continue when you are ready. What is already here is kept.' }); if (!(error instanceof Problem)) console.error(error); }
        } finally { active.delete(id); filmer.again(); await tell(true); }
      })();
      active.set(id, { stop, state, finished }); return status();
    },
    async cancel(id: string): Promise<FilmStatus> { const work = active.get(id); work?.stop.abort(); await work?.finished; failed.delete(id); return status(); },
    async stop(): Promise<void> { for (const w of active.values()) w.stop.abort(); await Promise.allSettled([...active.values()].map((w) => w.finished)); },
  };
}
export type Fetcher = ReturnType<typeof createFetcher>;
