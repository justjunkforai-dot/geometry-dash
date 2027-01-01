import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Asset, StockPicture } from '../../src/engine/types.ts';
import { cleanUp, fakeService, PNG, start } from './helpers.ts';

/* The NASA answer was recorded from the live service. The other three follow the published documentation of each service. */

const NASA = JSON.parse(readFileSync(new URL('./fixtures/nasa-search.json', import.meta.url), 'utf8'));
const UUID = '4bc43a04-ef46-4544-a0c1-63c63f56e276';

const photo = (id: number, extra: object = {}) => ({
  id, width: 3024, height: 3780, url: `https://www.pexels.com/photo/brown-rocks-${id}/`, photographer: 'Joey Farina', photographer_url: 'https://www.pexels.com/@joey', photographer_id: 680589, avg_color: '#978E82', liked: false, alt: 'Brown rocks during golden hour',
  src: { original: `${fake.url}/img/pexels-${id}.jpeg`, large2x: '', large: '', medium: `${fake.url}/img/pexels-${id}-medium.jpeg`, small: '', portrait: '', landscape: '', tiny: '' }, ...extra,
});
const bark = (extra: object = {}) => ({
  id: UUID, title: 'Tree Bark Photo', indexed_on: '2022-08-27T17:39:48Z', foreign_landing_url: 'https://stocksnap.io/photo/XNVBVXO3B7', url: 'https://cdn.stocksnap.io/img-thumbs/960w/XNVBVXO3B7.jpg', creator: 'Tim Sullivan',
  license: 'cc0', license_version: '1.0', provider: 'stocksnap', source: 'stocksnap', category: 'photograph', filesize: 896128, filetype: 'jpg', mature: false, height: 4016, width: 6016, thumbnail: `https://api.openverse.org/v1/images/${UUID}/thumb/`, ...extra,
});
const value = (text: string) => ({ value: text, source: 'commons-desc-page' });
const page = (pageid: number, index: number, license: string, extra: object = {}, meta: object = {}) => ({
  pageid, ns: 6, title: `File:Sea_cave ${pageid}.jpg`, index, imagerepository: 'local', imageinfo: [{
    size: 4_000_000, width: 3000, height: 2000, thumburl: `${fake.url}/thumb/a/ab/Cave.jpg/500px-Cave.jpg`, thumbwidth: 500, thumbheight: 333, url: `${fake.url}/a/ab/Cave-${pageid}.jpg`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:Cave_${pageid}.jpg`, mime: 'image/jpeg',
    extmetadata: { LicenseShortName: value(license), Artist: value('<a href="//commons.wikimedia.org/wiki/User:Ann" title="User:Ann">Ann &amp; Bo</a><span style="display: none;">Unknown author</span>'), AttributionRequired: value('true'), Restrictions: value(''), ...meta }, ...extra,
  }],
});

let fake: Awaited<ReturnType<typeof fakeService>>, server: Awaited<ReturnType<typeof start>>;
let asked: { path: string; url: URL; key?: string; agent?: string }[], broken: Record<string, { status: number; headers?: Record<string, string> }>, answers: Record<string, unknown>, picture: { status?: number; headers?: Record<string, string>; body?: unknown };

beforeEach(async () => {
  asked = []; broken = {}; answers = {}; picture = { headers: { 'content-type': 'image/png' }, body: PNG };
  fake = await fakeService((request, url) => {
    asked.push({ path: url.pathname, url, key: request.headers.authorization, agent: request.headers['user-agent'] });
    const kind = url.pathname.startsWith('/v1/images') ? 'openverse' : url.pathname === '/w/api.php' ? 'commons' : url.pathname === '/search' ? 'nasa' : 'pexels';
    if (/\/(img|a|thumb)\//.test(url.pathname)) return picture;
    return broken[kind] ?? { body: answers[kind] ?? {} };
  });
  answers = { openverse: { result_count: 1, page_count: 1, page_size: 20, page: 1, results: [bark()] }, commons: { batchcomplete: true, query: { pages: [page(2, 2, 'CC BY-SA 4.0'), page(1, 1, 'Public domain')] } }, nasa: NASA, pexels: { page: 1, per_page: 40, photos: [photo(2014422), photo(7)], total_results: 2 } };
  const url = fake.url;
  server = await start({ env: { PEXELS_API_KEY: 'pexels-key-123456789', PEXELS_URL: url, OPENVERSE_URL: url, COMMONS_URL: url, NASA_URL: url } });
});
afterEach(async () => { await server.stop(); await fake.close(); });
afterAll(cleanUp);

const search = async (query: string) => { const r = await server.call(`/api/stock?${query}`); return { status: r.status, ...await r.json() as { pictures: StockPicture[]; notes: string[]; error: string } }; };
const bring = async (source: string, id: string) => { const r = await server.json('POST', '/api/stock/import', { source, id }); return { status: r.status, body: await r.json() as Asset & { error: string } }; };
const from = (path: string) => asked.filter((entry) => entry.path === path);

describe('the search for stock pictures', () => {
  it('asks every library at once and mixes what they find', async () => {
    const { pictures, notes } = await search('q=Sea%20cave');
    expect(notes).toEqual([]);
    expect(pictures.slice(0, 5).map((p) => `${p.source} ${p.id}`)).toEqual(['pexels 2014422', `openverse ${UUID}`, 'commons 1', expect.stringMatching(/^nasa /), 'pexels 7']);
    for (const p of pictures) expect(p.thumb, p.source).toMatch(/^\/api\/thumb\?url=/);
    expect(pictures[0]).toMatchObject({ title: 'Brown rocks during golden hour', author: 'Joey Farina', license: 'Pexels License', mustCredit: false, width: 3024, height: 3780, page: 'https://www.pexels.com/photo/brown-rocks-2014422/' });
    expect(pictures[1]).toMatchObject({ title: 'Tree Bark Photo', license: 'CC0', mustCredit: false, page: 'https://stocksnap.io/photo/XNVBVXO3B7' });
    expect(pictures.find((p) => p.source === 'commons' && p.id === '2')).toMatchObject({ title: 'Sea cave 2', author: 'Ann & Bo', license: 'CC BY-SA 4.0', mustCredit: true });
    expect((await server.call(pictures[0].thumb)).headers.get('content-type')).toBe('image/png');
  });

  it('sends the key to Pexels only, and says nothing about the person', async () => {
    await search('q=cave&shape=tall&page=2');
    expect(from('/v1/search')[0].key).toBe('pexels-key-123456789');
    expect(asked.filter((entry) => entry.key && entry.path !== '/v1/search')).toEqual([]);
    for (const { agent } of asked) expect(agent).toBe('picture-search-client/1.0');
    expect(Object.fromEntries(from('/v1/search')[0].url.searchParams)).toMatchObject({ query: 'cave', orientation: 'portrait', page: '2' });
    expect(Object.fromEntries(from('/v1/images/')[0].url.searchParams)).toMatchObject({ license: 'cc0,pdm,by,by-sa', aspect_ratio: 'tall', page: '2', page_size: '20' });
    expect(Object.fromEntries(from('/w/api.php')[0].url.searchParams)).toMatchObject({ gsroffset: '40', gsrnamespace: '6', gsrsearch: 'cave filetype:bitmap filew:>899 fileh:>899' });
    await search('q=insource:/x/ -cat "a"');
    expect(from('/w/api.php')[1].url.searchParams.get('gsrsearch')).toBe('insource x cat a filetype:bitmap filew:>899 fileh:>899');
  });

  it('keeps only pictures that may be used and changed', async () => {
    answers.openverse = { results: ['by', 'by-nc', 'by-nd', 'by-nc-sa', 'by-sa', 'pdm'].map((license, i) => bark({ id: UUID.replace(/^4/, String(i)), license, license_version: '2.0' })) };
    const odd = { imageinfo: [] };
    answers.commons = { query: { pages: [...['CC BY 3.0 br', 'CC BY-NC 2.0', 'CC BY-ND 4.0', 'GFDL', 'Fair use', 'CC0', 'CC BY-SA 2.5'].map((license, i) => page(i + 1, i, license)), page(20, 20, 'CC0', {}, { Restrictions: value('trademarked') }), page(21, 21, 'CC0', { mime: 'image/tiff' }), odd] } };
    const { pictures } = await search('q=cave');
    expect(pictures.filter((p) => p.source === 'openverse').map((p) => p.license)).toEqual(['CC BY 2.0', 'CC BY-SA 2.0', 'Public domain']);
    expect(pictures.filter((p) => p.source === 'commons').map((p) => p.license)).toEqual(['CC BY 3.0 br', 'CC0', 'CC BY-SA 2.5']);
    const nasa = pictures.filter((p) => p.source === 'nasa');
    expect(nasa.map((p) => p.id)).not.toContain('ARC-1977-AC77-0359');
    // The original of this one is stored sideways, so the largest upright version is used.
    expect(nasa.find((p) => p.id === 'art002e009280b')).toMatchObject({ width: 1280, height: 1920 });
    expect(nasa.every((p) => Math.min(p.width, p.height) >= 900)).toBe(true);
  });

  it('drops small pictures and the wrong shape', async () => {
    answers.pexels = { photos: [photo(1), photo(2, { width: 4000, height: 2000 }), photo(3, { width: 800, height: 2000 }), photo(4, { width: 2000, height: 2100 })] };
    const ids = async (shape: string) => (await search(`q=cave&shape=${shape}`)).pictures.filter((p) => p.source === 'pexels').map((p) => p.id);
    expect(await ids('tall')).toEqual(['1']);
    expect(await ids('wide')).toEqual(['2']);
    expect(await ids('square')).toEqual(['4']);
    expect(await search('q=cave&shape=round')).toMatchObject({ status: 400, error: expect.stringMatching(/"tall", "wide" or "square"/) });
    expect(await search('q=%20')).toMatchObject({ status: 400, error: expect.stringMatching(/a word or two/) });
  });

  it('goes on without a library that fails, and leaves a busy one alone', async () => {
    broken = { openverse: { status: 429, headers: { 'retry-after': '120' } }, commons: { status: 500 }, pexels: { status: 401 } };
    const { status, pictures, notes } = await search('q=cave');
    expect(status).toBe(200);
    expect(new Set(pictures.map((p) => p.source))).toEqual(new Set(['nasa']));
    expect(notes).toEqual([expect.stringMatching(/Pexels did not accept the API key/), expect.stringMatching(/Openverse is getting too many requests/), expect.stringMatching(/Wikimedia Commons could not answer/)]);
    broken = {};
    expect((await search('q=cave')).notes).toEqual([expect.stringMatching(/Openverse/)]);
    expect(from('/v1/images/')).toHaveLength(1);
    expect(from('/search')).toHaveLength(1);
    expect(from('/w/api.php')).toHaveLength(2);
  });

  it('leaves Pexels out without a key', async () => {
    await server.json('PUT', '/api/keys', { pexels: null });
    await server.stop();
    server = await start({ env: { OPENVERSE_URL: fake.url, COMMONS_URL: fake.url, NASA_URL: fake.url, PEXELS_URL: fake.url } });
    expect((await search('q=cave')).pictures.some((p) => p.source === 'pexels')).toBe(false);
    expect(from('/v1/search')).toEqual([]);
    expect(await bring('pexels', '7')).toMatchObject({ status: 409, body: { error: expect.stringMatching(/needs an API key/) } });
  });
});

describe('the import of a stock picture', () => {
  it('looks it up again and keeps the credit with the file', async () => {
    answers.pexels = photo(7);
    const { status, body } = await bring('pexels', '7');
    expect(status).toBe(201);
    expect(body).toMatchObject({ kind: 'image', origin: 'upload', name: 'Brown rocks during golden hour', width: 3, height: 2, recipe: { stock: { id: '7', source: 'pexels', author: 'Joey Farina', license: 'Pexels License' } } });
    expect(asked.map((entry) => [entry.path, entry.key])).toEqual([['/v1/photos/7', 'pexels-key-123456789'], ['/img/pexels-7.jpeg', undefined]]);
  });

  it('asks Wikimedia for a smaller version of a huge scan', async () => {
    answers.commons = { query: { pages: [page(5, 0, 'CC BY 4.0', { width: 12_000, height: 9000, thumburl: `${fake.url}/thumb/a/ab/Cave.jpg/3840px-Cave.jpg` })] } };
    const { status, body } = await bring('commons', '5');
    expect(status).toBe(201);
    expect(asked.at(-1)!.path).toBe('/thumb/a/ab/Cave.jpg/3840px-Cave.jpg');
    expect((body.recipe as { stock: StockPicture }).stock.thumb).toContain('500px-Cave.jpg');
  });

  it('takes Openverse pictures from Openverse itself', async () => {
    answers.openverse = bark();
    picture = { headers: { 'content-type': 'image/png' }, body: PNG };
    const own = `/v1/images/${UUID}/thumb/`;
    expect((await bring('openverse', UUID)).status).toBe(201);
    expect(asked.at(-1)!).toMatchObject({ path: own });
    expect(asked.at(-1)!.url.search).toBe('?full_size=true&compressed=false');
  });

  it('refuses what it cannot trust', async () => {
    for (const [source, id] of [['pexels', 'https://evil.example/a.jpg'], ['openverse', '../secrets'], ['commons', '1|2'], ['nasa', 'a\nb']]) expect((await bring(source, id)).status, id).toBe(400);
    expect((await bring('getty', '1')).status).toBe(400);
    expect(asked).toEqual([]);

    answers.pexels = photo(7, { src: { original: 'https://evil.example/a.jpg', medium: `${fake.url}/img/a.jpg` } });
    expect(await bring('pexels', '7')).toMatchObject({ status: 404 });
    answers.pexels = photo(7);
    picture = { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } };
    expect(await bring('pexels', '7')).toMatchObject({ status: 403 });
    picture = { headers: { 'content-type': 'text/html' }, body: PNG };
    expect(await bring('pexels', '7')).toMatchObject({ status: 502, body: { error: expect.stringMatching(/did not send a picture/) } });
    picture = { headers: { 'content-type': 'image/png' }, body: Buffer.from('<html>hello</html>') };
    expect((await bring('pexels', '7')).status).toBe(415);
    picture = { headers: { 'content-type': 'image/png', 'content-length': String(80 * 1024 * 1024) }, body: PNG };
    expect((await bring('pexels', '7')).status).toBe(413);
    answers.commons = { query: { pages: [page(5, 0, 'CC BY-NC 4.0')] } };
    expect(await bring('commons', '5')).toMatchObject({ status: 404, body: { error: expect.stringMatching(/licence does not allow/) } });
    expect((await (await server.call('/api/assets')).json()).assets).toEqual([]);
  });
});
