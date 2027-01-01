/** Puts the parts together and maps them to addresses. Each route checks its input, calls one function and answers. */
import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z, ZodError } from 'zod';
import type { Asset, Job, ServerStatus } from '../src/engine/types.ts';
import { createAuth, privateNamesOnly, sameOriginOnly } from './auth.ts';
import { createClaude } from './claude.ts';
import type { Config } from './config.ts';
import { openDatabase } from './db.ts';
import { createDirector, PlanBody, PromptBody } from './director.ts';
import { createEvents } from './events.ts';
import { createCatalogue, TASKS } from './fal/catalogue.ts';
import { createFal, FalProblem } from './fal/client.ts';
import { createSite, sendFile } from './files.ts';
import { createJobs, GenerateBody } from './jobs.ts';
import { createKeys, type Provider } from './keys.ts';
import { findTools, isPlainH264, toH264, type Tools } from './media.ts';
import { Problem } from './problem.ts';
import { createSpeech, SpeechBody } from './speech.ts';
import { createStock, StockImport, StockQuery } from './stock.ts';
import { createProjects, createStore } from './store.ts';
import { createWriter, IdeasBody, PostBody, StoryBody } from './story.ts';
import { createThumbs, isThumbHost } from './thumbs.ts';

const CSP = [
  `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval' blob:`, `worker-src 'self' blob:`, `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' blob: data:`, `media-src 'self' blob: data:`, `font-src 'self' data:`, `connect-src 'self' blob: data:`,
  `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`,
].join('; ');

/** Isolation is what lets the page use shared memory for fast depth estimation. */
const HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};

const Login = z.object({ password: z.string().max(1000) });
const KeyValue = z.string().max(1000).nullable().optional();
const SaveKeys = z.object({ fal: KeyValue, claude: KeyValue, elevenlabs: KeyValue, pexels: KeyValue });
const ListAssets = z.object({ kind: z.enum(['image', 'video']).optional(), before: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).optional() });
const ListModels = z.object({ task: z.enum(TASKS).optional(), q: z.string().max(200).optional() });
const Rename = z.object({ name: z.string().trim().min(1, 'Enter a name.').max(300) });
const SaveProject = z.object({ name: z.string().max(300), data: z.unknown().optional() });
const ProjectId = z.string().regex(/^[\w-]{1,64}$/, 'That is not a project id. Use letters, digits, "-" and "_".');
const Meta = z.object({ width: z.number().optional(), height: z.number().optional(), duration: z.number().optional(), recipe: z.unknown().optional() });

async function bodyOf<T>(c: Context, shape: z.ZodType<T>): Promise<T> {
  const body = await c.req.json().catch(() => { throw new Problem(400, 'The request is not valid JSON.'); });
  return shape.parse(body);
}

function headerText(c: Context, name: string): string {
  try { return decodeURIComponent(c.req.header(name) ?? ''); } catch { throw new Problem(400, `The ${name} header must be URI-encoded.`); }
}

/** An empty query value means the same as leaving it out. */
const queryOf = <T>(c: Context, shape: z.ZodType<T>): T => shape.parse(Object.fromEntries(Object.entries(c.req.query()).filter(([, value]) => value !== '')));

function validationSentence(error: ZodError): string {
  const issue = error.issues[0], where = issue.path.join('.');
  return /^(Invalid|Too|Unrecognized|Expected)/.test(issue.message) && where ? `The value of "${where}" is not valid. ${issue.message}.` : issue.message;
}

export interface AppOptions { config: Config; env?: NodeJS.ProcessEnv; tools?: Tools; claudeUrl?: string }

export function createApp({ config, env = process.env, tools: given, claudeUrl }: AppOptions) {
  mkdirSync(config.data, { recursive: true, mode: 0o700 });
  let found: Promise<Tools> | undefined;
  const tools = () => (found ??= given ? Promise.resolve(given) : findTools(env));
  const cache = path.join(config.data, 'cache');

  const db = openDatabase(path.join(config.data, 'keygrip.db'));
  const keys = createKeys(path.join(config.data, 'keys.json'), env);
  const store = createStore(db, config.data, tools);
  const projects = createProjects(db);
  const auth = createAuth(db, config.password);
  const events = createEvents();
  const catalogue = createCatalogue({ apiUrl: `${config.fal.api}/v1/models`, schemaUrl: `${config.fal.schema}/api/openapi/queue/openapi.json`, dir: path.join(cache, 'models') });
  const fal = createFal({ queue: config.fal.queue, rest: config.fal.rest, key: () => keys.get('fal') });
  const jobs = createJobs({ db, store, catalogue, fal, keys, events, config });
  const claude = createClaude(() => keys.get('claude'), claudeUrl);
  const director = createDirector(claude), writer = createWriter(claude);
  const stock = createStock({ urls: config.stock, pexelsKey: () => keys.get('pexels'), store, maxBytes: config.maxUpload });
  const speech = createSpeech({ url: config.elevenlabs, key: () => keys.get('elevenlabs'), dir: path.join(cache, 'speech') });
  const thumb = createThumbs(path.join(cache, 'thumbs'), (address) => isThumbHost(address) || stock.isPicture(address));
  const site = createSite(config.dist);

  const app = new Hono();

  app.onError((error, c) => {
    const answer = (status: number, message: string) => c.json({ error: message }, status as ContentfulStatusCode);
    if (error instanceof ZodError) return answer(400, validationSentence(error));
    // To the browser, 401 means "ask for the studio password". A rejected provider key is something else.
    if (error instanceof FalProblem && (error.status === 401 || error.status === 403)) return answer(502, error.message);
    if (error instanceof Problem) return answer(error.status, error.message);
    if (!c.req.raw.signal.aborted) console.error(`${c.req.method} ${c.req.path}:`, keys.redact(error.stack ?? error.message));
    return answer(500, 'Something went wrong inside Keygrip. The server log has the details.');
  });

  app.use(async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(HEADERS)) c.res.headers.set(name, value);
    if (c.req.path.startsWith('/api/') && !c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
  });
  app.use(privateNamesOnly(config.password, config.allowedHosts), sameOriginOnly);

  const jsonLimit = bodyLimit({ maxSize: 16 * 1024 * 1024, onError: () => { throw new Problem(413, 'This request is too large.'); } });
  app.use('/api/*', (c, next) => (c.req.method === 'POST' && c.req.path === '/api/assets' ? next() : jsonLimit(c, next)));

  /* ---- Open to everyone ---- */

  app.get('/api/status', (c) => {
    const open = auth.open(c), has = (provider: Provider) => open && keys.get(provider) !== null;
    return c.json({ version: config.version, fal: has('fal'), claude: has('claude'), elevenlabs: has('elevenlabs'), pexels: has('pexels'), locked: !open } satisfies ServerStatus);
  });
  app.post('/api/login', async (c) => {
    auth.login(c, (await bodyOf(c, Login)).password);
    return c.json({ ok: true });
  });

  app.use('/api/*', auth.require);
  app.use('/media/*', auth.require);

  /* ---- Keys ---- */

  app.get('/api/keys', (c) => c.json(keys.describe()));
  app.put('/api/keys', async (c) => {
    keys.save(await bodyOf(c, SaveKeys));
    jobs.pump();
    return c.json(keys.describe());
  });

  /* ---- Library ---- */

  app.get('/api/assets', (c) => c.json(store.list(queryOf(c, ListAssets))));
  app.post('/api/assets', async (c) => {
    const body = c.req.raw.body;
    if (!body) throw new Problem(400, 'The file is empty.');
    const origin = z.enum(['upload', 'render'], 'x-origin must be "upload" or "render".').parse(c.req.header('x-origin') ?? 'upload');
    const text = headerText(c, 'x-meta');
    let meta: z.infer<typeof Meta> = {};
    if (text) { try { meta = Meta.parse(JSON.parse(text)); } catch { throw new Problem(400, 'The x-meta header is not valid.'); } }
    const asset = await store.ingest(body, { name: headerText(c, 'x-name'), origin, recipe: meta.recipe, hint: meta }, config.maxUpload, Number(c.req.header('content-length') ?? 0));
    return c.json(asset, 201);
  });
  app.get('/api/assets/:id', (c) => c.json(store.need(c.req.param('id'))));
  app.patch('/api/assets/:id', async (c) => c.json(store.rename(c.req.param('id'), (await bodyOf(c, Rename)).name)));
  app.delete('/api/assets/:id', async (c) => { await store.remove(c.req.param('id')); return c.body(null, 204); });

  app.post('/api/assets/:id/h264', async (c) => {
    const asset = store.need(c.req.param('id')), source = store.fileOf(asset.id)!;
    if (asset.kind !== 'video') throw new Problem(400, 'Only videos can be converted to H.264.');
    if (asset.mime === 'video/mp4' && await isPlainH264(source, await tools())) return c.json(asset);
    const target = store.tempFile();
    try {
      await toH264(source, target, await tools(), c.req.raw.signal);
      return c.json(await store.adopt(target, { name: asset.name, origin: asset.origin, recipe: asset.recipe, hint: asset }), 201);
    } finally { await rm(target, { force: true }); }
  });

  app.get('/media/:id', (c) => {
    const asset: Asset = store.need(c.req.param('id'));
    const extension = path.extname(store.fileOf(asset.id)!), download = c.req.query('download') === '1';
    const plain = `${asset.name.replace(/[^\x20-\x7e]|["\\/%]/g, '_')}${extension}`;
    return sendFile(c.req.raw, store.fileOf(asset.id)!, {
      'Content-Type': asset.mime, 'Cache-Control': 'private, max-age=31536000, immutable',
      ...(download ? { 'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(asset.name + extension).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`)}` } : {}),
    });
  });

  /* ---- Projects ---- */

  app.get('/api/projects', (c) => c.json({ projects: projects.list() }));
  app.get('/api/projects/:id', (c) => c.json(projects.get(c.req.param('id'))));
  app.put('/api/projects/:id', async (c) => {
    const id = ProjectId.parse(c.req.param('id')), { name, data } = await bodyOf(c, SaveProject);
    return c.json(projects.save(id, name, data ?? null));
  });
  app.delete('/api/projects/:id', (c) => { projects.remove(c.req.param('id')); return c.body(null, 204); });

  /* ---- Models and generation ---- */

  app.get('/api/models', async (c) => { const { task, q } = queryOf(c, ListModels); return c.json(await catalogue.list(task, q)); });
  app.get('/api/models/detail', async (c) => c.json(await catalogue.detail(c.req.query('id') ?? '')));
  app.get('/api/thumb', async (c) => {
    const { bytes, mime } = await thumb(c.req.query('url') ?? '');
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': mime, 'Cache-Control': 'private, max-age=604800, immutable' });
  });

  app.post('/api/generate', async (c) => c.json(await jobs.generate(await bodyOf(c, GenerateBody)) satisfies Job, 202));
  app.get('/api/jobs', (c) => c.json({ jobs: jobs.list() }));
  app.get('/api/jobs/:id', (c) => c.json(jobs.get(c.req.param('id'))));
  app.post('/api/jobs/:id/cancel', async (c) => c.json(await jobs.cancel(c.req.param('id'))));
  app.delete('/api/jobs/:id', async (c) => { await jobs.remove(c.req.param('id')); return c.body(null, 204); });
  app.get('/api/events', () => events.open());

  /* ---- Director ---- */

  app.post('/api/director', async (c) => c.json(await director.plan(await bodyOf(c, PlanBody), c.req.raw.signal)));
  app.post('/api/director/prompt', async (c) => c.json(await director.prompt(await bodyOf(c, PromptBody), c.req.raw.signal)));

  /* ---- Stories ---- */

  app.post('/api/story', async (c) => c.json(await writer.story(await bodyOf(c, StoryBody), c.req.raw.signal)));
  app.post('/api/story/ideas', async (c) => c.json(await writer.ideas(await bodyOf(c, IdeasBody), c.req.raw.signal)));
  app.post('/api/story/post', async (c) => c.json(await writer.post(await bodyOf(c, PostBody), c.req.raw.signal)));

  app.get('/api/stock', async (c) => c.json(await stock.search(queryOf(c, StockQuery))));
  app.post('/api/stock/import', async (c) => c.json(await stock.bring(await bodyOf(c, StockImport), c.req.raw.signal) satisfies Asset, 201));

  app.get('/api/speech/voices', async (c) => c.json(await speech.voices()));
  app.get('/api/speech/voices/:id/preview', async (c) => c.body(new Uint8Array(await speech.preview(c.req.param('id'))), 200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=86400' }));
  app.post('/api/speech', async (c) => c.json(await speech.speak(await bodyOf(c, SpeechBody))));

  /* ---- The app itself ---- */

  app.all('/api/*', (c) => { throw new Problem(404, `There is no ${c.req.method} ${c.req.path} in this version of Keygrip.`); });
  app.get('*', (c) => site(c.req.raw, CSP));

  return {
    fetch: app.fetch,
    request: app.request,
    /** Resumes unfinished generations, finds ffmpeg and loads the model lists. Call it once the server is listening. */
    start() { void tools(); void catalogue.warm(); jobs.start(); },
    async stop() { events.close(); await jobs.stop(); db.close(); },
  };
}
export type App = ReturnType<typeof createApp>;
