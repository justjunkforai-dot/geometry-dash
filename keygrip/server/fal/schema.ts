/**
 * Turns the OpenAPI document a model publishes into the controls the app shows, and a request from the app into
 * a body that document accepts. Pure functions: nothing here knows any model by name.
 */
import type { GenerateRequest, ModelDetail, ModelParam, ModelSummary, Task } from '../../src/engine/types.ts';
import { Problem } from '../problem.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = Record<string, any>;
export type OpenApi = Node;
type Scalar = string | number | boolean;

/** What the model picks when a control is left alone, and which inputs it cannot run without. */
export interface DetailExtras {
  defaults: { duration?: string; aspect?: string; resolution?: string; audio?: boolean };
  needs: ('prompt' | 'image' | 'endImage' | 'references')[];
  /** Most reference images in one request. 0 when the model takes none. */
  maxReferences: number;
}

/* ---- Reading the schema ---- */

/** One input property, with unions flattened: `anyOf: [integer, null]` is simply a nullable integer. */
interface Field {
  name: string;
  required: boolean;
  title: string;
  help: string;
  default: unknown;
  nullable: boolean;
  options: Scalar[];
  boolean: boolean;
  number: { integer: boolean; min: number; max: number; step: number } | null;
  text: boolean;
  maxLength: number;
  /** A list of strings (image addresses). Lists of objects are not something we can fill in. */
  list: { min: number; max: number } | null;
  /** Accepts `{ width, height }`. */
  size: boolean;
}

function deref(doc: OpenApi, node: Node | undefined, depth = 0): Node {
  if (!node || typeof node !== 'object' || depth > 16) return {};
  if (typeof node.$ref === 'string') {
    const { $ref, ...own } = node;
    const target = $ref.replace(/^#\//, '').split('/').reduce((at: Node | undefined, key: string) => at?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], doc);
    return deref(doc, { ...target, ...own }, depth + 1);
  }
  if (Array.isArray(node.allOf)) {
    const { allOf, ...own } = node;
    const merged = allOf.reduce((all: Node, part: Node) => {
      const next = deref(doc, part, depth + 1);
      return { ...all, ...next, properties: { ...all.properties, ...next.properties }, required: [...(all.required ?? []), ...(next.required ?? [])] };
    }, {});
    if (!Object.keys(merged.properties).length) delete merged.properties;
    return { ...merged, ...own };
  }
  return node;
}

/** Every non-null way a value may be written. */
function alternatives(doc: OpenApi, node: Node): { nodes: Node[]; nullable: boolean } {
  const here = deref(doc, node);
  const union: Node[] | undefined = here.anyOf ?? here.oneOf;
  if (union) {
    const parts = union.map((part) => alternatives(doc, part));
    return { nodes: parts.flatMap((p) => p.nodes), nullable: parts.some((p) => p.nullable) };
  }
  if (here.type === 'null') return { nodes: [], nullable: true };
  if (Array.isArray(here.type)) {
    return { nodes: here.type.filter((t: string) => t !== 'null').map((type: string) => ({ ...here, type })), nullable: here.type.includes('null') };
  }
  return { nodes: [here], nullable: here.nullable === true };
}

function inputSchema(doc: OpenApi): Node {
  for (const path of Object.values<Node>(doc.paths ?? {})) {
    const body = path?.post?.requestBody?.content?.['application/json']?.schema;
    if (body) return deref(doc, body);
  }
  const named = Object.entries<Node>(doc.components?.schemas ?? {}).find(([name]) => name.endsWith('Input'));
  return named ? deref(doc, named[1]) : {};
}

/** Many models state the limit only in words: "Up to 9 reference images". */
function statedLimit(help = ''): number {
  const match = /(?:up to|at most|maximum(?: of)?|max\.?)\s+(\d+)\s+(?:\w+\s+){0,2}(?:images?|references?|pictures?)\b/i.exec(help);
  return match ? Number(match[1]) : Infinity;
}

function readField(doc: OpenApi, name: string, node: Node, required: boolean): Field {
  const own = deref(doc, node);
  const { nodes, nullable } = alternatives(doc, node);
  const field: Field = {
    name, required, nullable,
    title: own.title ?? '', help: own.description ?? '', default: own.default ?? undefined,
    options: [], boolean: false, number: null, text: false, maxLength: Infinity, list: null, size: false,
  };
  for (const n of nodes) {
    const allowed: Scalar[] | undefined = n.const !== undefined ? [n.const] : n.enum;
    if (allowed) {
      for (const value of allowed) if (value !== null && !field.options.includes(value)) field.options.push(value);
    } else if (n.type === 'boolean') field.boolean = true;
    else if (n.type === 'integer' || n.type === 'number') {
      const integer = n.type === 'integer';
      const nudge = integer ? 1 : 0.01;
      field.number = {
        integer,
        min: n.minimum ?? (typeof n.exclusiveMinimum === 'number' ? n.exclusiveMinimum + nudge : -Infinity),
        max: n.maximum ?? (typeof n.exclusiveMaximum === 'number' ? n.exclusiveMaximum - nudge : Infinity),
        step: n.multipleOf ?? 0,
      };
    } else if (n.type === 'string') { field.text = true; field.maxLength = n.maxLength ?? Infinity; }
    else if (n.type === 'array') {
      const items = alternatives(doc, n.items ?? {}).nodes;
      if (items.some((i) => i.type === 'string' && !i.enum)) field.list = { min: n.minItems ?? 0, max: n.maxItems ?? statedLimit(own.description) };
    } else if (n.properties?.width && n.properties?.height) field.size = true;
  }
  return field;
}

function readFields(doc: OpenApi): Field[] {
  const input = inputSchema(doc);
  const properties: Node = input.properties ?? {};
  const required = new Set<string>(input.required ?? []);
  const order: string[] = input['x-fal-order-properties'] ?? [];
  const names = [...new Set([...order.filter((name) => name in properties), ...Object.keys(properties)])];
  return names.map((name) => readField(doc, name, properties[name], required.has(name)));
}

/* ---- Which field plays which part ---- */

const PROMPT = ['prompt', 'text_prompt', 'instruction', 'edit_instruction', 'text'];
const NEGATIVE = ['negative_prompt'];
const START = ['image_url', 'start_image_url', 'first_frame_url', 'first_frame_image_url', 'first_frame_image', 'first_image_url', 'start_frame_url',
  'input_image_url', 'init_image_url', 'source_image_url', 'input_image', 'image'];
const END = ['end_image_url', 'tail_image_url', 'last_frame_url', 'last_image_url', 'last_frame_image_url', 'last_frame_image', 'end_frame_url', 'final_image_url'];
const LISTS = ['reference_image_urls', 'image_urls', 'input_image_urls', 'reference_images', 'ref_image_urls', 'images'];
const SINGLE_REFERENCE = ['reference_image_url', 'subject_reference_image_url', 'ref_image_url', 'style_image_url'];
const DURATION = ['duration', 'duration_seconds', 'seconds', 'video_duration', 'video_length', 'length'];
const FRAMES = ['num_frames', 'frame_count', 'frames', 'video_frames'];
const FPS = ['fps', 'frames_per_second', 'frame_rate'];
const ASPECT = ['aspect_ratio', 'ratio', 'video_aspect_ratio', 'image_aspect_ratio'];
const SIZE = ['image_size', 'video_size', 'size', 'resolution'];
const RESOLUTION = ['resolution', 'video_resolution', 'image_resolution', 'output_resolution'];
const SEED = ['seed'];
const AUDIO = ['generate_audio', 'enable_audio', 'audio', 'with_audio', 'generate_audio_switch', 'include_audio', 'audio_enabled', 'enable_sound', 'sound'];
const COUNT = ['num_images', 'num_videos', 'num_outputs', 'num_samples', 'num_generations', 'number_of_images', 'n', 'batch_size', 'max_images'];

type Role = 'prompt' | 'negative' | 'image' | 'endImage' | 'references' | 'duration' | 'frames' | 'fps' | 'aspect' | 'resolution' | 'seed' | 'audio' | 'count';

function assign(fields: Field[], task: Task): Partial<Record<Role, Field>> {
  const pick = (names: string[], fits: (f: Field) => boolean) => {
    for (const name of names) {
      const field = fields.find((f) => f.name === name);
      if (field && fits(field)) return field;
    }
    return undefined;
  };
  const isText = (f: Field) => f.text && !f.options.length;
  const list = pick(LISTS, (f) => f.list !== null);
  const aspect = pick(ASPECT, (f) => f.text || f.options.length > 0) ?? pick(SIZE, (f) => f.options.some((o) => ratioOf(o) !== null));
  const duration = pick(DURATION, (f) => f.number !== null || f.options.length > 0 || f.text);
  return {
    prompt: pick(PROMPT, isText),
    negative: pick(NEGATIVE, isText),
    // Edit models often take one list: the picture being edited first, then the references.
    image: pick(START, isText) ?? (task.startsWith('image-') ? list : undefined),
    endImage: pick(END, isText),
    references: list ?? pick(SINGLE_REFERENCE, isText),
    duration,
    frames: duration ? undefined : pick(FRAMES, (f) => f.number !== null),
    fps: pick(FPS, (f) => f.number !== null || f.options.length > 0),
    aspect,
    resolution: pick(RESOLUTION, (f) => f !== aspect && (f.options.length > 0 || f.text)),
    seed: pick(SEED, (f) => f.number !== null),
    audio: pick(AUDIO, (f) => f.boolean),
    count: pick(COUNT, (f) => f.number !== null || f.options.length > 0),
  };
}

/* ---- Small conversions ---- */

const isAuto = (value: unknown) => typeof value === 'string' && /^(auto|adaptive|source)$/i.test(value);

function secondsOf(value: unknown): number | null {
  if (typeof value === 'number') return value;
  const match = typeof value === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)?\s*$/i.exec(value) : null;
  return match ? Number(match[1]) : null;
}

/** 16/9 for "16:9", "landscape_16_9" and "1920x1080"; 1 for "square_hd". */
function ratioOf(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (/^square(_|$)/.test(value)) return 1;
  const match = /^(\d+(?:\.\d+)?)[:x](\d+(?:\.\d+)?)$/.exec(value) ?? /^(?:portrait|landscape)_(\d+)_(\d+)$/.exec(value);
  if (!match || !Number(match[2])) return null;
  const ratio = Number(match[1]) / Number(match[2]);
  return value.startsWith('portrait') && ratio > 1 ? 1 / ratio : ratio;
}

function aspectLabel(value: string): string {
  if (value.startsWith('square')) return '1:1';
  const match = /^(portrait|landscape)_(\d+)_(\d+)$/.exec(value);
  if (!match) return value;
  const [small, big] = [Number(match[2]), Number(match[3])].sort((a, b) => a - b);
  return match[1] === 'portrait' ? `${small}:${big}` : `${big}:${small}`;
}

/** Sorts "480P", "1080p", "2K" and "4k" onto one scale. */
function resolutionRank(value: unknown): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*(k)?/i.exec(String(value));
  return match ? Number(match[1]) * (match[2] ? 720 : 1) : null;
}

function nearest<T>(items: T[], distance: (item: T) => number | null): T | undefined {
  let best: T | undefined;
  let least = Infinity;
  for (const item of items) {
    const d = distance(item);
    if (d !== null && d < least) { best = item; least = d; }
  }
  return best;
}

function fitNumber(range: NonNullable<Field['number']>, value: number): number {
  let v = range.step ? Math.round(value / range.step) * range.step : value;
  if (range.integer) v = Math.round(v);
  return Math.min(range.max, Math.max(range.min, v));
}

/* ---- Duration ---- */

const LADDER = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 45, 60, 90, 120, 180, 300];

/** Short ranges are offered whole. Long ones are thinned to lengths people ask for. */
function offer(seconds: number[], standard: number | null): string[] {
  const sorted = [...new Set(seconds)].sort((a, b) => a - b);
  const shown = sorted.length <= 16 ? sorted : sorted.filter((s, i) => LADDER.includes(s) || i === 0 || i === sorted.length - 1 || s === standard);
  return shown.map(String);
}

function wholeSeconds(min: number, max: number): number[] {
  const from = Math.max(1, Math.ceil(min)), to = Math.floor(Math.min(max, 300));
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}

/** Some models document that null means "you decide". */
const nullMeansAuto = (f: Field) => f.nullable && /\bnull\b/i.test(f.help);

function framesPerSecond(fps: Field | undefined, request?: GenerateRequest): number {
  return secondsOf(fps && request?.params?.[fps.name]) ?? secondsOf(fps?.default) ?? 24;
}

function durationChoices(duration: Field | undefined, frames: Field | undefined, fps: Field | undefined): string[] {
  if (duration) {
    const numbers = duration.options.length
      ? duration.options.map(secondsOf).filter((s) => s !== null)
      : duration.number ? wholeSeconds(duration.number.min, duration.number.max)
      : [secondsOf(duration.default)].filter((s) => s !== null);
    const auto = duration.options.some(isAuto) || nullMeansAuto(duration);
    return [...(auto ? ['auto'] : []), ...offer(numbers, secondsOf(duration.default))];
  }
  if (!frames?.number) return [];
  const rate = framesPerSecond(fps);
  return offer(wholeSeconds(frames.number.min / rate, frames.number.max / rate), Math.round(Number(frames.default) / rate));
}

function durationValue(f: Field, wanted: string): unknown {
  if (isAuto(wanted)) return f.options.find(isAuto) ?? (nullMeansAuto(f) ? null : undefined);
  const seconds = secondsOf(wanted);
  if (seconds === null) return undefined;
  if (f.options.length) return nearest(f.options, (o) => { const s = secondsOf(o); return s === null ? null : Math.abs(s - seconds); });
  if (f.number) return fitNumber(f.number, seconds);
  return /s$/.test(String(f.default ?? '')) ? `${seconds}s` : String(seconds);
}

function frameValue(f: Field, seconds: number, rate: number): number {
  const range = f.number!;
  let frames = fitNumber(range, seconds * rate);
  // Video transformers work in blocks of 8 frames plus one, and their defaults give that away.
  if (typeof f.default === 'number' && (f.default - 1) % 8 === 0) frames = Math.round((frames - 1) / 8) * 8 + 1;
  return fitNumber(range, frames);
}

/* ---- Aspect and resolution ---- */

const COMMON_ASPECTS = ['16:9', '9:16', '1:1', '4:5', '4:3', '3:4', '21:9'];

/** "auto_1K", "auto_2K": sizes where the shape follows the input and only the amount of pixels is chosen. */
const tiersOf = (f: Field) => f.options.flatMap((o) => /^auto_(.+)$/.exec(String(o))?.[1] ?? []);

/** Leaving the field out lets the model follow the input image. */
const omitMeansAuto = (f: Field) => f.nullable && f.default === undefined;

function aspectChoices(f: Field): string[] {
  const open = f.text && !f.options.length;
  const named = open
    ? (/\bany\b/i.test(f.help) ? COMMON_ASPECTS : [...new Set(f.help.match(/\b\d{1,2}(?:\.\d+)?:\d{1,2}(?:\.\d+)?\b/g) ?? (ratioOf(f.default) ? [String(f.default)] : []))])
    : f.options.filter((o) => ratioOf(o) !== null).map((o) => aspectLabel(String(o)));
  const auto = f.options.some(isAuto) || tiersOf(f).length > 0 || omitMeansAuto(f) || (open && /\bauto\b/i.test(f.help));
  return named.length ? [...new Set([...(auto ? ['auto'] : []), ...named])] : [];
}

function aspectValue(f: Field, wanted: string | undefined, resolution: string | undefined): unknown {
  const tiers = tiersOf(f);
  const standardTier = /^auto_(.+)$/.exec(String(f.default))?.[1];
  const tier = tiers.length && resolution ? nearest(tiers, (t) => Math.abs((resolutionRank(t) ?? 0) - (resolutionRank(resolution) ?? 0))) : standardTier;
  if (wanted === undefined || isAuto(wanted)) {
    if (tiers.length && (wanted || resolution)) return `auto_${tier ?? tiers[0]}`;
    return wanted === undefined ? undefined : f.options.find(isAuto) ?? (f.text && !f.options.length && /\bauto\b/i.test(f.help) ? 'auto' : undefined);
  }
  const ratio = ratioOf(wanted);
  // Nobody films in strips. A ratio like that is a mistake, and would become an impossible picture size.
  if (ratio === null || ratio > 10 || ratio < 0.1) return undefined;
  if (tier && f.size) {
    // The named presets are small (720p), so asking for 16:9 would quietly cost most of the pixels.
    const side = (resolutionRank(tier) ?? 720) / 720 * 1024;
    return { width: Math.round(side * Math.sqrt(ratio) / 16) * 16, height: Math.round(side / Math.sqrt(ratio) / 16) * 16 };
  }
  if (f.text && !f.options.length) return wanted;
  return nearest(f.options, (o) => {
    const r = ratioOf(o);
    return r === null ? null : Math.abs(Math.log(r / ratio)) + (o === 'square' ? 1e-6 : 0);
  });
}

function resolutionValue(f: Field, wanted: string): unknown {
  if (!f.options.length) return wanted;
  const exact = f.options.find((o) => String(o).toLowerCase() === wanted.toLowerCase());
  if (exact !== undefined) return exact;
  const rank = resolutionRank(wanted);
  return rank === null ? undefined : nearest(f.options, (o) => { const r = resolutionRank(o); return r === null ? null : Math.abs(r - rank); });
}

/* ---- Everything else the model offers ---- */

/** Transport, moderation and encoding details that do not change the picture. */
const PLUMBING = new RegExp([
  '^(sync_mode|end_user_id|user_id|request_id|seed|format|version|codec|sync|history|context|config|task|embeddings|sigmas|timesteps|layers)$',
  '^(output_format|image_format|output_type|output_compression|output_quality|video_output_type|video_write_mode|video_quality|bitrate_mode|constant_rate_factor|quality_level)$',
  '^svg_|^frame_duration', 'safety|moderation|webhook|copyright|incognito|debug|latents',
  '^(return|include|limit)_', '^(enable_)?(thinking|reasoning)', '^(temperature|top_p|max_tokens|max_output_tokens|system_prompt|structured_prompt|structured_instruction)$',
  '(^|_)(urls?|path|ids?|weight_name|subfolder|base64|state|image)$',
].join('|'));

const WORDS: Record<string, string> = { cfg: 'CFG', fps: 'FPS', hdr: 'HDR', lora: 'LoRA', bgm: 'background music', nag: 'NAG', stg: 'STG', id: 'ID', url: 'URL', urls: 'URLs', num: 'number of', vgl: 'VGL' };

export function labelOf(name: string): string {
  const words = name.replace(/^(enable|use|num)_(?=.)/, '').replace(/_switch$/, '').split('_').filter(Boolean).map((w) => WORDS[w] ?? w);
  const label = words.join(' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Provider text, tidied so it reads like ours. */
export function tidy(text: string, limit = 240): string {
  const flat = text.replace(/\s*\u2014\s*/g, ', ').replace(/\u2013/g, '-').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  const cut = flat.slice(0, limit);
  const stop = cut.lastIndexOf('. ');
  return stop > limit / 2 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}...`;
}

function paramOf(f: Field): ModelParam | null {
  const base = { name: f.name, label: labelOf(f.name), help: tidy(f.help) };
  const simple = ['string', 'number', 'boolean'].includes(typeof f.default) ? { default: f.default as Scalar } : {};
  if (f.options.length > 1) return { ...base, type: 'enum', options: f.options.map(String), ...(f.default === undefined ? {} : { default: String(f.default) }) };
  if (f.options.length) return null;
  if (f.boolean) return { ...base, type: 'boolean', ...simple };
  if (f.number) {
    return {
      ...base, type: f.number.integer ? 'integer' : 'number',
      ...(Number.isFinite(f.number.min) ? { min: f.number.min } : {}), ...(Number.isFinite(f.number.max) ? { max: f.number.max } : {}), ...simple,
    };
  }
  return f.text ? { ...base, type: 'string', ...simple } : null;
}

function paramValue(f: Field, value: Scalar): unknown {
  if (f.options.length) {
    const text = String(value).toLowerCase();
    const exact = f.options.find((o) => String(o).toLowerCase() === text);
    if (exact !== undefined) return exact;
    const n = Number(value);
    const near = f.options.every((o) => typeof o === 'number') && Number.isFinite(n) ? nearest(f.options, (o) => Math.abs(Number(o) - n)) : undefined;
    return near ?? (f.text ? String(value) : undefined);
  }
  if (f.boolean) return value === true || value === 'true' ? true : value === false || value === 'false' ? false : undefined;
  if (f.number) return value !== '' && Number.isFinite(Number(value)) ? fitNumber(f.number, Number(value)) : undefined;
  return f.text && String(value).trim() ? String(value).slice(0, Math.min(f.maxLength, 10_000)) : undefined;
}

/** Fields that stay out of the extra controls: the ones we already map, and near-duplicates of them. */
function extras(fields: Field[], roles: Partial<Record<Role, Field>>): Field[] {
  const taken = new Set(Object.entries(roles).filter(([role]) => role !== 'fps').map(([, f]) => f?.name));
  const known = new Set([...PROMPT, ...START, ...END, ...LISTS, ...SINGLE_REFERENCE, ...ASPECT, ...SIZE, ...RESOLUTION, ...FRAMES, ...COUNT]);
  return fields.filter((f) => !taken.has(f.name) && !known.has(f.name) && !PLUMBING.test(f.name));
}

/* ---- The two public questions ---- */

export function describe(doc: OpenApi, summary: ModelSummary): ModelDetail & DetailExtras {
  const fields = readFields(doc);
  const roles = assign(fields, summary.task);
  const shared = roles.image !== undefined && roles.image === roles.references;
  const limit = roles.references ? (roles.references.list ? (Number.isFinite(roles.references.list.max) ? roles.references.list.max : 10) : 1) - (shared ? 1 : 0) : 0;
  const tiers = roles.aspect ? tiersOf(roles.aspect) : [];
  const choice = (value: unknown, choices: string[]) => {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
    return text !== undefined && choices.includes(text) ? text : undefined;
  };

  const durations = durationChoices(roles.duration, roles.frames, roles.fps);
  const aspects = roles.aspect ? aspectChoices(roles.aspect) : [];
  const resolutions = tiers.length ? tiers : roles.resolution?.options.map(String) ?? [];
  const aspectDefault = roles.aspect?.default;
  const defaults: DetailExtras['defaults'] = {
    duration: roles.duration
      ? (isAuto(roles.duration.default) ? 'auto' : choice(secondsOf(roles.duration.default), durations))
      : roles.frames && choice(Math.round(Number(roles.frames.default) / framesPerSecond(roles.fps)), durations),
    aspect: aspectDefault === undefined
      ? choice('auto', aspects)
      : typeof aspectDefault === 'string' ? choice(isAuto(aspectDefault) || aspectDefault.startsWith('auto_') ? 'auto' : aspectLabel(aspectDefault), aspects) : undefined,
    resolution: tiers.length ? /^auto_(.+)$/.exec(String(aspectDefault))?.[1] : choice(roles.resolution?.default, resolutions),
    audio: typeof roles.audio?.default === 'boolean' ? roles.audio.default : undefined,
  };
  // Edit models often require "one of" several inputs instead of marking the image itself as required.
  const needs = (['prompt', 'image', 'endImage', 'references'] as const).filter((role) => roles[role] && !(role === 'references' && shared)
    && (roles[role].required || (role === 'image' && summary.task.startsWith('image-'))));

  return {
    ...summary,
    accepts: {
      prompt: !!roles.prompt, image: !!roles.image, endImage: !!roles.endImage, references: limit > 0,
      negative: !!roles.negative, seed: !!roles.seed,
    },
    durations, aspects, resolutions,
    hasAudio: !!roles.audio,
    params: extras(fields, roles).map(paramOf).filter((p) => p !== null),
    defaults: Object.fromEntries(Object.entries(defaults).filter(([, v]) => v !== undefined)),
    needs, maxReferences: Math.max(0, limit),
  };
}

export interface InputFiles { image?: string; endImage?: string; references?: string[] }

export function buildInput(doc: OpenApi, request: GenerateRequest, files: InputFiles = {}): Record<string, unknown> {
  const fields = readFields(doc);
  const roles = assign(fields, request.task);
  const body: Record<string, unknown> = {};
  const set = (field: Field | undefined, value: unknown) => { if (field && value !== undefined) body[field.name] = value; };

  const write = (field: Field | undefined, text: string | undefined, what: string) => {
    const value = text?.trim();
    if (!field || !value) return;
    if (value.length > field.maxLength) throw new Problem(400, `The ${what} is ${value.length} characters long and this model reads at most ${field.maxLength}. Shorten it.`);
    body[field.name] = value;
  };
  write(roles.prompt, request.prompt, 'prompt');
  write(roles.negative, request.negative, 'negative prompt');

  const references = files.references ?? [];
  if (request.task.startsWith('image-') && !files.image && !files.endImage && !references.length) throw new Problem(400, 'Choose an image first. This model works from a picture.');
  set(roles.endImage, files.endImage);
  if (roles.image && !roles.image.list) set(roles.image, files.image);
  if (roles.references?.list) {
    const urls = [...(files.image && roles.image === roles.references ? [files.image] : []), ...references];
    const { min, max } = roles.references.list;
    if (urls.length > max) throw new Problem(400, `This model takes at most ${max} ${max === 1 ? 'image' : 'images'} and the request has ${urls.length}. Remove some.`);
    if (urls.length && urls.length < min) throw new Problem(400, `This model needs at least ${min} images. Add ${min - urls.length} more.`);
    if (urls.length) body[roles.references.name] = urls;
  } else set(roles.references, references[0]);

  if (request.duration) {
    if (roles.duration) set(roles.duration, durationValue(roles.duration, request.duration));
    else if (roles.frames) {
      const seconds = secondsOf(request.duration);
      if (seconds !== null) set(roles.frames, frameValue(roles.frames, seconds, framesPerSecond(roles.fps, request)));
    }
  }
  if (roles.aspect) set(roles.aspect, aspectValue(roles.aspect, request.aspect, request.resolution));
  if (roles.resolution && request.resolution) set(roles.resolution, resolutionValue(roles.resolution, request.resolution));
  if (roles.seed?.number && request.seed !== undefined) set(roles.seed, fitNumber(roles.seed.number, request.seed));
  if (request.audio !== undefined) set(roles.audio, request.audio);
  if (request.count !== undefined && roles.count) set(roles.count, paramValue(roles.count, request.count));

  const given = request.params ?? {};
  for (const field of extras(fields, roles)) if (field.name in given) set(field, paramValue(field, given[field.name]));

  for (const field of fields) {
    if (!field.required || field.name in body) continue;
    if (field.default === undefined) throw new Problem(400, missing(field, roles, paramOf(field) !== null && !PLUMBING.test(field.name)));
    body[field.name] = field.default;
  }
  return body;
}

function missing(field: Field, roles: Partial<Record<Role, Field>>, adjustable: boolean): string {
  if (field === roles.prompt) return 'Write a prompt first. This model needs one.';
  if (field === roles.image) return 'Choose a start image first. This model needs one.';
  if (field === roles.endImage) return 'Choose an end image too. This model moves from one picture to another.';
  if (field === roles.references) return 'Add a reference image. This model needs at least one.';
  if (field === roles.duration) return 'Choose a duration. This model needs one.';
  if (field === roles.aspect) return 'Choose an aspect ratio. This model needs one.';
  if (field === roles.resolution) return 'Choose a resolution. This model needs one.';
  const name = `"${labelOf(field.name)}" (${field.name})`;
  return adjustable ? `Choose a value for ${name}. This model needs it.` : `This model also needs ${name}, which Keygrip cannot supply. Choose another model.`;
}

/** How to get `count` results: one entry per request, each entry the number of results to ask for. */
export function splitCount(doc: OpenApi, task: Task, count: number): number[] {
  const field = assign(readFields(doc), task).count;
  const most = field ? Math.max(1, field.number?.max ?? Math.max(...field.options.map(Number).filter(Number.isFinite))) : 1;
  const parts: number[] = [];
  for (let left = Math.max(1, Math.round(count)); left > 0; left -= most) parts.push(Math.min(left, most));
  return parts;
}

/* ---- Results ---- */

export interface Output { url: string; contentType?: string; width?: number; height?: number; duration?: number }

const SIDE_PRODUCT = /thumb|preview|cover|poster|(last|first|start|end)_?frame|mask|depth|debug|latent|cache|input|history|conversation|control|alpha/i;
const VIDEO_FILE = /\.(mp4|m4v|webm|mov)(?:[?#]|$)/i;

/** Finds the finished media in whatever shape the model answers with. */
export function collectOutputs(result: unknown): Output[] {
  const main: (Output & { key: string })[] = [];
  const side: (Output & { key: string })[] = [];
  const visit = (value: unknown, path: string[]): void => {
    if (path.length > 6 || value === null || value === undefined) return;
    const key = path[0] ?? '';
    const bucket = path.some((part) => SIDE_PRODUCT.test(part)) ? side : main;
    if (typeof value === 'string') {
      // A bare address counts only where media is expected: `image_url`, `videos[0]`, `output`.
      if (/^(https?:|data:(image|video)\/)/.test(value) && /(url|image|video|output|result)s?$/i.test(path.at(-1) ?? '')) bucket.push({ url: value, key });
    } else if (Array.isArray(value)) value.forEach((item) => visit(item, path));
    else if (typeof value === 'object') {
      const node = value as Node;
      if (typeof node.url === 'string') {
        const size = (n: unknown) => (typeof n === 'number' && n > 0 ? n : undefined);
        bucket.push({ url: node.url, key, contentType: node.content_type ?? undefined, width: size(node.width), height: size(node.height), duration: size(node.duration) });
      } else for (const [name, child] of Object.entries(node)) visit(child, [...path, name]);
    }
  };
  visit(result, []);

  let found = main.length ? main : side;
  const isVideo = (o: Output) => o.contentType?.startsWith('video/') || VIDEO_FILE.test(o.url);
  if (found.some(isVideo)) found = found.filter(isVideo);
  // `image` next to `images` is the same picture under two names.
  const keys = new Set(found.map((o) => o.key));
  found = found.filter((o) => !keys.has(`${o.key}s`));
  const seen = new Set<string>();
  return found.filter((o) => !seen.has(o.url) && seen.add(o.url)).map(({ key: _key, ...output }) =>
    Object.fromEntries(Object.entries(output).filter(([, v]) => v !== undefined)) as unknown as Output);
}
