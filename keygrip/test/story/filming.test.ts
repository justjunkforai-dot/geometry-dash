import { describe, expect, it } from 'vitest';
import { clipLength, filmPrompt, gigabytes, remaining } from '../../src/engine/filming.ts';
import { HAPPENINGS } from '../../src/engine/happenings.ts';
import { moveById } from '../../src/engine/moves/catalog.ts';
import { newFilm } from '../../src/engine/film.ts';
import { readStory, storyPrompt, storySchema } from '../../src/engine/story.ts';
import type { Asset, Film, Job, Shot, StoryBrief } from '../../src/engine/types.ts';
import { place, withTake } from '../../src/app/takes.ts';
import { blankShot, readFilm } from '../../src/app/state/film.ts';

describe('what a video model is told', () => {
  it('has the action first when the picture is known, and the scene first when it is not', () => {
    const d = { scene: 'A lion on a dune', action: 'It turns to *dust*', camera: 'slow push in' }; expect(filmPrompt({ ...d, fromPicture: true })).toMatch(/^It turns to dust\. A lion on a dune\. Camera: Slow push in\./); expect(filmPrompt(d)).toMatch(/^A lion on a dune\. It turns to dust\./);
  });
  it('keeps voices and music out when somebody narrates', () => { expect(filmPrompt({ action: 'x', sound: true, narrated: true })).toContain('Nobody speaks and there is no music'); expect(filmPrompt({ action: 'x', sound: true })).not.toContain('Nobody'); expect(filmPrompt({ action: 'x' })).not.toContain('sound'); });
  it('is never empty', () => { expect(filmPrompt({})).toContain('everything that can move does'); });
  it('offers wild ideas that exist once each and name real camera moves', () => { expect(new Set(HAPPENINGS.map((h) => h.id)).size).toBe(HAPPENINGS.length); expect(HAPPENINGS.length).toBeGreaterThan(25); for (const h of HAPPENINGS) { if (h.camera) expect(moveById.has(h.camera), h.id).toBe(true); expect(h.action.length).toBeGreaterThan(60); expect(h.action).toMatch(/\.$/); } });
  it('covers the shot with the shortest clip that is long enough', () => { const d = ['3', '5', '8', '10']; expect([2.2, 3.1, 3.2, 5.1, 7, 14].map((s) => clipLength(d, s))).toEqual(['3', '3', '5', '5', '8', '10']); expect(clipLength([], 4)).toBe('5'); });
  it('says sizes and times the way people do', () => { expect([42e9, 4.25e9, 3.2e8].map(gigabytes)).toEqual(['42 GB', '4.3 GB', '320 MB']); expect(remaining(6e9, 1e7)).toBe('about 10 minutes left'); expect(remaining(1e6, 1e7)).toBe('less than a minute left'); expect(remaining(9e10, 1e7)).toBe('about 3 hours left'); expect(remaining(1, null)).toBe(''); });
});

describe('a story for a film of clips', () => {
  const brief = { topic: 'Jupiter', seconds: 20, filmed: true }, answer = { title: 'T', look: 'none', music: 'none', lines: [{ say: 'You fall.', card: null, picture: 'A man above clouds', action: 'He tumbles down', search: 'sky', move: 'dolly-in', effect: null }], post: {} };
  it('asks for what moves, and only then', () => { expect(JSON.stringify(storySchema(undefined, true))).toContain('"action"'); expect(JSON.stringify(storySchema())).not.toContain('"action"'); const all = (b: object) => { const p = storyPrompt([b as StoryBrief]); return p.system + p.prompt; }; expect(all(brief)).toContain('video model films each picture'); expect(all({ ...brief, filmed: undefined })).not.toContain('video model films each picture'); });
  it('reads it', () => { expect(readStory(answer, brief).lines[0]).toMatchObject({ action: 'He tumbles down' }); expect(readStory(answer, { ...brief, filmed: undefined }).lines[0]).not.toHaveProperty('action'); });
});

const shot = (id: string, line?: string): Shot => ({ ...blankShot('sample:lake'), id, line, titles: [], brief: { picture: 'A lake', search: 'lake', action: 'A wave' }, effects: [{ id: 'glitch', amount: 1 }] });
const asset = (id: string, duration = 3.1): Asset => ({ id, kind: 'video', name: id, url: `/media/${id}`, mime: 'video/mp4', width: 704, height: 1280, duration, bytes: 1, createdAt: 1, origin: 'generated', recipe: null } as unknown as Asset);
const job = (id: string, film: string, to: string, source = 'sample:lake', task = 'image-to-video'): Job => ({ id, status: 'done', request: { model: 'local-film/ltx-2.3', task, prompt: 'x', for: { film, shot: to, source } }, modelName: 'LTX-2.3', position: null, log: '', error: null, assets: [asset(`clip-${id}`)], createdAt: 1, finishedAt: 2 } as unknown as Job);
const film = (...shots: Shot[]): Film => ({ ...newFilm('F'), id: 'film', shots });

describe('a finished clip', () => {
  it('takes the place of the picture and keeps words, look and length', () => {
    const before = { ...shot('a', 'A line.'), duration: 2.4, look: { id: 'noir', amount: 0.5 } }, after = withTake(before, asset('x'), 'sample:lake'); expect(after).toMatchObject({ id: 'a', line: 'A line.', duration: 2.4, look: before.look, source: 'asset:x', clip: { start: 0, length: 2.4, width: 704, height: 1280 }, moves: [], effects: [], speed: 'linear', sound: { volume: 0.45 }, brief: { action: 'A wave', still: 'sample:lake' } });
    expect(withTake({ ...before, duration: 8 }, asset('x'), undefined).clip!.length).toBeCloseTo(3.1); expect(withTake({ ...before, line: undefined }, asset('x'), undefined).sound.volume).toBe(0.8);
  });
  it('goes only to its own shot, and not if that shows something else by now', () => {
    const f = film(shot('a'), shot('b'), { ...shot('c'), source: 'sample:fox' }), jobs = [job('1', 'film', 'b'), job('2', 'film', 'c'), job('3', 'film', 'gone')]; const out = place(f, jobs, jobs); expect(out.shots.map((s) => s.source)).toEqual(['sample:lake', 'asset:clip-1', 'sample:fox']); expect(place(f, [jobs[1]], jobs)).toBe(f);
  });
  it('replaces an older take of the same shot, and remembers the first picture', () => {
    const one = job('1', 'film', 'a'), f = place(film(shot('a')), [one], [one]), two = job('2', 'film', 'a', 'asset:clip-1'), g = place(f, [two], [two, one]); expect(g.shots[0]).toMatchObject({ source: 'asset:clip-2', brief: { still: 'sample:lake' } });
    // Two takes asked for at once: the second finds the first already there.
    const late = job('3', 'film', 'a'); expect(place(f, [late], [late, one]).shots[0].source).toBe('asset:clip-3');
  });
  it('serves every opening that shows the same picture, and no other', () => {
    const f = { ...film(shot('a', 'One.'), shot('b', 'Two.')), openings: [null, { ...shot('o', 'Other.') }, { ...shot('p', 'Third.'), source: 'sample:fox' }] } as Film, one = job('1', 'film', 'a'), g = place(f, [one], [one]); expect(g.openings!.map((s) => s?.source)).toEqual([undefined, 'asset:clip-1', 'sample:fox']); expect(g.openings![1]!.line).toBe('Other.'); expect(g.shots[1].source).toBe('sample:lake');
  });
  it('survives being stored', () => { const one = job('1', 'film', 'a'), g = place(film(shot('a', 'L.')), [one], [one]), back = readFilm(JSON.parse(JSON.stringify(g)))!; expect(back.shots[0].brief).toEqual({ picture: 'A lake', search: 'lake', action: 'A wave', still: 'sample:lake' }); expect(back.shots[0].clip).toEqual(g.shots[0].clip); const bad = JSON.parse(JSON.stringify(g)); bad.shots[0].brief.still = 'https://elsewhere/x.png'; expect(readFilm(bad)!.shots[0].brief).not.toHaveProperty('still'); });
});
