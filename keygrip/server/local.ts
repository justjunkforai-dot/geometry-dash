/** Writing for free with a model on this computer: Ollama, LM Studio, or anything else that speaks like OpenAI. */
import { totalmem } from 'node:os';
import { z } from 'zod';
import type { Ask } from './claude.ts';
import { callLocal } from './net.ts';
import { Problem } from './problem.ts';

const LOOK = 400, FRESH = 10_000, STALE = 60_000;
/** Instructions, a draft and the answer together. Ollama's own default of 4096 cuts long instructions without a word. */
const CONTEXT = 12_288;
/** An ordinary laptop writes five to ten tokens a second. */
const PATIENCE = 25 * 60_000;
const ANSWER = 6000;

const OllamaModels = z.object({ models: z.array(z.object({
  name: z.string(), size: z.number().catch(0), remote_host: z.string().optional(), capabilities: z.array(z.string()).optional(),
  details: z.object({ parameter_size: z.string().optional(), context_length: z.number().optional() }).catch({}),
})) });
const StudioModels = z.object({ models: z.array(z.object({
  type: z.string(), key: z.string(), params_string: z.string().nullish(), size_bytes: z.number().catch(0),
  loaded_instances: z.array(z.object({ id: z.string(), config: z.object({ context_length: z.number().catch(0) }).catch({ context_length: 0 }) })).catch([]),
})) });
const OpenModels = z.object({ data: z.array(z.object({ id: z.string() })) });

interface Installed { name: string; billions: number; bytes: number; ready: boolean; capabilities?: string[]; context?: number; instance?: { id: string; context: number } }
type App = 'Ollama' | 'LM Studio' | 'The local model server';
interface Found extends Installed { app: App; base: string; missing?: boolean }

/** Models that read, listen or sort but do not write stories. */
const OTHER_WORK = /embed|rerank|(^|[/-])bge|minilm|whisper|(^|[-_])tts|(^|[-_])ocr|guard|shield|llava|moondream|minicpm-v|decid|decision/i;
const NEWER = /gemma-?[4-9]|qwen-?(3\.[5-9]|[4-9])|gpt-oss|llama-?[4-9]|mistral-(small|nemo|[5-9])/i, RECENT = /gemma-?3|qwen-?3|llama-?3\.[1-3]|phi-?4|mistral/i, NARROW = /code|math|sql|(^|[-_])r1|med/i;
const sizeIn = (text: string | null | undefined) => Number(/(\d+(?:\.\d+)?)\s*b\b/i.exec(text ?? '')?.[1] ?? 0) || Number(/(\d+(?:\.\d+)?)\s*m\b/i.exec(text ?? '')?.[1] ?? 0) / 1000;

/** The largest model that leaves the computer room to breathe. Newer families write better at the same size. */
export function bestOf<T extends Installed>(models: T[], memory = totalmem()): T | null {
  const writers = models.filter((model) => !OTHER_WORK.test(model.name) && (!model.capabilities || model.capabilities.includes('completion')));
  const fitting = writers.filter((model) => model.bytes <= memory * 0.6);
  const worth = (model: T) => Math.log2(model.billions || sizeIn(model.name) || 1) + (NEWER.test(model.name) ? 0.7 : RECENT.test(model.name) ? 0.35 : 0) - (NARROW.test(model.name) ? 1.5 : 0) + (model.ready ? 0.2 : 0);
  if (!fitting.length) return writers.sort((a, b) => a.bytes - b.bytes)[0] ?? null;
  return fitting.sort((a, b) => worth(b) - worth(a))[0];
}

/** Finds the answer in what a model said, past any thinking aloud and code fences. */
export function jsonIn(text: string): unknown {
  const answer = text.replace(/<think>[\s\S]*?<\/think>/g, ''), from = answer.indexOf('{'), to = answer.lastIndexOf('}');
  return JSON.parse(answer.slice(from, to + 1));
}

export interface LocalOptions { urls: string[]; model: string | null; key: string | null; /** Whether the address is the person's own choice, and not a guess. */ named?: boolean }

export function createLocal({ urls, model: wanted, key }: LocalOptions) {
  const read = async <T>(address: string, shape: z.ZodType<T>, signal: AbortSignal): Promise<T | null> => {
    const { status, text } = await callLocal(address, { key, signal });
    if (status !== 200) return null;
    try { return shape.parse(JSON.parse(text)); } catch { return null; }
  };

  /** Asks one address what it is and what it has. */
  const visit = async (base: string, signal: AbortSignal): Promise<Found | null> => {
    const choose = (app: App, installed: Installed[]): Found | null => {
      const named = wanted ? installed.find(({ name }) => name === wanted || name === `${wanted}:latest`) : bestOf(installed);
      if (named) return { ...named, app, base };
      return wanted && installed.length ? { name: wanted, billions: 0, bytes: 0, ready: false, app, base, missing: app !== 'The local model server' } : null;
    };
    const ollama = base.endsWith(':1234') ? null : await read(`${base}/api/tags`, OllamaModels, signal);
    // Models in Ollama's cloud are listed too. They are neither free without limits nor on this computer.
    if (ollama) return choose('Ollama', ollama.models.filter((m) => !m.remote_host && !/[:-]cloud$/.test(m.name)).map((m) => ({ name: m.name, billions: sizeIn(m.details.parameter_size), bytes: m.size, ready: false, capabilities: m.capabilities, context: m.details.context_length })));
    const studio = base.endsWith(':11434') ? null : await read(`${base}/api/v1/models`, StudioModels, signal);
    if (studio) return choose('LM Studio', studio.models.filter((m) => m.type === 'llm').map((m) => {
      const loaded = m.loaded_instances.toSorted((a, b) => b.config.context_length - a.config.context_length)[0];
      return { name: m.key, billions: sizeIn(m.params_string), bytes: m.size_bytes, ready: !!loaded, ...(loaded ? { instance: { id: loaded.id, context: loaded.config.context_length } } : {}) };
    }));
    const open = await read(`${base}/v1/models`, OpenModels, signal);
    return open && choose('The local model server', open.data.map(({ id }) => ({ name: id, billions: sizeIn(id), bytes: 0, ready: true })));
  };

  let known: { at: number; found: Found | null } | null = null, looking: Promise<Found | null> | null = null;
  const look = async (): Promise<Found | null> => {
    const signal = AbortSignal.timeout(LOOK);
    const visits = await Promise.all(urls.map((base) => visit(base, signal).catch((error: Error) => (error.name === 'TimeoutError' ? 'slow' : null))));
    const found = visits.find((visit): visit is Found => visit !== null && visit !== 'slow') ?? null;
    // A computer that is busy writing may be slow to answer. That does not mean the app is gone.
    if (!found && visits.includes('slow') && known?.found && Date.now() - known.at < STALE) return known.found;
    known = { at: Date.now(), found };
    return found;
  };
  /** What can write here right now, or null. Asked again at most every ten seconds. */
  const find = (): Promise<Found | null> => {
    if (known && Date.now() - known.at < FRESH) return Promise.resolve(known.found);
    return (looking ??= look().finally(() => { looking = null; }));
  };

  const explain = (error: unknown, { app, name }: Found, signal: AbortSignal): Problem => {
    if (error instanceof Problem) return error;
    known = null;
    if (signal.aborted) return new Problem(499, 'The request was cancelled.');
    if ((error as Error).name === 'TimeoutError') return new Problem(504, `"${name}" took too long to answer. Ask for something shorter, or use a smaller model.`);
    return new Problem(503, `${app} stopped answering. Start it again, then try once more.`);
  };
  const refused = ({ app, name }: Found, status: number, text: string): Problem => {
    let said = text;
    try { const { error } = JSON.parse(text) as { error?: string | { message?: string } }; said = (typeof error === 'string' ? error : error?.message) ?? text; } catch { /* plain text */ }
    if (/memory/i.test(said)) return new Problem(503, `There is not enough free memory for "${name}". Close other programs, or install a smaller model.`);
    if (status === 401 || status === 403) return new Problem(409, `${app} asks for a key. Put it into KEYGRIP_WRITER_KEY and restart Keygrip.`);
    if (status === 404) return new Problem(409, `${app} does not have "${name}" any more. Install it again, or choose another model.`);
    return new Problem(502, `${app} could not answer. It says: ${said.replace(/\s+/g, ' ').slice(0, 200)}`);
  };

  /** LM Studio keeps the size a model was loaded with, often too small for a story, so it is loaded with enough room first. */
  const instance = async (found: Found, signal: AbortSignal): Promise<string> => {
    if (found.app !== 'LM Studio') return found.name;
    if (found.instance && found.instance.context >= CONTEXT) return found.instance.id;
    const { status, text } = await callLocal(`${found.base}/api/v1/models/load`, { body: { model: found.name, context_length: CONTEXT }, key, signal });
    known = null;
    try { if (status === 200) return (JSON.parse(text) as { instance_id: string }).instance_id ?? found.name; } catch { /* an older version: it loads by itself */ }
    return found.instance?.id ?? found.name;
  };

  /** Sends one question and collects the answer as it is written. `cut` means that it ran out of room. */
  const say = async (found: Found, system: string, brief: string, schema: unknown, most: number, signal: AbortSignal): Promise<{ text: string; cut: boolean }> => {
    const messages = [{ role: 'system', content: system }, { role: 'user', content: brief }];
    let text = '', cut = false, rest = '', failed = '';
    const lines = (part: string, take: (line: string) => void) => { const all = (rest + part).split('\n'); rest = all.pop()!; for (const line of all) if (line.trim()) take(line); };

    if (found.app === 'Ollama') {
      // A token is about three and a half letters. Keeping one size avoids loading the model again for every question.
      const needed = (system.length + brief.length) / 3.2 + most, room = Math.min(needed > CONTEXT ? 24_576 : CONTEXT, found.context ?? Infinity);
      const think = found.capabilities?.includes('thinking') ? { think: /gpt-oss/.test(found.name) ? 'low' : false } : {};
      const take = (line: string) => {
        const part = JSON.parse(line) as { message?: { content?: string }; done_reason?: string; error?: string };
        if (part.error) failed = part.error;
        text += part.message?.content ?? '';
        if (part.done_reason === 'length') cut = true;
      };
      const body = { model: found.name, messages, stream: true, format: schema, keep_alive: '15m', ...think, options: { num_ctx: room, num_predict: most, temperature: 0.7 } };
      const answer = await callLocal(`${found.base}/api/chat`, { body, key, signal, onText: (part) => lines(part, take) });
      if (answer.status >= 400) throw refused(found, answer.status, answer.text);
      if (rest.trim()) take(rest);
    } else {
      const take = (line: string) => {
        if (!line.startsWith('data:') || line.includes('[DONE]')) return;
        const part = JSON.parse(line.slice(5)) as { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; error?: unknown };
        if (part.error) failed = JSON.stringify({ error: part.error });
        text += part.choices?.[0]?.delta?.content ?? '';
        if (part.choices?.[0]?.finish_reason === 'length') cut = true;
      };
      const model = await instance(found, signal), format = { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } };
      const body = { model, messages, stream: true, max_tokens: most, temperature: 0.7 };
      let answer = await callLocal(`${found.base}/v1/chat/completions`, { body: { ...body, ...format }, key, signal, onText: (part) => lines(part, take) });
      // Not every server can hold a model to a form. The instructions describe it too, so asking is the next best thing.
      if (answer.status === 400 && /response_format|json_schema|schema|grammar/i.test(answer.text)) answer = await callLocal(`${found.base}/v1/chat/completions`, { body, key, signal, onText: (part) => lines(part, take) });
      if (answer.status >= 400) throw refused(found, answer.status, answer.text);
      if (rest.trim()) take(rest);
    }
    if (failed) throw refused(found, 500, failed);
    return { text, cut };
  };

  let line: Promise<unknown> = Promise.resolve();
  const ask: Ask = ({ system, brief, shape, signal, tooLong, maxTokens = ANSWER }) => {
    const work = line.then(async () => {
      const found = await find();
      if (!found) throw new Problem(503, 'The local model is not running any more. Start Ollama or LM Studio again, then try once more.');
      if (found.missing) throw new Problem(409, `${found.app} does not have "${found.name}". ${found.app === 'Ollama' ? `Run "ollama pull ${found.name}", or change` : 'Download it there, or change'} KEYGRIP_WRITER_MODEL.`);
      const limit = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]), { $schema: _, ...schema } = z.toJSONSchema(shape);
      let cut = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const answer = await say(found, system, brief, schema, Math.min(maxTokens, ANSWER), limit).catch((error) => { throw explain(error, found, signal); });
        cut = answer.cut;
        if (cut) continue;
        try { const read = shape.safeParse(jsonIn(answer.text)); if (read.success) return read.data; } catch { /* not JSON: ask once more */ }
      }
      throw new Problem(502, cut ? tooLong : `The answer of "${found.name}" could not be read, twice. Try again, or use a larger model.`);
    });
    // One at a time: two answers side by side take longer than one after the other.
    line = work.catch(() => {});
    return work;
  };

  return { find, ask };
}
export type Local = ReturnType<typeof createLocal>;
