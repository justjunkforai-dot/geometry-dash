import { describe, expect, it } from 'vitest';
import { newFilm } from '../../src/engine/film.ts';
import { addOpenings, cardOf, dropOpening, MOST_OPENINGS, openingsOf, patchOpening, tidyOpenings, versionName, versionsOf, withOpening } from '../../src/engine/openings.ts';
import { hooksPrompt, readHooks, readStory, storyPrompt } from '../../src/engine/story.ts';
import { blankShot, readFilm } from '../../src/app/state/film.ts';
import type { Film } from '../../src/engine/types.ts';

const shot = (line: string) => ({ ...blankShot('sample:lake'), line });
const film = (): Film => { const shots = [shot('One.'), shot('Two.'), shot('Three.')]; return { ...newFilm('Jupiter'), shots, joins: { [shots[0].id]: { kind: 'whip', duration: 0.3 } } }; };
const H = (say: string, card: string | null = null) => ({ say, card });
const firsts = (f: Film) => openingsOf(f).map((o) => o.shot.line);

describe('openings', () => {
  it('start with the one in the film', () => { const f = film(); expect(openingsOf(f).map((o) => [o.name, o.on])).toEqual([['A', true]]); expect(openingsOf({ ...f, shots: [] })).toEqual([]); expect(versionName(f, 'A')).toBe('Jupiter'); });
  it('are added once each, up to six', () => {
    const f = addOpenings(film(), [H('B.'), H('B.'), H('One.'), H(''), H('C.', '58 MINUTES')]); expect(firsts(f)).toEqual(['One.', 'B.', 'C.']); expect(cardOf(openingsOf(f)[2].shot)).toBe('58 MINUTES'); expect(cardOf(openingsOf(f)[1].shot)).toBe('');
    expect(openingsOf(addOpenings(f, Array.from({ length: 9 }, (_, i) => H(`x${i}`)))).length).toBe(MOST_OPENINGS); expect(new Set(openingsOf(f).map((o) => o.shot.id)).size).toBe(3);
  });
  it('trade places without losing one, and the cut after the first shot stays', () => {
    const f = addOpenings(film(), [H('B.'), H('C.')]), g = withOpening(f, 2), h = withOpening(g, 0);
    expect(g.shots.map((s) => s.line)).toEqual(['C.', 'Two.', 'Three.']); expect(firsts(g)).toEqual(['One.', 'B.', 'C.']); expect(openingsOf(g).filter((o) => o.on).map((o) => o.name)).toEqual(['C']); expect(g.joins).toEqual({ [g.shots[0].id]: { kind: 'whip', duration: 0.3 } });
    expect(h).toEqual(f); expect(withOpening(f, 0)).toBe(f); expect(withOpening(f, 9)).toBe(f);
  });
  it('give one film each, the same after the first shot', () => { const f = addOpenings(film(), [H('B.'), H('C.')]), all = versionsOf(f); expect(all.map((v) => v.film.shots[0].line)).toEqual(['One.', 'B.', 'C.']); expect(all[0].film).toBe(f); for (const v of all) expect(v.film.shots.slice(1)).toEqual(f.shots.slice(1)); expect(versionName(f, 'B')).toBe('Jupiter, opening B'); });
  it('can be taken out, also the one in the film', () => {
    const f = addOpenings(film(), [H('B.'), H('C.')]); expect(firsts(dropOpening(f, 1))).toEqual(['One.', 'C.']);
    const g = dropOpening(f, 0); expect(g.shots[0].line).toBe('B.'); expect(firsts(g)).toEqual(['B.', 'C.']); const last = dropOpening(g, 1); expect(last.openings).toBeUndefined(); expect(last.shots[0].line).toBe('B.'); expect(dropOpening(last, 0)).toBe(last);
  });
  it('can be changed in place', () => { const f = addOpenings(film(), [H('B.')]); expect(firsts(patchOpening(f, 1, (s) => ({ ...s, line: 'New.' })))).toEqual(['One.', 'New.']); expect(patchOpening(f, 0, (s) => ({ ...s, line: 'New.' })).shots[0].line).toBe('New.'); });
  it('survive being stored, and repair what is broken', () => {
    const f = addOpenings(film(), [H('B.')]), back = readFilm(JSON.parse(JSON.stringify(f)))!; expect(firsts(back)).toEqual(['One.', 'B.']);
    expect(tidyOpenings([f.openings![1], f.openings![1]], f.shots, (s) => ({ ...s }))!.filter((s) => !s).length).toBe(1); expect(tidyOpenings([null, null], f.shots, (s) => s)).toBeUndefined(); expect(tidyOpenings('x', f.shots, (s) => s)).toBeUndefined(); expect(tidyOpenings([null, f.shots[1]], f.shots, (s) => ({ ...s }))![1]!.id).not.toBe(f.shots[1].id);
  });
});
describe('writing openings', () => {
  it('asks only when more than one is wanted', () => { const b = { topic: 'Jupiter', seconds: 30 }; expect(storyPrompt([b]).prompt).not.toContain('hooks'); expect(storyPrompt([{ ...b, openings: 3 }]).prompt).toMatch(/2 other first lines[\s\S]*"hooks":\[/); expect(hooksPrompt(['One.', 'Two.'], 3)).toContain('2. Two.'); expect(hooksPrompt(['One.'], 3, undefined, true)).not.toContain('JSON'); });
  it('reads them from JSON and from plain lines', () => {
    expect(readHooks({ hooks: [{ say: '"Nobody lands here."', card: 'null' }, { say: 'It took *58 minutes*.', card: '58 minutes' }, { say: ' ' }, null] })).toEqual([{ say: 'Nobody *lands* here.', card: null }, { say: 'It took *58 minutes*.', card: '58 MINUTES' }]);
    expect(readHooks('1. You are falling.\n\n- In 1995 it ended.\nC) Down there is *nothing*.').map((h) => h.say.replaceAll('*', ''))).toEqual(['You are falling.', 'In 1995 it ended.', 'Down there is nothing.']);
  });
  it('come along with a story', () => { const s = readStory({ title: 'x', lines: [{ say: 'One.' }, { say: 'Two.' }], hooks: [{ say: 'Other.', card: null }] }, { topic: 'x', seconds: 20 }); expect(s.hooks).toHaveLength(1); expect(readStory({ lines: [{ say: 'One.' }] }, { topic: 'x', seconds: 20 }).hooks).toBeUndefined(); });
});
