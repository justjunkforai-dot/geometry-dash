import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Plan } from '../../src/engine/types.ts';
import { cleanUp, start } from './helpers.ts';

/* Checks what is sent to Claude and how every kind of answer is handled. The answers are written here, not made by Claude. */

type Sent = Record<string, unknown> & { system: string; messages: { content: string }[]; output_config: { effort: string; format: { schema: unknown } } };
type Reply = { status?: number; stop?: string; text?: string; error?: string };

let replies: Reply[], sent: { body: Sent; headers: Record<string, unknown> }[], server: Awaited<ReturnType<typeof start>>;
const claude = createServer((request, response) => {
  let text = '';
  request.on('data', (part) => { text += part; }).on('end', () => {
    sent.push({ body: JSON.parse(text), headers: request.headers });
    const { status = 200, stop = 'end_turn', text: answer = '', error } = replies.shift() ?? {};
    response.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
    response.end(JSON.stringify(error ? { type: 'error', error: { type: 'api_error', message: error } } : {
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: stop, stop_sequence: null,
      content: [{ type: 'thinking', thinking: '', signature: 'x' }, ...(answer ? [{ type: 'text', text: answer }] : [])], usage: { input_tokens: 1, output_tokens: 1 },
    }));
  });
});

beforeEach(async () => {
  replies = []; sent = [];
  if (!claude.listening) await new Promise<void>((done) => claude.listen(0, '127.0.0.1', done));
  server = await start({ env: { ANTHROPIC_API_KEY: 'sk-ant-test-key-123456' }, claudeUrl: `http://127.0.0.1:${(claude.address() as AddressInfo).port}` });
});
afterEach(async () => { await server.stop(); });
afterAll(() => { claude.closeAllConnections(); claude.close(); cleanUp(); });

const shot = { title: 'The climb', picture: 'A keeper in a yellow coat \u2014 seen from below', action: 'She climbs.', move: 'push-in', effect: null, look: 'film', duration: 3.2 };
const plan = (extra: object = {}) => JSON.stringify({ title: 'Last Light', logline: 'A keeper lights the lamp one last time.', shots: [shot, { ...shot, effect: 'rain', duration: 90 }], ...extra });
const request = {
  idea: 'A lighthouse keeper\'s last night', count: 2, seconds: 8, aspect: '9:16',
  moves: [{ id: 'push-in', label: 'Push in', hint: 'Draws us closer' }, { id: 'orbit', label: 'Orbit', hint: '' }], effects: [{ id: 'rain', label: 'Rain', hint: '' }], looks: [{ id: 'film', label: 'Film', hint: '' }],
};
const direct = async (body: object = request, route = '/api/director') => { const r = await server.json('POST', route, body); return { status: r.status, body: await r.json() as Plan & { error: string; prompt: string } }; };

describe('the Director', () => {
  it('asks for a plan that can only use what the studio has', async () => {
    replies = [{ text: plan() }];
    const { status, body } = await direct();
    expect(status).toBe(200);
    expect(body).toMatchObject({ title: 'Last Light', shots: [{ move: 'push-in', effect: null, duration: 3 }, { effect: 'rain', duration: 15 }] });
    expect(body.shots[0].picture).toBe('A keeper in a yellow coat, seen from below');

    const { body: asked, headers } = sent[0];
    expect(asked).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16000, fallbacks: 'default', output_config: { effort: 'medium' } });
    for (const field of ['temperature', 'top_p', 'thinking', 'tool_choice', 'tools']) expect(asked).not.toHaveProperty(field);
    expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(headers.authorization).toBe('Bearer sk-ant-test-key-123456');
    const schema = JSON.stringify(asked.output_config.format.schema);
    expect(schema).toContain('"enum":["push-in","orbit"]');
    expect(schema).toContain('"enum":["film"]');
    expect(asked.messages[0].content).toMatch(/last night[\s\S]*exactly 2 shots, about 8 seconds[\s\S]*9:16[\s\S]*push-in: Push in\. Draws us closer/);
    expect(asked.system).not.toMatch(/\u2014/);
  });

  it('tries once more when the answer does not fit, and then says so', async () => {
    replies = [{ stop: 'schema_enforcement_failed', text: '{"title":' }, { text: plan() }];
    expect((await direct()).status).toBe(200);
    replies = [{ text: plan({ shots: [{ ...shot, move: 'teleport' }] }) }, { text: '{"title": "cut' }];
    expect(await direct()).toMatchObject({ status: 502, body: { error: expect.stringMatching(/could not be read/) } });
    expect(sent).toHaveLength(4);
  });

  it.each<[string, Reply, number, RegExp]>([
    ['a refusal', { stop: 'refusal' }, 422, /declined/],
    ['a cut-off answer', { stop: 'max_tokens', text: '{' }, 502, /fewer shots/],
    ['a wrong key', { status: 401, error: 'invalid x-api-key' }, 409, /did not accept the API key/],
    ['too many requests', { status: 429, error: 'rate limited' }, 429, /Wait a minute/],
    ['no credit', { status: 400, error: 'Your credit balance is too low to access the Anthropic API.' }, 402, /credit is used up/],
    ['an organization without data retention', { status: 400, error: 'This model requires 30-day data retention.' }, 409, /30-day data retention/],
    ['a busy service', { status: 529, error: 'Overloaded' }, 503, /busy/],
  ])('explains %s', async (_name, reply, status, message) => {
    replies = [reply];
    const answer = await direct();
    expect(answer.status).toBe(status);
    expect(answer.body.error).toMatch(message);
  });

  it('rewrites a rough idea into a prompt', async () => {
    replies = [{ text: '{"prompt":"Steam curls from the cup \\u2014 the camera eases closer."}' }];
    expect(await direct({ idea: 'coffee', task: 'image-to-video', move: 'Push in' }, '/api/director/prompt')).toEqual({ status: 200, body: { prompt: 'Steam curls from the cup, the camera eases closer.' } });
    expect(sent[0].body.messages[0].content).toContain('Camera move: Push in');
  });

  it('asks for a key instead of making something up', async () => {
    await server.stop();
    server = await start();
    expect(await direct()).toMatchObject({ status: 409, body: { error: expect.stringMatching(/needs a Claude API key/) } });
    expect(await direct({ ...request, idea: ' ' })).toMatchObject({ status: 400, body: { error: 'Describe the idea first.' } });
  });
});
