import { describe, expect, it } from 'vitest';
import { cardTitle, stackOf, withCard } from '../../src/engine/cards.ts';
import { coverWords, CROP, insideCrop, startCover } from '../../src/engine/cover.ts';
import { newFilm } from '../../src/engine/film.ts';
import { blankShot, readFilm } from '../../src/app/state/film.ts';
import type { Film } from '../../src/engine/types.ts';

const shot = (line: string, card = '') => withCard({ ...blankShot('sample:lake'), line }, card);
const film = (...shots: Film['shots']): Film => ({ ...newFilm('Falling into Jupiter'), shots });

describe('cover', () => {
  it('offers the big words, what the first line stresses and the name, once each', () => {
    expect(coverWords(film(shot('What if you fell into *Jupiter*?'), shot('You hit the air.', '106,000 MPH'), shot('Fast.', '106,000 mph')))).toEqual(['106,000 MPH', 'JUPITER', 'FALLING INTO JUPITER']);
    expect(coverWords(film(shot('Nobody came back.')))).toEqual(['NOBODY CAME BACK', 'FALLING INTO JUPITER']); expect(coverWords({ ...newFilm('A name that is much too long for any cover at all') })).toEqual([]);
  });
  it('starts with the shot that has the first big word', () => { const f = film(shot('One.'), shot('Two.', '90 SECONDS')); expect(startCover(f).shot).toBe(f.shots[1].id); expect(startCover(film(shot('One.'))).title.text).toBe('ONE'); expect(startCover(film()).shot).toBe(''); });
  it('keeps words inside the part that profile pages show', () => { for (const y of [0, 0.5, 1]) { const t = insideCrop({ ...cardTitle('NO GROUND'), y }, 9 / 16), half = stackOf(t.text, 9 / 16, 1, t.size).h / 2; expect(t.y - half).toBeGreaterThan(CROP); expect(t.y + half).toBeLessThan(1 - CROP); } });
  it('is saved with the film, and a broken one is left out', () => {
    const f = film(shot('One.')), cover = { ...startCover(f), t: 7, last: true }; expect(readFilm({ ...f, cover })?.cover).toMatchObject({ shot: f.shots[0].id, t: 1, last: true });
    expect(readFilm({ ...f, cover: { shot: 3 } as never })?.cover).toBeUndefined(); expect(readFilm(f)?.cover).toBeUndefined();
  });
});
