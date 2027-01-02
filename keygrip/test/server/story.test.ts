import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ownWords } from '../../server/story.ts';
import { EFFECTS } from '../../src/engine/effects/catalog.ts';
import { formatById } from '../../src/engine/formats.ts';
import { MOVES } from '../../src/engine/moves/catalog.ts';
import { SCORES } from '../../src/engine/sound/score.ts';
import type { Idea, Post, Story } from '../../src/engine/types.ts';
import { cleanUp, fakeService, start } from './helpers.ts';

/* Checks what Claude is asked and how its answers are checked. The stories here were written by hand, not by Claude. */

type Sent = { system: string; max_tokens: number; model: string; messages: { content: string }[]; output_config: { format: { schema: unknown } } };
let replies: (object | { status: number })[], sent: Sent[], fake: Awaited<ReturnType<typeof fakeService>>, server: Awaited<ReturnType<typeof start>>;

beforeEach(async () => {
  replies = []; sent = [];
  fake = await fakeService((_request, _url, text) => {
    sent.push(JSON.parse(text));
    const reply = replies.shift() ?? {};
    if ('status' in reply) return { status: reply.status as number, headers: { 'x-should-retry': 'false' }, body: { type: 'error', error: { type: 'api_error', message: 'Overloaded' } } };
    return { body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } } };
  });
  server = await start({ env: { ANTHROPIC_API_KEY: 'sk-ant-test-key-123456' }, claudeUrl: fake.url });
});
afterEach(async () => { await server.stop(); await fake.close(); });
afterAll(cleanUp);

const send = async <T>(route: string, body: object) => { const r = await server.json('POST', route, body); return { status: r.status, body: await r.json() as T & { error: string } }; };
const SAID = ['The Eiffel Tower was supposed to be torn down after twenty years.', 'Paris had only lent Gustave Eiffel the ground beneath it.', 'So he went looking for a reason to keep it.', 'He found one in the air, three hundred metres up.'];
const moves = ['creep', 'arc-left', 'pedestal-up', 'dolly-in'];
const line = (say: string, i: number, extra: object = {}) => ({ say, picture: `Number ${i}: wet cobbles close to the lens, an iron leg of the tower in the middle, grey roofs far behind, soft morning light.`, search: 'Iron Tower, morning fog Paris', move: moves[i % 4], effect: null, card: null, ...extra });
const post = { titles: ['Paris wanted this tower gone', 'The 20 year tower', 'Why is the Eiffel Tower still here?'], description: 'The tower was temporary. \u{1f5fc}\nA radio saved it. Would you have kept it?', tags: ['#Eiffel Tower', 'Paris', 'paris', 'history', 'engineering', 'radio'] };
const draft = (extra: object = {}, said = SAID) => ({ question: 'Why is it still there?', world: 'Paris, 1909', title: 'The borrowed tower', lines: said.map((say, i) => line(say, i)), look: 'sixteen', music: 'drift', post, ...extra });
const brief = { topic: 'Why the Eiffel Tower still stands', seconds: 16 };

describe('the story writer', () => {
  it('offers what the studio really has and returns a finished story', async () => {
    replies = [draft()];
    const { status, body } = await send<Story>('/api/story', { ...brief, channel: 'Odd history', tone: 'dry' });
    expect(status).toBe(200);
    expect(body).toEqual({
      title: 'The borrowed tower', look: 'sixteen', music: 'drift',
      lines: SAID.map((say, i) => ({ ...line(say, i), search: 'iron tower morning fog' })),
      post: { titles: post.titles, description: 'The tower was temporary.\n\nA radio saved it. Would you have kept it?', tags: ['Eiffel Tower', 'Paris', 'history', 'engineering', 'radio'] },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ model: 'claude-opus-5-6' });
    const schema = JSON.stringify(sent[0].output_config.format.schema), asked = sent[0].messages[0].content;
    for (const { id } of [...EFFECTS, ...SCORES, ...MOVES.filter((move) => move.pose)]) { expect(schema).toContain(`"${id}"`); expect(asked).toContain(`\n${id}: `); }
    for (const { id } of MOVES.filter((move) => !move.pose)) expect(asked).not.toContain(`\n${id}: `);
    expect(asked).toMatch(/Odd history[\s\S]*dry[\s\S]*16 seconds when spoken\. That is about 40 words/);
    expect(sent[0].system).not.toMatch(/[\u2014\u2013]/);
  });

  it('cleans what code can clean', async () => {
    replies = [draft({ lines: SAID.map((say, i) => line(i ? say : 'The tower \u2014 all of it \u{1f525} \u2014 was meant to be gone by 1909.', i, { effect: 'snow' })) })];
    const { body } = await send<Story>('/api/story', brief);
    expect(body.lines[0].say).toBe('The tower, all of it, was meant to be gone by 1909.');
    expect(body.lines.map(({ effect }) => effect)).toEqual(['snow', null, null, null]);
  });

  it('sends a weak draft back once, with the reasons', async () => {
    const weak = draft({ lines: [line('Did you know that the Eiffel Tower was only meant to stand for about twenty years before they tore it down?', 0), line('In this video we find out why.', 0)], post: { ...post, titles: ['Short', 'x'.repeat(90)], tags: ['one'] } });
    replies = [weak, draft()];
    expect((await send<Story>('/api/story', brief)).body.lines).toHaveLength(4);
    const again = sent[1].messages[0].content;
    for (const reason of [/worn phrase "Did you know"/, /worn phrase "In this video"/, /Line 1 has 21 words/, /Lines 1 and 2 have the same picture/, /Three titles/, /Between 5 and 10/]) expect(again).toMatch(reason);
    expect(again).toContain('The borrowed tower');

    replies = [weak, { status: 529 }];
    expect((await send<Story>('/api/story', brief)).body.lines).toHaveLength(2);
    expect(sent).toHaveLength(4);
  });

  it('keeps cards short and apart, stars rare, and neighbours different', async () => {
    const said = ['It was *meant* to *fall*.', 'Twenty *years*. That was the deal.', 'Then it *goes* to the scrapyard.', 'So Eiffel **needed** a reason.', 'He found it *three hundred metres up in* the air.', '*Radio*.', 'And *the city* kept it.'];
    const cards = [' 1889. ', '1889', 'three hundred metres', 'PARIS', 'none', null, '\u{1f5fc} 1909'];
    replies = [draft({ lines: said.map((say, i) => line(say, i, { card: cards[i], move: i < 3 ? 'creep' : moves[i % 4] })) })];
    const { body } = await send<Story>('/api/story', { ...brief, seconds: 15 });
    expect(body.lines.map(({ card }) => card)).toEqual(['1889', null, null, 'PARIS', null, null, '1909']);
    expect(body.lines.map(({ say }) => say)).toEqual(['It was *meant* to fall.', 'Twenty years. That was the deal.', 'Then it *goes* to the scrapyard.', 'So Eiffel needed a reason.', 'He found it three hundred metres up in the air.', '*Radio*.', 'And *the city* kept it.']);
    for (let i = 1; i < 7; i++) expect(body.lines[i].move).not.toBe(body.lines[i - 1].move);
  });

  it('follows the rules of a format and offers only what suits it', async () => {
    const scary = formatById.get('scary')!;
    replies = [draft({ lines: SAID.map((say, i) => line(say, i, { move: scary.moves[i] })) })];
    expect((await send<Story>('/api/story', { ...brief, format: 'scary' })).status).toBe(200);
    const schema = JSON.stringify(sent[0].output_config.format.schema), asked = sent[0].messages[0].content;
    expect(sent[0].system).toContain(scary.write);
    for (const id of [...scary.moves, ...scary.effects]) { expect(schema).toContain(`"${id}"`); expect(asked).toContain(`\n${id}: `); }
    for (const id of ['whip-pan', 'confetti']) { expect(schema).not.toContain(`"${id}"`); expect(asked).not.toContain(`\n${id}: `); }
    expect(await send('/api/story', { ...brief, format: 'opera' })).toMatchObject({ status: 400, body: { error: 'There is no kind of video called "opera".' } });
    expect((await send('/api/story', { ...brief, format: '' })).status).toBe(502);

    replies = [draft({ lines: SAID.map((say, i) => line(say, i, { move: 'creep', card: 'NOW' })) })];
    const quiet = await send<Story>('/api/story', { ...brief, format: 'mindset' });
    expect(sent.at(-2)!.messages[0].content).toMatch(/Keep it to 7/);
    expect(quiet.body.lines.every(({ card }) => card === null)).toBe(true);
  });

  it('refuses ids that do not exist and stories without lines', async () => {
    replies = [draft({ look: 'sepia' }), draft({ lines: [line(SAID[0], 0, { move: 'teleport' })] })];
    expect(await send('/api/story', brief)).toMatchObject({ status: 502, body: { error: expect.stringMatching(/could not be read/) } });
    replies = [draft({ lines: [] }), draft({ lines: [] })];
    expect(await send('/api/story', brief)).toMatchObject({ status: 502, body: { error: expect.stringMatching(/without lines/) } });
    replies = [{ status: 529 }];
    expect((await send('/api/story', brief)).status).toBe(503);
  });

  it('checks the brief', async () => {
    expect(await send('/api/story', { ...brief, topic: ' ' })).toMatchObject({ status: 400, body: { error: 'Write what the video is about first.' } });
    expect(await send('/api/story', { ...brief, seconds: 900 })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/up to 240 seconds/) } });
    expect(await send('/api/story', { ...brief, verbatim: true, topic: 'word '.repeat(601) })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/601 words/) } });
    await server.stop();
    server = await start();
    expect(await send('/api/story', brief)).toMatchObject({ status: 409, body: { error: expect.stringMatching(/free ways: install Ollama[\s\S]*copy the prompt into any free chat[\s\S]*needs a Claude API key/) } });
  });
});

describe('a script in the user\'s own words', () => {
  const script = 'The tower was \u2014 honestly \u2014 a "loan".  Paris wanted it gone by 1909!\nThen Eiffel put an antenna on it, and nobody dared to touch it again. \u{1f5fc}';
  const words = script.split(/\s+/).join(' ');

  it('is split and never changed', async () => {
    replies = [draft({}, ['The tower was, honestly, a loan.', 'Paris wanted it gone by 1909.', 'Then Eiffel put an antenna on it,', 'and nobody dared to touch it.'])];
    const { body } = await send<Story>('/api/story', { topic: script, verbatim: true, seconds: 12 });
    expect(body.lines.map(({ say }) => say).join(' ')).toBe(words);
    expect(body.lines.map(({ say }) => say)).toEqual(['The tower was \u2014 honestly \u2014 a "loan".', 'Paris wanted it gone by 1909!', 'Then Eiffel put an antenna on it,', 'and nobody dared to touch it again. \u{1f5fc}']);
    expect(sent).toHaveLength(1);
    expect(sent[0].system).toMatch(/spoken exactly as it stands/);
  });

  it('may be marked with stars, which count as no change', async () => {
    replies = [draft({}, ['The tower was, honestly, a *loan*.', 'Paris wanted it *gone by 1909*!', 'Then Eiffel put an antenna on it,', 'and nobody dared to touch it again.'])];
    const { body } = await send<Story>('/api/story', { topic: script, verbatim: true, seconds: 12 });
    expect(body.lines.map(({ say }) => say).join(' ').replaceAll('*', '')).toBe(words);
    expect(body.lines[0].say).toBe('The tower was \u2014 honestly \u2014 a "*loan*".');
  });

  it('is asked for again, and refused, when Claude rewrites it', async () => {
    replies = [draft(), draft()];
    expect(await send('/api/story', { topic: script, verbatim: true, seconds: 12 })).toMatchObject({ status: 502, body: { error: expect.stringMatching(/changed the words of your script/) } });
    expect(sent[1].messages[0].content).toMatch(/do not repeat the script word for word/);
  });

  it('survives small slips at any line end', () => {
    const own = 'one two three four five six seven eight nine ten eleven twelve';
    for (const lines of [['one two three four', 'five six seven eight', 'nine ten eleven twelve'], ['one two three four', 'six seven eight', 'nine ten eleven twelve'], ['one two three four five six seven eight nine ten eleven', 'twelve dozen'], ['one two three four five six seven eight nine ten eleven twelve', '']]) {
      expect(ownWords(own, lines)!.filter(Boolean).join(' ')).toBe(own);
    }
    expect(ownWords(own, ['twelve eleven ten', 'nine eight'])).toBeNull();
    expect(ownWords(own, [])).toBeNull();
    expect(ownWords('- "Stop!" she said', ['stop she', 'said'])).toEqual(['- "Stop!" she', 'said']);
  });
});

describe('ideas and posts', () => {
  it('brings new ideas only', async () => {
    replies = [{ ideas: [{ title: 'The borrowed tower', hook: 'Paris lent it.' }, { title: 'A bridge sold twice \u2014 really', hook: 'One man sold the same bridge twice.' }, { title: 'a bridge, sold twice, really', hook: 'Again.' }, { title: 'The clock nobody wound', hook: 'For forty years no one noticed.' }] }];
    const { body } = await send<{ ideas: Idea[] }>('/api/story/ideas', { channel: 'Odd history', count: 2, avoid: ['The Borrowed Tower!'] });
    expect(body.ideas).toEqual([{ title: 'A bridge sold twice, really', hook: 'One man sold the same bridge twice.' }, { title: 'The clock nobody wound', hook: 'For forty years no one noticed.' }]);
    expect(sent[0].messages[0].content).toMatch(/Odd history[\s\S]*- The Borrowed Tower![\s\S]*Give 2 ideas/);
    replies = [{ ideas: [{ title: 'What if the Sun went out', hook: 'Eight minutes. Then nothing.' }, { title: 'What if you fell into Jupiter?', hook: 'Used already.' }] }];
    expect((await send<{ ideas: Idea[] }>('/api/story/ideas', { channel: 'Space', count: 5, avoid: [], format: 'what-if' })).body.ideas).toEqual([{ title: 'What if the Sun went out', hook: 'Eight minutes. Then nothing.' }]);
    expect(sent[1].messages[0].content).toMatch(/kind "What if"[\s\S]*What if you fell into Jupiter\?/);
    expect(await send('/api/story/ideas', { channel: '', count: 2, avoid: [] })).toMatchObject({ status: 400, body: { error: 'Describe the channel first.' } });
  });

  it('writes other first lines for a finished script, and never the one it has', async () => {
    replies = [{ hooks: [{ say: SAID[0], card: null }, { say: 'Nobody has *ever* opened it.', card: 'NULL' }] }];
    const { status, body } = await send<{ hooks: { say: string; card: string | null }[] }>('/api/story/hooks', { lines: SAID, count: 2, format: 'what-if' });
    expect(status).toBe(200);
    expect(body.hooks).toEqual([{ say: 'Nobody has *ever* opened it.', card: null }]);
    expect(sent[0].messages[0].content).toContain(`1. ${SAID[0].replaceAll('*', '')}`);
    expect(await send('/api/story/hooks', { lines: [] })).toMatchObject({ status: 400, body: { error: 'There is no script yet.' } });
  });

  it('writes a post for a script, and asks again when something is missing', async () => {
    replies = [{ ...post, titles: [] }, post];
    const { status, body } = await send<Post>('/api/story/post', { script: SAID.join(' ') });
    expect(status).toBe(200);
    expect(body.titles).toHaveLength(3);
    expect(sent[1].messages[0].content).toMatch(/Three titles are needed/);
    expect(await send('/api/story/post', { script: '' })).toMatchObject({ status: 400, body: { error: 'There is no script yet.' } });
  });
});
