import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileFor, newMemory, searchStock, type GetJson } from '../../src/engine/stock/index.ts';
import type { Asset, StockPicture } from '../../src/engine/types.ts';
import { cleanUp, fakeService, hasFfmpeg, PNG, start, video } from './helpers.ts';

/* NASA's answers were recorded from the live service. Those of Pexels and Wikimedia follow their documentation. */

const NASA = JSON.parse(readFileSync(new URL('./fixtures/nasa-video.json', import.meta.url), 'utf8')) as { search: { collection: { items: { href: string; data: { nasa_id: string }[] }[] } }; metadata: Record<string, object>; collection: Record<string, string[]> };
const ROLLOUT = 'MAF_20190917_Artemis 1 ES Join_BROLL';

const file = (height: number, extra: object = {}) => ({ id: height, quality: height > 720 ? 'hd' : 'sd', file_type: 'video/mp4', width: Math.round((height * 9) / 16), height, fps: 25, link: `${fake.url}/files/clip-${height}.mp4`, size: height * 5000, ...extra });
const clip = (id: number, extra: object = {}) => ({
  id, width: 2160, height: 3840, url: `https://www.pexels.com/video/waves-at-night-${id}/`, image: `${fake.url}/img/clip-${id}.jpeg`, duration: 12, user: { id: 1, name: 'Ruvim Miksanskiy', url: 'https://www.pexels.com/@digitech' },
  video_files: [file(960), file(3840), file(1920), file(1280), file(1920, { file_type: 'application/x-mpegURL', link: `${fake.url}/files/clip.m3u8` }), { id: 9, quality: 'hls', file_type: 'video/mp4', width: null, height: null, link: `${fake.url}/files/none.mp4` }], video_pictures: [], ...extra,
});
const value = (text: string) => ({ value: text });
const derivative = (height: number, type = 'video/webm; codecs="vp9, opus"') => ({ src: `${fake.url}/a/ab/Storm.webm/Storm.webm.${height}p.vp9.webm`, type, title: '', shorttitle: '', transcodekey: `${height}p.vp9.webm`, width: Math.round((height * 16) / 9), height, bandwidth: height * 3000 });
const upload = (pageid: number, extra: object = {}, license = 'CC BY-SA 4.0') => ({
  pageid, ns: 6, title: `File:Storm over the sea ${pageid}.ogv`, index: pageid, videoinfo: [{
    size: 90_000_000, width: 3840, height: 2160, duration: 21.5, mime: 'video/ogg', url: `${fake.url}/a/ab/Storm.ogv`, thumburl: `${fake.url}/thumb/a/ab/Storm.ogv/500px--Storm.ogv.jpg`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Storm.ogv',
    derivatives: [{ src: `${fake.url}/a/ab/Storm.ogv`, type: 'video/ogg', width: 3840, height: 2160, bandwidth: 9e6 }, derivative(480), derivative(1080), derivative(2160), derivative(720), derivative(1080, 'application/vnd.apple.mpegurl')],
    extmetadata: { LicenseShortName: value(license), Artist: value('Ann'), AttributionRequired: value('true'), Restrictions: value('') }, ...extra,
  }],
});

let fake: Awaited<ReturnType<typeof fakeService>>, server: Awaited<ReturnType<typeof start>>, asked: URL[], answers: Record<string, unknown>, media: (url: URL) => { status?: number; headers?: Record<string, string>; body?: unknown };
beforeEach(async () => {
  asked = [];
  media = () => ({ headers: { 'content-type': 'image/jpeg' }, body: PNG });
  fake = await fakeService((_request, url) => {
    asked.push(url);
    const folder = /^\/video\/([^/]+)\/(metadata|collection)\.json$/.exec(url.pathname);
    if (folder) return { body: NASA[folder[2] as 'metadata'][decodeURIComponent(folder[1])] ?? null };
    if (url.pathname.startsWith('/v1/videos/')) return { body: answers.pexels };
    if (url.pathname === '/w/api.php') return { body: answers.commons };
    if (url.pathname === '/search') return { body: JSON.parse(JSON.stringify(NASA.search).replaceAll('https://images-assets.nasa.gov', fake.url)) };
    return url.pathname.startsWith('/v1/') ? { body: {} } : media(url);
  });
  answers = { pexels: { page: 1, per_page: 40, videos: [clip(4873)] }, commons: { query: { pages: [upload(1)] } } };
  const url = fake.url;
  server = await start({ env: { PEXELS_API_KEY: 'pexels-key-123456789', PEXELS_URL: url, OPENVERSE_URL: url, COMMONS_URL: url, NASA_URL: url } });
});
afterEach(async () => { await server.stop(); await fake.close(); });
afterAll(cleanUp);

const search = async (query: string) => await (await server.call(`/api/stock?kind=video&${query}`)).json() as { pictures: StockPicture[]; notes: string[] };
const bring = async (source: string, id: string) => { const r = await server.json('POST', '/api/stock/import', { source, id, kind: 'video' }); return { status: r.status, body: await r.json() as Asset & { error: string } }; };

describe('the search for clips', () => {
  it('asks the libraries that have clips and says how long each one is', async () => {
    const { pictures, notes } = await search('q=night');
    expect(notes).toEqual([]);
    expect(asked.some((url) => url.pathname === '/v1/images/')).toBe(false);
    expect(pictures.map((p) => p.source)).toEqual(['pexels', 'commons', 'nasa', 'nasa']);
    expect(pictures.every((p) => p.kind === 'video' && p.thumb.startsWith('/api/thumb?url='))).toBe(true);
    expect(pictures[0]).toMatchObject({ id: '4873', title: 'Waves at night', duration: 12, width: 1080, height: 1920, author: 'Ruvim Miksanskiy', mustCredit: false });
    expect(pictures[1]).toMatchObject({ id: '1', title: 'Storm over the sea 1', duration: 21.5, width: 1920, height: 1080, license: 'CC BY-SA 4.0', mustCredit: true });
    // Too long, and a partner's work, were left out. A 4K original counts as the full HD version that will be loaded.
    expect(pictures[2]).toMatchObject({ id: ROLLOUT, duration: 37, width: 1920, height: 1080, license: 'Public domain' });
    expect(pictures[3]).toMatchObject({ id: 'JB_UtahFSB_Shorter', duration: 54, width: 1280, height: 720 });
    expect((await server.call(pictures[2].thumb)).status).toBe(200);
  });

  it('leaves out what is too short, too long, too small, or not free to use', async () => {
    answers.pexels = { videos: [clip(1, { duration: 3 }), clip(2, { duration: 61 }), clip(3, { video_files: [file(960)] }), clip(4, { video_files: [] }), clip(5)] };
    answers.commons = { query: { pages: [upload(1, {}, 'CC BY-NC 4.0'), upload(2, { derivatives: [] }), upload(3, { derivatives: [], mime: 'video/webm', width: 1280, height: 720, size: 9_000_000 }), { pageid: 4 }] } };
    const { pictures } = await search('q=night');
    expect(pictures.filter((p) => p.source === 'pexels').map((p) => p.id)).toEqual(['5']);
    expect(pictures.filter((p) => p.source === 'commons').map((p) => p.id)).toEqual(['3']);
    expect((await search('q=night&shape=tall')).pictures.map((p) => p.source)).toEqual(['pexels']);
    expect((await server.call('/api/stock?q=night&kind=sound')).status).toBe(400);
  });
});

describe.runIf(hasFfmpeg)('the import of a clip', () => {
  it('loads the version nearest to full HD and keeps the credit', async () => {
    const mp4 = video('a.mp4', '-pix_fmt', 'yuv420p');
    media = () => ({ headers: { 'content-type': 'video/mp4' }, body: mp4 });
    answers.pexels = clip(4873);
    const { status, body } = await bring('pexels', '4873');
    expect(status).toBe(201);
    expect(body).toMatchObject({ kind: 'video', mime: 'video/mp4', name: 'Waves at night', recipe: { stock: { kind: 'video', source: 'pexels', id: '4873' } } });
    expect(asked.map((url) => url.pathname)).toEqual(['/v1/videos/videos/4873', '/files/clip-1920.mp4']);
  });

  it('takes the next smaller version when a file is too large', async () => {
    const webm = video('a.webm', '-c:v', 'libvpx', '-pix_fmt', 'yuv420p');
    media = (url) => ({ headers: { 'content-type': 'video/webm', ...(url.pathname.includes('1080p') ? { 'content-length': String(90 * 1024 * 1024) } : {}) }, body: webm });
    expect(await bring('commons', '1')).toMatchObject({ status: 201, body: { kind: 'video', mime: 'video/webm' } });
    expect(asked.slice(1).map((url) => url.pathname.split('/').at(-1))).toEqual(['Storm.webm.1080p.vp9.webm', 'Storm.webm.720p.vp9.webm']);
  });

  it('finds NASA files by their list, with spaces in their names', async () => {
    const mp4 = video('a.mp4', '-pix_fmt', 'yuv420p');
    media = () => ({ headers: { 'content-type': 'video/mp4' }, body: mp4 });
    expect((await bring('nasa', ROLLOUT)).status).toBe(201);
    expect(asked.at(-1)!.pathname).toBe(`/video/${encodeURIComponent(ROLLOUT)}/${encodeURIComponent(ROLLOUT)}~large.mp4`);
  });

  it('refuses a picture where a clip was promised, and files from elsewhere', async () => {
    answers.pexels = clip(1);
    expect(await bring('pexels', '1')).toMatchObject({ status: 502, body: { error: expect.stringMatching(/did not send a clip/) } });
    media = () => ({ headers: { 'content-type': 'video/mp4' }, body: PNG });
    expect((await bring('pexels', '1')).status).toBe(415);
    answers.pexels = clip(1, { video_files: [file(1920, { link: 'https://evil.example/a.mp4' })] });
    expect((await bring('pexels', '1')).status).toBe(404);
    expect((await bring('openverse', '4bc43a04-ef46-4544-a0c1-63c63f56e276')).status).toBe(400);
  });
});

describe('the same search in a web page', () => {
  const page = (body: (url: URL) => unknown) => { const seen: { url: URL; headers?: Record<string, string> }[] = []; const getJson: GetJson = async (url, init) => { const u = new URL(url); seen.push({ url: u, headers: init?.headers }); return body(u); }; return { seen, getJson }; };
  const scan = { pageid: 7, title: 'File:Cave.jpg', index: 1, imageinfo: [{ size: 1e6, width: 3000, height: 2000, mime: 'image/jpeg', url: 'https://upload.wikimedia.org/a/ab/Cave.jpg', thumburl: 'https://upload.wikimedia.org/thumb/a/ab/Cave.jpg/500px-Cave.jpg', extmetadata: { LicenseShortName: value('CC0') } }] };

  it('asks only libraries that let web pages in, and gives direct addresses', async () => {
    const { seen, getJson } = page((url) => (url.hostname === 'commons.wikimedia.org' ? { query: { pages: [scan] } } : { results: [] }));
    const { pictures, notes } = await searchStock({ q: 'Cave', shape: 'wide', page: 1, kind: 'image' }, getJson, { memory: newMemory() });
    expect(notes).toEqual([]);
    expect(seen.map(({ url }) => url.hostname)).toEqual(['api.openverse.org', 'commons.wikimedia.org']);
    expect(seen[1].url.searchParams.get('origin')).toBe('*');
    expect(pictures).toMatchObject([{ id: '7', thumb: 'https://upload.wikimedia.org/thumb/a/ab/Cave.jpg/500px-Cave.jpg' }]);
    expect(await fileFor({ source: 'commons', id: '7', kind: 'image' }, getJson)).toMatchObject({ url: 'https://upload.wikimedia.org/a/ab/Cave.jpg', picture: { title: 'Cave' } });
  });

  it('sends the Pexels key along, and turns refusals into sentences', async () => {
    const { seen, getJson } = page((url) => { if (url.hostname === 'api.pexels.com') return { photos: [] }; throw Object.assign(new Error('no'), { status: 429 }); });
    const { notes } = await searchStock({ q: 'cave' }, getJson, { pexelsKey: 'a-key', memory: newMemory() });
    expect(seen.filter(({ headers }) => headers?.authorization).map(({ url }) => url.hostname)).toEqual(['api.pexels.com']);
    expect(notes).toEqual(['Openverse is getting too many requests right now. Try again in a few minutes.', 'Wikimedia Commons is getting too many requests right now. Try again in a few minutes.']);
    await expect(fileFor({ source: 'pexels', id: '1' }, getJson)).rejects.toThrow(/needs an API key/);
    await expect(fileFor({ source: 'commons', id: '../1' }, getJson)).rejects.toThrow(/not a picture id/);
  });
  it('notices when Wikimedia reports trouble inside a good answer', async () => {
    const { getJson } = page((url) => (url.hostname === 'commons.wikimedia.org' ? { error: { code: 'ratelimited', info: 'You have exceeded your rate limit.' } } : { results: [] }));
    const { pictures, notes } = await searchStock({ q: 'moon' }, getJson, { memory: newMemory() });
    expect(pictures).toEqual([]);
    expect(notes).toEqual(['Wikimedia Commons is getting too many requests right now. Try again in a few minutes.']);
  });


  it('stops waiting when the person has moved on', async () => {
    const stop = new AbortController(), search = searchStock({ q: 'cave' }, () => new Promise(() => {}), { signal: stop.signal, memory: newMemory() });
    stop.abort();
    await expect(search).rejects.toThrow();
  });
});
