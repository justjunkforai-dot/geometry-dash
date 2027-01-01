import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { wordsFrom, type Speech, type Voice } from '../../server/speech.ts';
import { cleanUp, fakeService, start } from './helpers.ts';

/* A stand-in for ElevenLabs that answers the way its documentation describes. No real voice was used. */

const KEY = 'eleven-test-key-987654321', MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(61)]);
const timed = (text: string, each = 0.1) => ({ characters: [...text], character_start_times_seconds: [...text].map((_, i) => i * each), character_end_times_seconds: [...text].map((_, i) => (i + 1) * each) });
const wrong = (status: number, code: string, message = 'No.') => ({ status, body: { detail: { type: 'error', code, status: code, message, request_id: 'x' } } });

let fake: Awaited<ReturnType<typeof fakeService>>, server: Awaited<ReturnType<typeof start>>;
let asked: { route: string; key: unknown; body: Record<string, unknown> }[], failures: { status: number; body: unknown }[];

beforeEach(async () => {
  asked = []; failures = [];
  fake = await fakeService((request, url, text) => {
    asked.push({ route: url.pathname + url.search, key: request.headers['xi-api-key'], body: text ? JSON.parse(text) : {} });
    const failure = failures.shift();
    if (failure) return failure;
    if (url.pathname === '/v2/voices') {
      const second = url.searchParams.get('next_page_token') === 'more';
      return { body: second ? { voices: [{ voice_id: 'abc', name: 'Mine', labels: {}, description: 'My own voice.', preview_url: 'http://169.254.169.254/x.mp3' }], has_more: false, next_page_token: null } : {
        voices: [
          { voice_id: 'JBF', name: 'George - Warm, Captivating Storyteller', category: 'premade', labels: { accent: 'british' }, preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/JBF/a.mp3' },
          { voice_id: 'XB0', name: 'Aria', labels: { accent: 'american', descriptive: 'husky', age: 'middle_aged', gender: 'female', use_case: 'narrative_story' }, preview_url: null },
        ], has_more: true, total_count: 3, next_page_token: 'more' } };
    }
    return { body: { audio_base64: MP3.toString('base64'), alignment: timed(JSON.parse(text).text), normalized_alignment: null } };
  });
  server = await start({ env: { ELEVENLABS_API_KEY: KEY, ELEVENLABS_URL: fake.url } });
});
afterEach(async () => { await server.stop(); await fake.close(); });
afterAll(cleanUp);

const speak = async (body: object) => { const r = await server.json('POST', '/api/speech', { voice: 'JBF', text: 'The lamp went out.', speed: 1, ...body }); return { status: r.status, body: await r.json() as Speech & { error: string } }; };

describe('the words of a recording', () => {
  it('keep punctuation, order and time', () => {
    expect(wordsFrom('Go on, then.', timed('Go on, then.'))).toEqual([{ text: 'Go', at: 0, end: 0.2 }, { text: 'on,', at: 0.3, end: 0.6 }, { text: 'then.', at: 0.7, end: 1.2 }]);
  });
  it.each([['Zwölf  Häuser\nund 🏠 eins.', timed('Zwölf Häuser und 🏠 eins.')], ['It cost $5 in 1912.', timed('It cost five dollars in nineteen twelve.')], ['No times at all', null], ['a', timed('')]])('always add up to the text: %s', (text, alignment) => {
    const words = wordsFrom(text, alignment, 2);
    expect(words.map((word) => word.text).join(' ')).toBe(text.split(/\s+/).join(' '));
    let now = 0;
    for (const word of words) { expect(word.at).toBeGreaterThanOrEqual(now); expect(word.end).toBeGreaterThanOrEqual(word.at); now = word.end; }
    expect(now).toBeGreaterThan(0);
  });
});

describe('ElevenLabs', () => {
  it('lists the voices of the account without outside addresses', async () => {
    const { voices } = await (await server.call('/api/speech/voices')).json() as { voices: Voice[] };
    expect(voices).toEqual([
      { id: 'JBF', name: 'George', hint: 'Warm, Captivating Storyteller', preview: '/api/speech/voices/JBF/preview' },
      { id: 'XB0', name: 'Aria', hint: 'Husky, American, middle aged, female, narrative story', preview: null },
      { id: 'abc', name: 'Mine', hint: 'My own voice.', preview: null },
    ]);
    await server.call('/api/speech/voices');
    expect(asked.map(({ key }) => key)).toEqual([KEY, KEY]);
    expect((await server.call('/api/speech/voices/abc/preview')).status).toBe(404);
  });

  it('speaks once and then remembers, also after a restart', async () => {
    const { status, body } = await speak({ text: ' The lamp  went out. ', speed: 1.1 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ audio: MP3.toString('base64'), mime: 'audio/mpeg' });
    expect(body.words.map((word) => word.text)).toEqual(['The', 'lamp', 'went', 'out.']);
    expect(asked).toEqual([{ route: '/v1/text-to-speech/JBF/with-timestamps?output_format=mp3_44100_128', key: KEY, body: { text: 'The lamp went out.', model_id: 'eleven_multilingual_v2', voice_settings: { speed: 1.1 } } }]);

    await server.stop();
    server = await start({ data: server.data, env: { ELEVENLABS_URL: fake.url } });
    expect((await speak({ speed: 1.1 })).body).toEqual(body);
    expect(asked).toHaveLength(1);
    expect(await speak({ speed: 1 })).toMatchObject({ status: 409, body: { error: expect.stringMatching(/need an API key/) } });
  });

  it('pays once for the same line asked twice at the same moment, and keeps to the speeds there are', async () => {
    await Promise.all([speak({}), speak({}), speak({ speed: 3 }), speak({ speed: 0.3 })]);
    expect(asked.map(({ body }) => (body.voice_settings as { speed: number }).speed).sort()).toEqual([0.7, 1, 1.2]);
  });

  it('waits when too many lines are spoken at once', async () => {
    failures = [wrong(429, 'concurrent_limit_exceeded')];
    expect((await speak({})).status).toBe(200);
    expect(asked).toHaveLength(2);
  });

  it.each<[string, number, { status: number; body: unknown }, RegExp]>([
    ['a wrong key', 409, wrong(401, 'invalid_api_key'), /did not accept the API key/],
    ['an empty account', 402, wrong(401, 'quota_exceeded'), /credits are used up/],
    ['a key without permission', 409, wrong(401, 'missing_permissions'), /may not do that/],
    ['a voice outside the plan', 402, wrong(402, 'payment_required'), /plan does not include/],
    ['a voice that is gone', 404, wrong(404, 'voice_not_found'), /not in your ElevenLabs account/],
    ['a strange text', 502, wrong(400, 'invalid_parameters', `Bad text for ${KEY}.`), /It says: Bad text for \[key\]/],
    ['an outage', 503, { status: 500, body: null }, /busy/],
  ])('explains %s', async (_name, status, failure, message) => {
    failures = [failure];
    const answer = await speak({});
    expect(answer.status).toBe(status);
    expect(answer.body.error).toMatch(message);
    expect(JSON.stringify(answer.body)).not.toContain(KEY);
    expect((await speak({})).status).toBe(200);
  });

  it('checks what it is asked to say', async () => {
    expect(await speak({ text: 'a'.repeat(1501) })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/under 1500 characters/) } });
    expect(await speak({ text: ' ' })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/nothing to say/) } });
    expect((await speak({ voice: '../v2/voices' })).status).toBe(400);
    expect(asked).toEqual([]);
  });
});
