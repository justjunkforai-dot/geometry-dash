/** fal's public model list and model schemas: cached on disk, filtered to what the studio can use, best models first. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelDetail, ModelSummary, Task } from '../../src/engine/types.ts';
import { sleep } from '../net.ts';
import { Problem } from '../problem.ts';
import { thumbUrl } from '../thumbs.ts';
import { describe, tidy, type DetailExtras, type OpenApi } from './schema.ts';

export const TASKS: Task[] = ['text-to-image', 'image-to-image', 'text-to-video', 'image-to-video'];
export const MODEL_ID = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w.-]+(?:\/[\w.-]+)+$/;

export interface RawModel {
  endpoint_id: string;
  retires_at?: string | null;
  metadata: {
    display_name?: string; category?: string; description?: string; status?: string; tags?: string[];
    thumbnail_url?: string | null; date?: string; kind?: string | null;
  };
}

/* ---- Curation: rules, not a list of models, because the catalogue changes every week ---- */

/** In the order a video maker would look for them. */
const FAMILIES: { name: string; maker: string; test: RegExp }[] = [
  { name: 'Kling', maker: 'Kling', test: /kling/ },
  { name: 'Seedance', maker: 'ByteDance', test: /seedance/ },
  { name: 'Veo', maker: 'Google', test: /(^|\/)veo-?\d/ },
  { name: 'Wan', maker: 'Alibaba', test: /(^|\/)wan[/-]/ },
  { name: 'MiniMax', maker: 'MiniMax', test: /minimax|hailuo/ },
  { name: 'Gemini Omni', maker: 'Google', test: /gemini-omni/ },
  { name: 'Runway', maker: 'Runway', test: /runway/ },
  { name: 'Sora', maker: 'OpenAI', test: /(^|\/)sora/ },
  { name: 'Grok Imagine', maker: 'xAI', test: /grok-imagine/ },
  { name: 'FLUX', maker: 'Black Forest Labs', test: /(^|\/)flux/ },
  { name: 'Luma', maker: 'Luma', test: /(^|\/)luma/ },
  { name: 'Muse', maker: 'Meta', test: /(^|\/)muse-/ },
  { name: 'HappyWan', maker: 'Alibaba', test: /happy-wan/ },
  { name: 'PixVerse', maker: 'PixVerse', test: /pixverse/ },
  { name: 'Vidu', maker: 'Vidu', test: /(^|\/)vidu/ },
  { name: 'LTX', maker: 'Lightricks', test: /(^|\/)ltxv?-/ },
  { name: 'Nano Banana', maker: 'Google', test: /nano-banana/ },
  { name: 'GPT Image', maker: 'OpenAI', test: /gpt-image/ },
  { name: 'Seedream', maker: 'ByteDance', test: /seedream/ },
  { name: 'Ideogram', maker: 'Ideogram', test: /ideogram/ },
  { name: 'Recraft', maker: 'Recraft', test: /recraft/ },
  { name: 'Imagen', maker: 'Google', test: /(^|\/)imagen/ },
  { name: 'Krea', maker: 'Krea', test: /(^|\/)krea[/-]/ },
  { name: 'Qwen Image', maker: 'Alibaba', test: /qwen-image/ },
  { name: 'MAI Image', maker: 'Microsoft', test: /mai-image/ },
  { name: 'Gemini Image', maker: 'Google', test: /gemini/ },
  { name: 'Hunyuan', maker: 'Tencent', test: /hunyuan/ },
];
const IMAGE_FIRST = ['Nano Banana', 'GPT Image', 'FLUX', 'Seedream', 'Ideogram', 'Recraft', 'Grok Imagine', 'Imagen', 'Krea', 'Qwen Image', 'Muse', 'MAI Image', 'Kling', 'Wan', 'MiniMax'];
/** Families that also make pictures, but are not what makes them known. */
const NEVER_FEATURED = ['Gemini Image', 'Hunyuan'];

const VENDORS: Record<string, string> = {
  'sand-ai': 'Sand AI', heygen: 'HeyGen', veed: 'VEED', bria: 'Bria', microsoft: 'Microsoft', meta: 'Meta', alibaba: 'Alibaba', google: 'Google',
  bytedance: 'ByteDance', openai: 'OpenAI', xai: 'xAI', blackforestlabs: 'Black Forest Labs', lightricks: 'Lightricks', tbc: 'TBC', 'fal-ai': 'fal', 'rundiffusion-fal': 'RunDiffusion',
};

/** Listed under our four tasks but doing another job, or needing inputs the studio does not have (a voice, a mask, a 3D file). Never shown. */
const OTHER_JOBS = new RegExp([
  'lip-?sync|avatar|omnihuman|fabric|talking|live-portrait|digital-twin|identity-to-video|video-agent|creatify',
  'upscal|upsample|esrgan|aura-sr|seedvr|image-sr|increase-resolution|sharpen|denoise|deblur|restor|codeformer|ddcolor|nafnet|topaz',
  'ffmpeg|-utilities|imageutils|preprocessor|post-processing|smart-resize|workflow',
  'background|rmbg|rembg|birefnet|feynobg|/ben/|segment|(^|/)sam-?\\d|evf-sam|florence|moondream|detect|ocr|perception|marigold|dwpose|depth|rgbd',
  'train|finetun|vector|svg|layer|erase|eraser|object-removal|text-removal|inpaint|/fill|mask|outpaint|expand|reframe|genfill|extract',
  'try-?on|/vto|face-?swap|pixverse/swap|product-dimensions|product-holding|embed-product',
  '(^|/)(film|rife)$|patina|material|relief|tiling|iris360|illusion|realtime|/stream$|controlnet|differential|inversion|-pulid|iclight',
].join('|'));

/** Useful, but not what someone means by this task. Shown only when searched for. */
const SIDE_ROADS = new RegExp([
  'reference-to-|subject-reference|ingredient|template-to|first-last-frame|start-end|keyframes|flf2v|transition|effects?(/|$)|camera-controls|/loop$|looping',
  'lora|gallery|image-apps|image-editing|redux|remix|reimagine|product-shot|product-photo|long-image|character|/style(/|$)|structured|multiple-angles',
  'flux-general|colorize|relight|restyle|reseason|/blend$|_by_text|rewrite_text|sketch_to',
].join('|'));

/** Cheaper, faster, regional or unfinished editions. The main edition represents the family. */
const EDITION = /(^|[/-])(us|turbo|lite|flash|fast|mini|draft|preview|distilled|instant|highspeed|small|medium|klein|schnell|dev|prime|standard|quality|utility|4k|480p|540p)(?=[/-]|$)/;

const familyOf = (id: string) => FAMILIES.find((f) => f.test.test(id));
const isImageTask = (task: Task) => task.endsWith('-image');
const DAY = 86_400_000;

function makerOf(id: string): string {
  const vendor = id.split('/')[0];
  return familyOf(id)?.maker ?? VENDORS[vendor] ?? vendor.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** 3.1 for "veo3.1", 2.5 for "wan-25-preview" (the dot is sometimes dropped), 0 when there is none. */
function versionOf(id: string, family: RegExp): number {
  const from = id.slice(Math.max(0, id.search(family)));
  let version = Number(/(?:[a-z]|[/-])(\d+(?:\.\d+)?)/.exec(from)?.[1] ?? 0);
  while (version >= 10) version /= 10;
  return version;
}

const TASK_WORDS = /\(?\b(?:(?:text|image)[ -]to[ -](?:image|video)|first[ /](?:frame )?last frame to video|text-to-(?:image|video))\b\)?/gi;
const TASK_SEGMENT = /^(text|image)-to-(image|video)$|^(edit|edit-image|generate)$/;
const TIERS = ['turbo', 'max', 'pro', 'lite', 'flash', 'fast', 'mini', 'standard', 'draft', 'distilled', 'highspeed', 'large', 'medium', 'small', 'us', '4k'];
const BRANDS = ['FLUX', 'LTX', 'GPT', 'US', 'HeyGen', 'MiniMax', 'PixVerse', 'SDXL', 'LongCat', 'FramePack', 'HiDream', '4K'];

function titled(words: string[]): string {
  const text = words.filter((w, i) => w && w.toLowerCase() !== words[i - 1]?.toLowerCase()).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    .replace(/\b(Veo|FLUX)\.?(?=\d)/gi, '$1 ');
  return BRANDS.reduce((all, brand) => all.replace(new RegExp(`\\b${brand}\\b`, 'gi'), brand), text);
}

/** Many entries are just called "Kling Video" or "Wan". The id always says which one it is. */
function nameFromId(id: string): string {
  const [vendor, ...rest] = id.split('/');
  const parts = rest.filter((s) => !TASK_SEGMENT.test(s));
  if (!parts.length || /^v?\d/.test(parts[0])) parts.unshift(vendor);
  return titled(parts.flatMap((p) => p.split(/[-_]/)).map((w) => (/^v\d/.test(w) ? w.slice(1) : /^(\d|[a-z]\d)/.test(w) ? w.toUpperCase() : w)));
}

function nameOf(model: RawModel): string {
  const id = model.endpoint_id;
  const shown = (model.metadata.display_name ?? '').replace(TASK_WORDS, ' ').replace(/\([^)]*\)/g, ' ').replace(/[[\]]/g, ' ')
    .replace(/\b(image )?(edit|editing|api)\s*$/i, ' ').replace(/\bvideo (?=v?\d)/i, '').replace(/\bv(?=\d)/gi, '').replace(/^bytedance (?=see)/i, '')
    .replace(/[\s:-]+$/, '').split(/\s+/).filter(Boolean);
  const text = shown.join(' ');
  const says = (tier: string) => new RegExp(`\\b${tier}\\b`, 'i');
  // Some entries were copied from a sibling and still carry its name, so the id wins when they disagree.
  const wrongTier = (says('pro').test(text) && says('standard').test(id)) || (says('standard').test(text) && /\/pro\b/.test(id));
  if (!text || wrongTier || /^\d/.test(text) || (!/\d/.test(text) && /\d/.test(id))) return nameFromId(id);
  const brand = familyOf(id)?.name === 'MiniMax' && !/minimax|hailuo/i.test(text) ? ['MiniMax'] : [];
  const tiers = id.split(/[/-]/).filter((part) => TIERS.includes(part) && !says(part).test(text));
  return titled([...brand, ...shown, ...tiers]);
}

/** Names must tell models apart, so any name used twice is replaced by the one in the id. */
function namesFor(raw: RawModel[]): Map<string, string> {
  const uses = new Map<string, number>();
  for (const m of raw) uses.set(nameOf(m), (uses.get(nameOf(m)) ?? 0) + 1);
  return new Map(raw.map((m) => [m.endpoint_id, uses.get(nameOf(m)) === 1 ? nameOf(m) : nameFromId(m.endpoint_id)]));
}

const toSummary = (m: RawModel, task: Task, names: Map<string, string>): ModelSummary => ({
  id: m.endpoint_id, name: names.get(m.endpoint_id) ?? nameFromId(m.endpoint_id), task, maker: makerOf(m.endpoint_id),
  description: tidy(m.metadata.description ?? '', 280), thumbnail: thumbUrl(m.metadata.thumbnail_url), date: m.metadata.date ?? '',
});

export interface ModelList { models: ModelSummary[]; featured: number }

/** Filters, names and orders one task's models. The first `featured` entries are the flagships, one per family. */
export function curate(raw: RawModel[], task: Task, query = '', now = Date.now()): ModelList {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const retires = (m: RawModel) => (m.retires_at ? Date.parse(m.retires_at) : Infinity);
  const usable = raw.filter((m) => MODEL_ID.test(m.endpoint_id) && !OTHER_JOBS.test(m.endpoint_id) && retires(m) > now
    && (m.metadata.status ?? 'active') === 'active' && (m.metadata.kind ?? 'inference') === 'inference');
  const main = words.length ? usable : usable.filter((m) => !SIDE_ROADS.test(m.endpoint_id));

  const families = isImageTask(task) ? IMAGE_FIRST.map((name) => FAMILIES.find((f) => f.name === name)!) : FAMILIES.filter((f) => !NEVER_FEATURED.includes(f.name));
  const day = (m: RawModel) => (m.metadata.date ?? '').slice(0, 10);
  const edition = (m: RawModel) => Number(EDITION.test(m.endpoint_id)) + Number(SIDE_ROADS.test(m.endpoint_id));
  const flagships = families.flatMap((family) => main
    .filter((m) => familyOf(m.endpoint_id) === family && retires(m) > now + 30 * DAY)
    // Array.sort is stable, so ties keep fal's own order, which follows popularity.
    .sort((a, b) => edition(a) - edition(b) || versionOf(b.endpoint_id, family.test) - versionOf(a.endpoint_id, family.test) || day(b).localeCompare(day(a))).slice(0, 1));
  const rest = main.filter((m) => !flagships.includes(m));
  const ordered = [...flagships, ...rest.filter((m) => retires(m) === Infinity), ...rest.filter((m) => retires(m) !== Infinity)];

  const names = namesFor(raw);
  const models = ordered.map((m) => toSummary(m, task, names));
  if (!words.length) return { models, featured: flagships.length };

  const tags = new Map(raw.map((m) => [m.endpoint_id, (m.metadata.tags ?? []).join(' ')]));
  const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const byName = models.filter((m) => has(`${m.id} ${m.name} ${m.maker}`));
  const byText = models.filter((m) => !byName.includes(m) && has(`${m.id} ${m.name} ${m.maker} ${tags.get(m.id)} ${m.description}`));
  return { models: [...byName, ...byText], featured: 0 };
}

/* ---- Fetching and caching ---- */

/** How long to leave fal alone after a failed refresh. */
const REST = 5 * 60_000;

/** Answers from disk at once and refreshes behind the scenes, so the app opens instantly and survives an outage. */
function diskCache<T>(dir: string, maxAge: number) {
  const memory = new Map<string, { at: number; value: T }>();
  const loading = new Map<string, Promise<T>>();
  const resting = new Map<string, number>();
  const file = (key: string) => path.join(dir, `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`);

  const refresh = (key: string, load: () => Promise<T>): Promise<T> => {
    const running = loading.get(key);
    if (running) return running;
    const work = (async () => {
      const value = await load();
      const entry = { at: Date.now(), value };
      await mkdir(dir, { recursive: true });
      const temp = `${file(key)}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(entry)).then(() => rename(temp, file(key))).catch((error) => console.warn('Could not write the model cache:', error.message));
      // Only now, or someone could be shown a list that a restart a moment later no longer has.
      memory.set(key, entry);
      return value;
    })().finally(() => loading.delete(key));
    loading.set(key, work);
    return work;
  };

  return async (key: string, load: () => Promise<T>): Promise<T> => {
    let entry = memory.get(key);
    if (!entry) {
      entry = await readFile(file(key), 'utf8').then(JSON.parse).catch(() => undefined);
      if (entry) memory.set(key, entry);
    }
    if (!entry) return refresh(key, load);
    if (Date.now() - entry.at > maxAge && Date.now() > (resting.get(key) ?? 0)) {
      refresh(key, load).catch((error) => {
        resting.set(key, Date.now() + REST);
        console.warn(`Using the saved model data. ${error.message}`);
      });
    }
    return entry.value;
  };
}

export interface CatalogueOptions { apiUrl: string; schemaUrl: string; dir: string; maxAge?: number; retryDelay?: number }

export function createCatalogue({ apiUrl, schemaUrl, dir, maxAge = 6 * 3600_000, retryDelay = 700 }: CatalogueOptions) {
  const lists = diskCache<RawModel[]>(dir, maxAge);
  const schemas = diskCache<OpenApi | null>(dir, maxAge);

  /** fal limits how fast its public addresses may be read, so a refusal is waited out a few times. */
  const getJson = async (url: URL) => {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } }).catch(() => null);
      if (response?.ok) return response.json();
      await response?.body?.cancel();
      if (response && response.status < 500 && response.status !== 429) return null;
      // Without a connection there is nothing to wait for.
      if (attempt === (response ? 4 : 2)) {
        throw new Problem(502, response ? `fal.ai is not answering right now (${response.status}). Try again in a minute.`
          : 'Could not reach fal.ai to load the models. Check your internet connection and try again.');
      }
      await sleep(Math.min(Number(response?.headers.get('retry-after')) * 1000 || retryDelay * 2 ** attempt, 10_000));
    }
  };

  /** One list at a time keeps the first start under the limit. */
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(task: () => Promise<T>): Promise<T> => {
    const turn = line.then(task, task);
    line = turn.catch(() => {});
    return turn;
  };

  const fetchList = async (task: Task): Promise<RawModel[]> => {
    const all: RawModel[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 30; page++) {
      const url = new URL(apiUrl);
      url.search = new URLSearchParams({ category: task, status: 'active', limit: '100', ...(cursor ? { cursor } : {}) }).toString();
      const body = await getJson(url);
      if (!Array.isArray(body?.models)) throw new Problem(502, 'fal.ai answered with a model list this version cannot read. Update Keygrip.');
      for (const { endpoint_id, retires_at, metadata = {} } of body.models as RawModel[]) {
        const { display_name, category, description, status, tags, thumbnail_url, date, kind } = metadata;
        all.push({ endpoint_id, retires_at, metadata: { display_name, category, description, status, tags, thumbnail_url, date, kind } });
      }
      cursor = body.has_more ? body.next_cursor : null;
      if (!cursor) break;
    }
    return all;
  };

  const raw = (task: Task) => lists(`models:${apiUrl}:${task}`, () => inLine(() => fetchList(task)));

  const list = async (task?: Task, query?: string): Promise<ModelList> => {
    if (task) return curate(await raw(task), task, query);
    const parts = await Promise.all(TASKS.map(async (t) => curate(await raw(t), t, query)));
    return { models: parts.flatMap((p) => p.models), featured: 0 };
  };

  const schema = async (id: string): Promise<OpenApi> => {
    if (!MODEL_ID.test(id)) throw new Problem(400, 'That is not a model id. It should look like "maker/model".');
    const url = new URL(schemaUrl);
    url.searchParams.set('endpoint_id', id);
    const doc = await schemas(`schema:${url}`, () => getJson(url));
    // fal answers `null` for models it lists but has stopped documenting.
    if (!doc?.paths) throw new Problem(404, `fal.ai has no description for "${id}", so its controls cannot be built. Choose another model.`);
    return doc;
  };

  const summary = async (id: string): Promise<ModelSummary> => {
    for (const task of TASKS) {
      const all = await raw(task).catch(() => []);
      const found = all.find((m) => m.endpoint_id === id);
      if (found) return toSummary(found, task, namesFor(all));
    }
    // Not listed, or the lists cannot be loaded right now. The schema names its own category.
    const { category, thumbnailUrl, about } = (await schema(id)).info?.['x-fal-metadata'] ?? {};
    if (!TASKS.includes(category)) throw new Problem(404, `"${id}" does not make pictures or videos from a prompt. Choose a model from the list.`);
    return toSummary({ endpoint_id: id, metadata: { description: about, thumbnail_url: thumbnailUrl } }, category, new Map());
  };

  const detail = async (id: string): Promise<ModelDetail & DetailExtras> => {
    const doc = await schema(id);
    return describe(doc, await summary(id));
  };

  /** Loads the lists ahead of the first visit. */
  const warm = async () => { try { for (const task of TASKS) await raw(task); } catch (error) { console.warn((error as Error).message); } };

  return { list, schema, summary, detail, warm };
}

export type Catalogue = ReturnType<typeof createCatalogue>;
