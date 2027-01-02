/** One way to ask for structured answers, and how Claude gives them. Models on this computer do it in `local.ts`. */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { Problem } from './problem.ts';

const MODEL = 'claude-opus-5-6';

export interface Question<T> {
  system: string;
  brief: string;
  shape: z.ZodType<T>;
  signal: AbortSignal;
  /** What to tell people when the answer ran out of room. */
  tooLong: string;
  maxTokens?: number;
  /** Milliseconds. */
  timeout?: number;
}
export type Ask = <T>(question: Question<T>) => Promise<T>;

/** Text from a model is shown to people and sent to other models, so it follows the house style even when the model forgets. */
export const clean = (text: string) => text.replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ').trim();

export const menu = (name: string, items: { id: string; label: string; hint: string }[]) =>
  `<${name}>\n${items.map(({ id, label, hint }) => `${id}: ${[label, hint].filter(Boolean).join('. ')}`).join('\n')}\n</${name}>`;
export const oneOf = (items: { id: string }[]) => z.enum([...new Set(items.map((i) => i.id))]);

function explain(error: unknown): Problem {
  if (error instanceof Problem) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new Problem(499, 'The request was cancelled.');
  if (error instanceof Anthropic.AuthenticationError) return new Problem(409, 'Claude did not accept the API key. Check it in Settings, or make a new one at platform.claude.com.');
  if (error instanceof Anthropic.PermissionDeniedError) return new Problem(409, 'This API key may not use Claude Opus 5.6. Check the workspace of the key at platform.claude.com.');
  if (error instanceof Anthropic.RateLimitError) return new Problem(429, 'Claude is receiving too many requests from this account. Wait a minute and try again.');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new Problem(504, 'Claude took too long to answer. Try again, or ask for something shorter.');
  if (error instanceof Anthropic.APIConnectionError) return new Problem(502, 'Could not reach Claude. Check your internet connection and try again.');
  if (error instanceof Anthropic.APIError) {
    const text = error.message;
    if (/credit balance|billing/i.test(text)) return new Problem(402, 'Your Claude API credit is used up. Add credit at platform.claude.com, then try again.');
    if (/retention/i.test(text)) return new Problem(409, 'Claude Opus 5.6 needs 30-day data retention, which is switched off for the organization of this API key. Use a key from another organization.');
    if (error instanceof Anthropic.NotFoundError) return new Problem(409, 'This API key has no access to Claude Opus 5.6. Check the workspace of the key at platform.claude.com.');
    console.error(`Claude answered with ${error.status} (${error.requestID ?? 'no request id'}).`);
    if ((error.status ?? 500) >= 500) return new Problem(503, 'Claude is busy right now. Try again in a minute.');
    return new Problem(502, 'Claude could not handle this request. Shorten the idea and try again.');
  }
  throw error;
}

export function createClaude(key: () => string | null, baseURL?: string): Ask {
  return async ({ system, brief, shape, signal, tooLong, maxTokens = 16_000, timeout = 240_000 }) => {
    const apiKey = key();
    if (!apiKey) throw new Problem(409, 'Claude needs an API key. Add one in Settings.');
    const client = new Anthropic({ apiKey, authToken: null, ...(baseURL ? { baseURL } : {}), timeout });
    try {
      // The second try is for an answer that did not fit the shape. The SDK already repeats failed connections.
      for (let attempt = 0; attempt < 2; attempt++) {
        const message = await client.beta.messages.create({
          model: MODEL, max_tokens: maxTokens, system,
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          output_config: { effort: 'medium', format: betaZodOutputFormat(shape) },
          messages: [{ role: 'user', content: brief }],
        }, { signal });
        if (message.stop_reason === 'refusal') throw new Problem(422, 'Claude declined this idea. Describe it differently and try again.');
        if (message.stop_reason === 'max_tokens') throw new Problem(502, tooLong);
        if (message.stop_reason !== 'end_turn') continue;
        // With a fallback the first text can belong to the model that stopped. The last one is the answer.
        const text = message.content.filter((block) => block.type === 'text').at(-1)?.text ?? '';
        try {
          const answer = shape.safeParse(JSON.parse(text));
          if (answer.success) return answer.data;
        } catch { /* cut-off JSON: ask once more */ }
      }
    } catch (error) { throw explain(error); }
    throw new Problem(502, 'Claude\'s answer could not be read, twice. Try again, or describe the idea more simply.');
  };
}
