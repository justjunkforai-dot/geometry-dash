/**
 * Generations. A job is one request from the user; a run is one request to fal (several when a model makes one result at a time), or one
 * picture by a model on this computer. Everything needed to continue is saved before and after each step, so a restart picks up where it
 * stopped and never pays twice.
 */
import { Readable } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { Asset, GenerateRequest, Job, JobStatus } from '../src/engine/types.ts';
import type { Config } from './config.ts';
import type { Events } from './events.ts';
import { MODEL_ID, TASKS, type Catalogue } from './fal/catalogue.ts';
import { FalProblem, type Fal, type Ticket } from './fal/client.ts';
import { buildInput, collectOutputs, splitCount, type InputFiles, type OpenApi, type Output } from './fal/schema.ts';
import type { Keys } from './keys.ts';
import { fetchAllowed, sleep } from './net.ts';
import { isFilmModel, type Filmer } from './filmer.ts';
import { isLocalModel, type Painter } from './painter.ts';
import { Problem } from './problem.ts';
import { newId, type Store } from './store.ts';

interface Run {
  count: number;
  state: 'waiting' | 'sending' | 'queued' | 'running' | 'saving' | 'done';
  ticket: Ticket | null;
  /** Results already in the library, so a restart does not save them twice. */
  saved: number;
  error: string | null;
  /** Chosen here for models on this computer, so that the picture can be made again. */
  seed?: number;
}

interface Entry {
  id: string; status: JobStatus; request: GenerateRequest; modelName: string; position: number | null; log: string;
  error: string | null; assets: string[]; runs: Run[]; createdAt: number; finishedAt: number | null;
}

interface Row {
  id: string; status: JobStatus; request: string; model_name: string; position: number | null; log: string;
  error: string | null; assets: string; runs: string; created: number; finished: number | null;
}

const text = (max: number) => z.string().max(max, `Keep this under ${max} characters.`);
const assetId = z.string().regex(/^[a-f0-9]{16}$/, 'That is not a file from the library.');

export const GenerateBody = z.object({
  model: z.string().max(200).regex(MODEL_ID, 'Choose a model.'),
  task: z.enum(TASKS),
  prompt: text(20_000).default(''),
  negative: text(5000).optional(),
  image: assetId.optional(),
  endImage: assetId.optional(),
  references: z.array(assetId).max(50).optional(),
  duration: text(20).optional(), aspect: text(40).optional(), resolution: text(40).optional(),
  audio: z.boolean().optional(),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  count: z.number().int().min(1, 'Ask for at least 1 result.').max(8, 'Ask for up to 8 results at a time.').optional(),
  params: z.record(z.string().max(100), z.union([text(5000), z.number(), z.boolean()])).optional(),
  focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
  for: z.object({ film: z.string().max(80), shot: z.string().max(80), source: z.string().max(200) }).optional(),
});

const FINISHED: JobStatus[] = ['done', 'failed', 'cancelled'];
const INTERRUPTED = 'Keygrip stopped while sending this request, so it may or may not have been charged. Check fal.ai/dashboard/requests before trying again.';
/** Models on this computer share one graphics card. */
const isOwn = (model: string) => isLocalModel(model) || isFilmModel(model);
const CANCELLED = Symbol('cancelled'), STOPPING = Symbol('stopping');
const MAX_RESULT = 4 * 1024 ** 3;

const toEntry = (r: Row): Entry => ({
  id: r.id, status: r.status, request: JSON.parse(r.request), modelName: r.model_name, position: r.position, log: r.log,
  error: r.error, assets: JSON.parse(r.assets), runs: JSON.parse(r.runs), createdAt: r.created, finishedAt: r.finished,
});

/** "A fox running through snow at dawn" makes a better name than a random number. */
function titleFor(request: GenerateRequest, modelName: string, place: number): string {
  const words = request.prompt.replace(/\s+/g, ' ').trim();
  const short = words.length <= 60 ? words : words.slice(0, 60).replace(/\s+\S*$/, '');
  return `${short.replace(/[\s.,;:!?-]+$/, '') || modelName}${place > 1 ? ` ${place}` : ''}`;
}

export interface JobDeps { db: DatabaseSync; store: Store; catalogue: Catalogue; fal: Fal; keys: Keys; events: Events; config: Config; painter: Painter; filmer: Filmer }

export function createJobs({ db, store, catalogue, fal, keys, events, config, painter, filmer }: JobDeps) {
  const active = new Map<string, { entry: Entry; stop: AbortController; finished: Promise<void> }>();
  let waiting: string[] = [], stopping = false;

  const write = db.prepare(`INSERT INTO jobs (id, status, request, model_name, position, log, error, assets, runs, created, finished) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET status = excluded.status, position = excluded.position, log = excluded.log, error = excluded.error,
    assets = excluded.assets, runs = excluded.runs, finished = excluded.finished`);
  const find = (id: string): Entry | null => {
    const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Row | undefined;
    return active.get(id)?.entry ?? (row ? toEntry(row) : null);
  };
  const need = (id: string): Entry => {
    const entry = find(id);
    if (!entry) throw new Problem(404, 'This generation is no longer in the list.');
    return entry;
  };
  const toJob = (e: Entry): Job => ({
    id: e.id, status: e.status, request: e.request, modelName: e.modelName, position: e.position, log: e.log, error: e.error,
    assets: e.assets.map(store.get).filter((a): a is Asset => a !== null), createdAt: e.createdAt, finishedAt: e.finishedAt,
  });

  const shown = new Map<string, string>();
  const save = (e: Entry) => {
    write.run(e.id, e.status, JSON.stringify(e.request), e.modelName, e.position, e.log, e.error, JSON.stringify(e.assets), JSON.stringify(e.runs), e.createdAt, e.finishedAt);
    const job = toJob(e), now = JSON.stringify(job);
    if (shown.get(e.id) !== now) events.send('job', job);
    if (FINISHED.includes(e.status)) shown.delete(e.id); else shown.set(e.id, now);
  };
  const finish = (e: Entry, status: JobStatus, error: string | null = null) => {
    Object.assign(e, { status, error: error && keys.redact(error), position: null, log: '', finishedAt: Date.now() });
    save(e);
  };
  /** One status for the whole job, from the least advanced run that is moving. */
  const summarise = (e: Entry) => {
    const open = e.runs.filter((r) => r.state !== 'done'), started = open.length < e.runs.length;
    e.status = open.some((r) => r.state === 'running') ? 'running' : open.every((r) => r.state === 'saving') ? 'saving' : started ? 'running' : 'queued';
    if (e.status !== 'queued') e.position = null;
    save(e);
  };

  const sentence = (error: unknown): string => {
    if (error instanceof Problem) return error.message;
    console.error(keys.redact(error instanceof Error ? error.stack ?? error.message : String(error)));
    return 'Something went wrong inside Keygrip. The server log has the details.';
  };

  /* ---- The steps of a job ---- */

  const upload = async (request: GenerateRequest, signal: AbortSignal): Promise<InputFiles> => {
    const sent = new Map<string, Promise<string>>();
    const send = (id: string) => {
      const asset = store.get(id), file = store.fileOf(id);
      if (!asset || !file) throw new Problem(400, 'A picture used by this request was deleted. Choose it again.');
      // fal sees a neutral name: what people call their own files is nobody else's business.
      const work = sent.get(id) ?? fal.upload(file, asset.mime, `${id}.${asset.mime.split('/')[1]}`, signal);
      sent.set(id, work);
      return work;
    };
    const [image, endImage, ...references] = await Promise.all([request.image, request.endImage, ...(request.references ?? [])].map((id) => (id ? send(id) : undefined)));
    return { image, endImage, references: references.filter((url) => url !== undefined) };
  };

  const runRequest = (e: Entry, index: number): GenerateRequest => ({
    ...e.request, count: e.runs[index].count, ...(e.request.seed === undefined ? {} : { seed: e.request.seed + index }), ...(e.runs[index].seed === undefined ? {} : { seed: e.runs[index].seed }),
  });

  const sendRuns = async (e: Entry, doc: OpenApi, signal: AbortSignal) => {
    for (const run of e.runs) if (run.state === 'sending') Object.assign(run, { state: 'done', error: INTERRUPTED });
    if (!e.runs.some((r) => r.state === 'waiting')) return;
    const files = await upload(e.request, signal);
    for (const [index, run] of e.runs.entries()) {
      if (run.state !== 'waiting') continue;
      signal.throwIfAborted();
      const body = buildInput(doc, runRequest(e, index), files);
      run.state = 'sending';
      save(e);
      try {
        run.ticket = await fal.submit(e.request.model, body);
        run.state = 'queued';
      } catch (error) {
        // Whatever stopped this one (no balance, a bad setting) would stop the rest too.
        const reason = sentence(error);
        for (const r of e.runs) if (r.state === 'sending' || r.state === 'waiting') Object.assign(r, { state: 'done', error: reason });
      }
      save(e);
      if (signal.reason === CANCELLED && run.ticket) await fal.cancel(run.ticket).catch(() => false);
    }
  };

  const download = async (e: Entry, output: Output, index: number, signal: AbortSignal): Promise<Asset> => {
    const allowed = (url: string) => /^(https|data):/.test(url) || (URL.canParse(url) && new URL(url).origin === config.fal.queue);
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetchAllowed(output.url, allowed, AbortSignal.any([signal, AbortSignal.timeout(20 * 60_000)]));
        if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error(`The result answered with ${response.status}.`); }
        const { width, height, duration } = output;
        // Counted from the plan and not from what is there, because runs finish side by side.
        const place = e.runs.slice(0, index).reduce((sum, r) => sum + r.count, 0) + e.runs[index].saved + 1;
        return await store.ingest(response.body, { name: titleFor(e.request, e.modelName, place), origin: 'generated', recipe: { ...runRequest(e, index), count: 1 }, hint: { width, height, duration } }, MAX_RESULT);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof Problem) throw error.status === 415 ? new Problem(502, 'The model returned a file that is not a picture or video, so it was not saved.') : error;
        if (attempt === 3) throw new Problem(502, 'The result is ready but could not be downloaded. Find it at fal.ai/dashboard/requests, or try again.');
        await sleep(1000 * 2 ** attempt, signal);
      }
    }
  };

  /** Asks again after passing trouble (a dropped connection, a busy gateway): the work at fal continues either way. */
  const patiently = async <T>(ask: () => Promise<T>, tries: number, signal: AbortSignal): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try { return await ask(); } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof FalProblem) || !error.passing || attempt >= tries) throw error;
        await sleep(Math.min(config.poll.first * 2 ** attempt, 30_000), signal);
      }
    }
  };

  const follow = async (e: Entry, run: Run, index: number, signal: AbortSignal) => {
    const ticket = run.ticket!;
    try {
      for (let wait = config.poll.first; ; wait = Math.min(wait * 1.3, config.poll.max)) {
        const progress = await patiently(() => fal.progress(ticket, signal), 20, signal);
        if (run.state === 'done') return;
        if (progress.state === 'finished') break;
        if (Date.now() - e.createdAt > config.poll.deadline) throw new Problem(504, 'This has been running for more than two hours, so Keygrip stopped waiting. Look for it at fal.ai/dashboard/requests.');
        run.state = progress.state;
        e.position = progress.position;
        if (progress.log) e.log = keys.redact(progress.log);
        summarise(e);
        await sleep(wait, signal);
      }
      run.state = 'saving';
      summarise(e);
      const outputs = collectOutputs(await patiently(() => fal.result(ticket, signal), 4, signal));
      if (!outputs.length) throw new Problem(502, 'The model finished without returning a picture or video. Reword the prompt and try again.');
      for (const output of outputs.slice(run.saved)) {
        e.assets.push((await download(e, output, index, signal)).id);
        run.saved++;
        save(e);
      }
    } catch (error) {
      signal.throwIfAborted();
      run.error = sentence(error);
    }
    run.state = 'done';
    if (e.runs.some((r) => r.state !== 'done')) summarise(e); else save(e);
  };

  /** Pictures and clips by a model on this computer, one after the other. What a restart interrupted is simply made again: it costs nothing. */
  const paint = async (e: Entry, signal: AbortSignal) => {
    for (const [index, run] of e.runs.entries()) {
      if (run.state === 'done') continue;
      const request = runRequest(e, index), comfy = isFilmModel(request.model), film = comfy && request.task !== 'text-to-image', many = e.runs.length > 1, which = many ? `${film ? 'Clip' : 'Picture'} ${index + 1} of ${e.runs.length}` : film ? 'Filming' : 'Painting';
      Object.assign(run, { state: 'running' });
      e.log = which;
      summarise(e);
      try {
        const about = { name: titleFor(e.request, e.modelName, index + 1), origin: 'generated' as const, recipe: { ...request, count: 1 } };
        let asset: Asset;
        if (comfy) {
          const need = (id?: string) => { const file = id && store.fileOf(id); if (id && !file) throw new Problem(400, 'A picture used by this request was deleted. Choose it again.'); return file || undefined; };
          const words: Record<string, string> = { loading: 'getting the model ready', describing: 'writing out the description', finishing: 'finishing' };
          const clip = await filmer.film(request, { image: need(request.image), endImage: need(request.endImage), size: request.image ? store.get(request.image) ?? undefined : undefined }, (share, what) => { e.log = `${which}: ${words[what] ?? `${Math.round(share * 100)}%`}`; save(e); }, signal);
          asset = await store.ingest(clip.body, { ...about, hint: clip.hint }, MAX_RESULT);
        } else {
          const bytes = await painter.paint(request, (share) => { e.log = share ? `${which}: ${Math.round(share * 100)}%` : `${which}: getting the model ready`; save(e); }, signal);
          asset = await store.ingest(Readable.toWeb(Readable.from([bytes])) as ReadableStream<Uint8Array>, about, MAX_RESULT);
        }
        e.assets.push(asset.id);
        run.saved = 1;
      } catch (error) {
        signal.throwIfAborted();
        run.error = sentence(error);
        // An app that is gone or out of memory would fail the rest as well.
        if (error instanceof Problem && error.status !== 502) for (const other of e.runs) other.state = 'done';
      }
      run.state = 'done';
      save(e);
    }
  };

  const work = async (e: Entry, signal: AbortSignal) => {
    try {
      if (isOwn(e.request.model)) await paint(e, signal);
      else {
        await sendRuns(e, await catalogue.schema(e.request.model), signal);
        await Promise.all(e.runs.map((run, index) => (run.ticket && run.state !== 'done' ? follow(e, run, index, signal) : null)));
      }
      signal.throwIfAborted();
      const errors = [...new Set(e.runs.flatMap((r) => r.error ?? []))];
      if (!e.assets.length) finish(e, 'failed', errors.join(' ') || 'The model returned nothing. Try again.');
      else finish(e, 'done', errors.length ? `Only part of this worked. ${errors.join(' ')}` : null);
    } catch (error) {
      if (signal.reason === STOPPING) return;
      if (signal.reason === CANCELLED) finish(e, 'cancelled'); else finish(e, 'failed', sentence(error));
    }
  };

  /**
   * Starts as many waiting jobs as allowed. Without a key those for fal stay put, because the work they wait for may already be paid.
   * This computer paints and films one job at a time.
   */
  const pump = () => {
    for (const id of stopping ? [] : [...waiting]) {
      const entry = find(id), open = entry && !FINISHED.includes(entry.status);
      if (open) {
        const local = isOwn(entry.request.model), busy = [...active.values()].filter((other) => isOwn(other.entry.request.model) === local).length;
        if (local ? busy > 0 : busy >= config.concurrency || !keys.get('fal')) continue;
      }
      waiting = waiting.filter((other) => other !== id);
      if (!open) continue;
      const stop = new AbortController();
      const finished = work(entry, stop.signal).finally(() => { active.delete(id); pump(); });
      active.set(id, { entry, stop, finished });
    }
  };

  /* ---- What the API calls ---- */

  const cancel = async (id: string): Promise<Job> => {
    const entry = need(id), running = active.get(id);
    if (FINISHED.includes(entry.status)) return toJob(entry);
    if (!running && !entry.runs.some((r) => r.ticket)) {
      waiting = waiting.filter((other) => other !== id);
      finish(entry, 'cancelled');
      return toJob(entry);
    }
    const open = entry.runs.filter((r) => r.ticket && r.state !== 'done');
    const stopped = await Promise.all(open.map((r) => (r.state === 'saving' ? false : fal.cancel(r.ticket!))));
    if (stopped.includes(false)) {
      // Something already finished and is paid for, so it is collected like any other result. Only the rest stops.
      open.forEach((r, i) => { if (stopped[i]) Object.assign(r, { state: 'done', error: 'The rest was cancelled.' }); });
      save(entry);
      return toJob(entry);
    }
    if (running) {
      running.stop.abort(CANCELLED);
      await running.finished;
    } else {
      waiting = waiting.filter((other) => other !== id);
      finish(entry, 'cancelled');
    }
    return toJob(need(id));
  };

  const enqueue = (request: GenerateRequest, modelName: string, runs: Run[]): Job => {
    const entry: Entry = { id: newId(), status: 'queued', request, modelName, position: null, log: '', error: null, assets: [], runs, createdAt: Date.now(), finishedAt: null };
    save(entry);
    waiting.push(entry.id);
    pump();
    return toJob(entry);
  };

  return {
    async generate(input: GenerateRequest): Promise<Job> {
      const pictures = (request: GenerateRequest) => {
        for (const id of [request.image, request.endImage, ...(request.references ?? [])]) {
          if (id && store.get(id)?.kind !== 'image') throw new Problem(400, store.get(id) ? 'Only pictures can be used here. Choose a picture, or save a frame of the video first.' : 'A chosen picture is no longer in the library. Choose it again.');
        }
      };
      if (isOwn(input.model)) {
        const maker = isFilmModel(input.model) ? filmer : painter, { name, task } = await maker.check(input);
        pictures(input);
        return enqueue({ ...input, task }, name, Array.from({ length: input.count ?? 1 }, (): Run => ({ count: 1, state: 'waiting', ticket: null, saved: 0, error: null, ...(input.seed === undefined ? { seed: maker.seed() } : {}) })));
      }
      if (!keys.get('fal')) throw new Problem(409, 'Add your fal.ai key in Settings to generate with these models.');
      const [doc, summary] = await Promise.all([catalogue.schema(input.model), catalogue.summary(input.model)]);
      const request: GenerateRequest = { ...input, task: summary.task };
      pictures(request);
      const runs = splitCount(doc, request.task, request.count ?? 1).map((count): Run => ({ count, state: 'waiting', ticket: null, saved: 0, error: null }));
      // A rehearsal with stand-in addresses, so mistakes are reported now and not after a minute in a queue.
      const stand = (id?: string) => (id ? 'https://fal.media/picture.png' : undefined);
      buildInput(doc, { ...request, count: runs[0].count }, { image: stand(request.image), endImage: stand(request.endImage), references: request.references?.map(() => stand('x')!) });
      return enqueue(request, summary.name, runs);
    },
    list: (): Job[] => (db.prepare('SELECT * FROM jobs ORDER BY created DESC LIMIT 100').all() as unknown as Row[]).map((r) => toJob(active.get(r.id)?.entry ?? toEntry(r))),
    get: (id: string): Job => toJob(need(id)),
    cancel,
    async remove(id: string): Promise<void> {
      need(id);
      const running = active.get(id);
      await cancel(id).catch(() => null);
      if (running) { running.stop.abort(CANCELLED); await running.finished; }
      db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
      events.send('job-removed', { id });
    },
    pump,
    /** Continues what the last run of the server left unfinished. */
    start(): void {
      waiting = (db.prepare(`SELECT id FROM jobs WHERE status IN ('queued', 'running', 'saving') ORDER BY created`).all() as { id: string }[]).map((r) => r.id);
      pump();
    },
    async stop(): Promise<void> {
      stopping = true;
      for (const { stop } of active.values()) stop.abort(STOPPING);
      // A request being sent right now gets a moment to return its number, so it can be followed next time.
      await Promise.race([Promise.allSettled([...active.values()].map((a) => a.finished)), sleep(8000)]);
    },
  };
}
export type Jobs = ReturnType<typeof createJobs>;
