/** fal's queue: send a request, follow it, collect the result. The only file that sends the fal key anywhere. */
import { openAsBlob } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { sleep } from '../net.ts';
import { Problem } from '../problem.ts';
import { labelOf, tidy } from './schema.ts';

export interface Ticket { id: string; status: string; response: string; cancel: string }
export interface Progress { state: 'queued' | 'running' | 'finished'; position: number | null; log: string }

/** `passing` means the request itself is fine and asking again later can work. */
export class FalProblem extends Problem {
  passing: boolean;
  constructor(status: number, message: string, passing = false) {
    super(status, message);
    this.passing = passing;
  }
}

const INLINE_LIMIT = 8 * 1024 * 1024;

interface Detail { loc?: (string | number)[]; msg?: string; type?: string }

function fieldSentence({ loc = [], msg = '' }: Detail): string {
  const field = loc.filter((part): part is string => typeof part === 'string' && part !== 'body').pop();
  const text = tidy(msg, 300).replace(/^value error, /i, '').replace(/\.$/, '');
  return field ? `${labelOf(field)}: ${text}.` : `${text}.`;
}

/** Turns fal's many error shapes into one sentence that says what happened and what to do. */
export function explain(status: number, body: unknown): FalProblem {
  const { detail, error, error_type: kind = '' } = (typeof body === 'object' && body ? body : {}) as { detail?: unknown; error?: unknown; error_type?: string };
  const details = (Array.isArray(detail) ? detail : []) as Detail[];
  const text = typeof detail === 'string' ? detail : typeof error === 'string' ? error : details.map((d) => d.msg).join(' ');
  const types = `${kind} ${details.map((d) => d.type).join(' ')}`;

  if (/content_policy|safety|nsfw/i.test(types) || /content policy|safety (system|filter|checker)|flagged|sensitive content|prohibited/i.test(text)) {
    return new FalProblem(422, 'The model\'s safety filter rejected this request. Change the prompt or the picture and try again.');
  }
  if (/no_media_generated/.test(types)) return new FalProblem(422, 'The model finished without making anything. Reword the prompt and try again.');
  if (/balance|locked|billing|payment|top up|exhausted|insufficient/i.test(text) && [401, 402, 403, 429].includes(status) || status === 402) {
    return new FalProblem(402, 'Your fal.ai balance is used up. Add credits at fal.ai/dashboard/billing, then try again.');
  }
  if (status === 401) return new FalProblem(401, 'fal.ai did not accept the key. Check it in Settings, or make a new one at fal.ai/dashboard/keys.');
  if (status === 403) return new FalProblem(403, `Your fal.ai account may not use this model. ${tidy(text, 200) || 'Choose another model.'}`);
  if (status === 404) return new FalProblem(404, 'fal.ai no longer has this. The model may have been retired: choose another one and try again.');
  if (/timeout/.test(types) || status === 504 || status === 408) return new FalProblem(504, 'The model took too long and gave up. Try again, or ask for a shorter or smaller result.', status !== 200);
  if (/image_too_(small|large)|file_(download|too_large)|unsupported_(image|media)|image_load/.test(types)) return new FalProblem(422, `The model could not use the picture. ${details.map(fieldSentence).join(' ')}`.trim());
  if (status === 400 || status === 422) {
    const why = details.length ? details.slice(0, 3).map(fieldSentence).join(' ') : tidy(text, 300);
    return new FalProblem(422, `The model did not accept these settings. ${why || 'Change them and try again.'}`);
  }
  if (status === 429) return new FalProblem(429, 'fal.ai is receiving too many requests from this account. Wait a moment and try again.', true);
  if (status >= 500) return new FalProblem(502, `The model stopped with an error on fal.ai's side (${status}). Try again in a minute, or use another model.`, true);
  return new FalProblem(422, `The model reported a problem. ${tidy(text, 300) || 'Try again, or use another model.'}`);
}

export interface FalOptions { queue: string; rest: string; key: () => string | null }

export function createFal({ queue, rest, key }: FalOptions) {
  /** Sends the key, so it accepts only the two configured origins, and never follows a redirect elsewhere. */
  const call = async (method: string, url: string, body?: unknown, signal?: AbortSignal, timeout = 60_000): Promise<unknown> => {
    if (![queue, rest].includes(new URL(url).origin)) throw new Error('Refused to send the fal key to an unknown address.');
    const secret = key();
    if (!secret) throw new FalProblem(409, 'Add your fal.ai key in Settings to generate with these models.');
    const limits = [AbortSignal.timeout(timeout), ...(signal ? [signal] : [])];
    let response: Response, text: string;
    try {
      response = await fetch(url, {
        method, redirect: 'error', signal: AbortSignal.any(limits),
        headers: { Authorization: `Key ${secret}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      text = await response.text();
    } catch {
      signal?.throwIfAborted();
      throw new FalProblem(502, 'Could not reach fal.ai. Check your internet connection and try again.', true);
    }
    let data: unknown = {};
    try { data = JSON.parse(text); } catch { /* gateways answer errors with HTML */ }
    if (!response.ok) throw explain(response.status, data);
    return data;
  };

  /** The addresses come from fal, but are used with the key attached, so anything unexpected is replaced by the documented form. */
  const ticketFrom = (model: string, answer: Record<string, unknown>): Ticket => {
    const id = answer.request_id;
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw new FalProblem(502, 'fal.ai accepted the request but gave it no number, so it cannot be followed. Check fal.ai/dashboard/requests.');
    const parts = model.split('/'), base = `${queue}/${parts.slice(0, ['workflows', 'comfy'].includes(parts[0]) ? 3 : 2).join('/')}/requests/${id}`;
    const own = (url: unknown, otherwise: string) => (typeof url === 'string' && URL.canParse(url) && new URL(url).origin === queue ? url : otherwise);
    return { id, status: own(answer.status_url, `${base}/status`), response: own(answer.response_url, base), cancel: own(answer.cancel_url, `${base}/cancel`) };
  };

  const follow = async (url: string, signal?: AbortSignal, timeout?: number) => {
    try { return await call('GET', url, undefined, signal, timeout); } catch (error) {
      if (error instanceof FalProblem && error.status === 404) throw new FalProblem(404, 'fal.ai no longer has this request. It keeps results for a limited time, so run it again.');
      throw error;
    }
  };

  return {
    /** Not repeated after a dropped connection: fal may have accepted it, and a second copy would be charged too. */
    async submit(model: string, input: Record<string, unknown>): Promise<Ticket> {
      for (let attempt = 0; ; attempt++) {
        try {
          return ticketFrom(model, await call('POST', `${queue}/${model}`, input, undefined, 120_000) as Record<string, unknown>);
        } catch (error) {
          if (!(error instanceof FalProblem) || error.status !== 429 || attempt === 3) throw error;
          await sleep(1500 * 2 ** attempt);
        }
      }
    },

    async progress(ticket: Ticket, signal?: AbortSignal): Promise<Progress> {
      const url = new URL(ticket.status);
      url.searchParams.set('logs', '1');
      const answer = await follow(url.href, signal, 30_000) as { status?: string; queue_position?: number; logs?: { message?: string }[] | null };
      const lines = (answer.logs ?? []).map((l) => (l.message ?? '').split(/[\r\n]/).filter((part) => part.trim()).pop() ?? '').filter(Boolean);
      return {
        state: answer.status === 'COMPLETED' ? 'finished' : answer.status === 'IN_PROGRESS' ? 'running' : 'queued',
        position: answer.status === 'IN_QUEUE' && typeof answer.queue_position === 'number' ? answer.queue_position : null,
        log: tidy((lines.pop() ?? '').replace(/\u001b\[[\d;]*m/g, ''), 300),
      };
    },

    async result(ticket: Ticket, signal?: AbortSignal): Promise<unknown> {
      const answer = await follow(ticket.response, signal) as { response?: unknown; error?: unknown };
      if (answer.error && answer.response === undefined) throw explain(200, answer);
      return answer.response ?? answer;
    },

    /** False when it had already finished, so there is a result to collect. */
    async cancel(ticket: Ticket): Promise<boolean> {
      try { await call('PUT', ticket.cancel, undefined, undefined, 20_000); return true; } catch (error) {
        // ALREADY_COMPLETED comes back as 400 and is the only 4xx that leaves something to collect.
        if (error instanceof FalProblem && error.status === 422) return false;
        if (error instanceof FalProblem && error.status === 404) return true;
        throw error;
      }
    },

    /** Gives fal a copy of a library picture and returns the address a model can read it from. */
    async upload(file: string, mime: string, name: string, signal?: AbortSignal): Promise<string> {
      try {
        const answer = await call('POST', `${rest}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: mime, file_name: name }, signal) as { upload_url?: string; file_url?: string };
        if (!answer.upload_url || !answer.file_url) throw new FalProblem(502, 'fal.ai did not accept the picture. Try again in a minute.', true);
        // The upload address is already signed. It gets the picture and nothing else.
        const sent = await fetch(answer.upload_url, { method: 'PUT', headers: { 'Content-Type': mime }, body: await openAsBlob(file, { type: mime }), signal: AbortSignal.any([AbortSignal.timeout(300_000), ...(signal ? [signal] : [])]) });
        await sent.body?.cancel();
        if (!sent.ok) throw new FalProblem(502, 'fal.ai did not accept the picture. Try again in a minute.', true);
        return answer.file_url;
      } catch (error) {
        signal?.throwIfAborted();
        const keyTrouble = error instanceof FalProblem && !error.passing;
        if (keyTrouble || (await stat(file)).size > INLINE_LIMIT) throw error instanceof Problem ? error : new FalProblem(502, 'The picture could not be sent to fal.ai. Check your internet connection and try again.', true);
        return `data:${mime};base64,${(await readFile(file)).toString('base64')}`;
      }
    },
  };
}
export type Fal = ReturnType<typeof createFal>;
