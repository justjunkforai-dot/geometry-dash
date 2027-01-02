/**
 * Pictures for free with a model on this computer, through the web API that Automatic1111 introduced. Forge and SD.Next offer the same.
 * Draw Things offers a small part of it: one model, no progress, and it refuses every setting it does not know.
 */
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { tidy } from '../src/engine/stock/common.ts';
import type { GenerateRequest, ModelDetail, ModelSummary } from '../src/engine/types.ts';
import type { DetailExtras } from './fal/schema.ts';
import { callLocal, sleep } from './net.ts';
import { Problem } from './problem.ts';

const LOOK = 400, FRESH = 10_000, STALE = 60_000;
/** Without a graphics card one picture can take a quarter of an hour. */
const PATIENCE = 60 * 60_000;

const Checkpoints = z.array(z.object({ title: z.string(), model_name: z.string() }));
const Options = z.record(z.string(), z.unknown());

interface Painting { id: string; name: string; /** How the app calls the model. */ title: string }
interface Found { full: boolean; models: Painting[]; options: Record<string, unknown> }

export const isLocalModel = (id: string) => id.startsWith('local/');
const TASK = 'text-to-image';
const ASPECTS = ['9:16', '4:5', '3:4', '2:3', '1:1', '4:3', '3:2', '16:9', '21:9'], SIZES = ['512', '768', '1024'];

/** "juggernautXL_v9Rundiffusion.safetensors" becomes "juggernautXL v9Rundiffusion". */
const nameOf = (file: string) => tidy(file.replace(/^.*[\\/]/, '').replace(/\.(safetensors|ckpt|gguf|pt)$/i, '').replaceAll('_', ' '), 80) || 'Local model';

/** What a model was made for, as far as its name tells. People can change all of it. */
function habits(name: string): { size: string; steps: number; guidance: number } {
  const large = /xl|flux|sd[ _-]?3|pony|illustrious|noob|animagine|chroma|z[ _-]?image|qwen|hidream|kolors|krea|1024/i.test(name), flux = /flux|chroma|z[ _-]?image|krea/i.test(name);
  const quick = /schnell/i.test(name) ? 4 : /turbo|lightning|hyper|lcm|dmd|klein/i.test(name) ? 8 : 0;
  return { size: large ? '1024' : /768|v2-1|2\.1/.test(name) ? '768' : '512', steps: quick || (flux ? 20 : 28), guidance: flux ? 1 : quick ? 1.5 : 6 };
}

/** Width and height with the wanted shape and about as many pixels as the model was trained on. */
export function frameOf(aspect: string, size: number): { width: number; height: number } {
  const [w, h] = aspect.split(':').map(Number), ratio = w > 0 && h > 0 ? w / h : 1, step = (side: number) => Math.max(256, Math.round(side / 64) * 64);
  return { width: step(size * Math.sqrt(ratio)), height: step(size / Math.sqrt(ratio)) };
}

export function createPainter(url: string) {
  const read = async <T>(route: string, shape: z.ZodType<T>, signal: AbortSignal): Promise<T | null> => {
    const { status, text } = await callLocal(url + route, { signal });
    if (status !== 200) return null;
    try { return shape.parse(JSON.parse(text)); } catch { return null; }
  };

  const look = async (): Promise<Found | null> => {
    const signal = AbortSignal.timeout(LOOK);
    const [list, options] = await Promise.all([read('/sdapi/v1/sd-models', Checkpoints, signal), read('/sdapi/v1/options', Options, signal).catch((error) => { if (signal.aborted) return null; throw error; })]);
    const current = String(options?.sd_model_checkpoint ?? '');
    const files = list?.length ? list.map(({ title, model_name }) => ({ title, file: model_name })) : typeof options?.model === 'string' && options.model ? [{ title: options.model, file: options.model }] : [];
    if (!files.length) return null;
    const used = new Set<string>();
    const models = files.sort((a, b) => Number(b.title === current) - Number(a.title === current)).map(({ title, file }): Painting => {
      const slug = nameOf(file).replace(/[^\w.-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'model';
      let id = `local/${slug}`;
      for (let i = 2; used.has(id); i++) id = `local/${slug}-${i}`;
      used.add(id);
      return { id, name: nameOf(file), title };
    });
    return { full: !!list?.length, models, options: options ?? {} };
  };

  let known: { at: number; found: Found | null } | null = null, looking: Promise<Found | null> | null = null;
  /** What can paint here right now. Asked again at most every ten seconds. */
  const find = (): Promise<Found | null> => {
    if (known && Date.now() - known.at < FRESH) return Promise.resolve(known.found);
    return (looking ??= look().catch((error: Error) => {
      // While it paints it may be too busy to answer. That does not mean it is gone.
      return error.name === 'TimeoutError' && known?.found && Date.now() - known.at < STALE ? known.found : null;
    }).then((found) => { if (found !== known?.found || !found) known = { at: Date.now(), found }; return found; }).finally(() => { looking = null; }));
  };

  const need = async (id: string) => {
    const found = await find(), model = found?.models.find((one) => one.id === id);
    if (!found) throw new Problem(409, 'The picture app on this computer does not answer. Start it with its web API switched on (in Automatic1111 and Forge that is the option --api), then try again.');
    if (!model) throw new Problem(404, 'This model is not installed in the picture app on this computer any more. Choose another one.');
    return { found, model };
  };
  /** Draw Things is set up for its model by the person, so its own settings are the right start. */
  const usual = ({ full, options }: Found, { name }: Painting) => {
    const own = habits(name), number = (key: string) => (typeof options[key] === 'number' ? options[key] : 0);
    if (full) return own;
    const side = Math.sqrt(number('width') * number('height'));
    return { size: side ? SIZES.toSorted((a, b) => Math.abs(Number(a) - side) - Math.abs(Number(b) - side))[0] : own.size, steps: number('steps') || own.steps, guidance: number('guidance_scale') || own.guidance };
  };
  const summary = ({ id, name }: Painting): ModelSummary => ({ id, name, task: TASK, description: 'Free. Runs on this computer.', thumbnail: null, date: '', maker: 'This computer' });

  const refused = (status: number, text: string): Problem => {
    let said = text;
    try { const { error, errors, detail } = JSON.parse(text) as Record<string, unknown>; said = [error, errors, typeof detail === 'string' ? detail : ''].filter((part) => typeof part === 'string' && part).join(': ') || text; } catch { /* plain text */ }
    if (/out ?of ?memory|not enough memory|alloc/i.test(said)) return new Problem(503, 'There is not enough graphics memory for a picture of this size. Choose a smaller resolution, or a smaller model.');
    if (status === 401 || status === 403) return new Problem(409, 'The picture app asks for a name and a password. Put them into KEYGRIP_PAINTER_URL, as in http://name:password@127.0.0.1:7860, and restart Keygrip.');
    return new Problem(502, `The picture app on this computer could not make this picture. It says: ${tidy(said, 200)}`);
  };

  return {
    /** The name of the model in use, or null. */
    name: async (): Promise<string | null> => (await find())?.models[0].name ?? null,
    async models(search = ''): Promise<ModelSummary[]> {
      const words = search.toLowerCase().split(/\s+/).filter(Boolean);
      return ((await find())?.models ?? []).map(summary).filter((model) => words.every((word) => `${model.name} ${model.id} ${model.maker}`.toLowerCase().includes(word)));
    },
    async detail(id: string): Promise<ModelDetail & DetailExtras> {
      const { found, model } = await need(id), { size, steps, guidance } = usual(found, model);
      return {
        ...summary(model), accepts: { prompt: true, image: false, endImage: false, references: false, negative: true, seed: true },
        durations: [], aspects: ASPECTS, resolutions: SIZES, hasAudio: false,
        params: [
          { name: 'steps', label: 'Steps', help: 'More steps are slower and a little finer.', type: 'integer', min: 1, max: 60, default: steps },
          { name: 'guidance', label: 'Guidance', help: 'How closely the picture follows the prompt. Fast models need values near 1.', type: 'number', min: 1, max: 20, default: guidance },
        ],
        defaults: { aspect: '1:1', resolution: size }, needs: ['prompt'], maxReferences: 0,
      };
    },
    /** Reports a mistake now and not after a minute of work. */
    async check({ model: id, prompt, aspect, resolution }: GenerateRequest): Promise<ModelSummary> {
      const { model } = await need(id);
      if (!prompt.trim()) throw new Problem(400, 'Describe the picture first.');
      if (aspect && !ASPECTS.includes(aspect)) throw new Problem(400, `This model makes pictures in ${ASPECTS.join(', ')}.`);
      if (resolution && !SIZES.includes(resolution)) throw new Problem(400, `This model makes pictures in the sizes ${SIZES.join(', ')}.`);
      return summary(model);
    },
    seed: () => randomInt(2 ** 31),

    /** One picture. `onProgress` gets a share from 0 to 1, when the app tells. */
    async paint({ model: id, prompt, negative, aspect = '1:1', resolution, seed = randomInt(2 ** 31), params = {} }: GenerateRequest, onProgress: (share: number) => void, signal: AbortSignal): Promise<Buffer> {
      const { found, model } = await need(id), own = usual(found, model), frame = frameOf(aspect, Number(resolution ?? own.size));
      const between = (value: unknown, least: number, most: number, other: number) => (typeof value === 'number' ? Math.min(most, Math.max(least, value)) : other);
      const steps = Math.round(between(params.steps, 1, 60, own.steps)), guidance = between(params.guidance, 1, 20, own.guidance), number = seed % 2 ** 32;
      const body: Record<string, unknown> = found.full ? {
        prompt, negative_prompt: negative ?? '', ...frame, steps, cfg_scale: guidance, seed: number, batch_size: 1, n_iter: 1, send_images: true, save_images: false,
        // Going back to the other model after every picture would load both again and again.
        ...(model.title === found.options.sd_model_checkpoint ? {} : { override_settings: { sd_model_checkpoint: model.title }, override_settings_restore_afterwards: false }),
      } : { prompt, ...Object.fromEntries(Object.entries({ negative_prompt: negative ?? '', ...frame, steps, guidance_scale: guidance, seed: number, batch_count: 1 }).filter(([key]) => key in found.options)) };

      const over = new AbortController(), limit = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]);
      const watch = async () => {
        for (;;) {
          await sleep(1000, over.signal);
          const state = await read('/sdapi/v1/progress?skip_current_image=true', z.object({ progress: z.number() }), AbortSignal.any([over.signal, AbortSignal.timeout(5000)])).catch(() => null);
          if (state && !over.signal.aborted) onProgress(Math.min(1, Math.max(0, state.progress)));
        }
      };
      if (found.full) void watch().catch(() => {});
      try {
        const { status, text } = await callLocal(`${url}/sdapi/v1/txt2img`, { body, signal: limit });
        if (found.full) known = null;
        if (status !== 200) throw refused(status, text);
        const image = z.object({ images: z.array(z.string()).min(1) }).safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
        if (!image.success) throw new Problem(502, 'The picture app on this computer sent no picture. Look at its own window for the reason.');
        return Buffer.from(image.data.images[0].replace(/^data:[^,]*,/, ''), 'base64');
      } catch (error) {
        // Hanging up does not stop it, so it is told to.
        if (limit.aborted && found.full) void callLocal(`${url}/sdapi/v1/interrupt`, { body: {}, signal: AbortSignal.timeout(3000) }).catch(() => {});
        if (error instanceof Problem || signal.aborted) throw error;
        known = null;
        throw limit.aborted ? new Problem(504, 'The picture took more than an hour, so Keygrip stopped waiting. Choose a smaller resolution or fewer steps.') : new Problem(503, 'The picture app on this computer stopped answering. Start it again, then try once more.');
      } finally { over.abort(); }
    },
  };
}
export type Painter = ReturnType<typeof createPainter>;
