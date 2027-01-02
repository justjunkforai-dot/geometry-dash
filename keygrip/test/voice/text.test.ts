import { describe, expect, it } from 'vitest';
import { phonemize } from 'phonemizer';
import { align, breaths, guess, read, SOUNDS, spokenForms, wordsOf } from '../../src/engine/voice/text.ts';

const say = async (t: string) => (await phonemize(t, 'en-us')).join(' ');
const forms = (t: string) => spokenForms(wordsOf(t)).join(' ');

describe('what is said for what is written', () => {
  it.each([
    ['It cost $5 million in 1977.', 'It cost 5 million dollars in 19 77.'],
    ['Only $3.50!', 'Only 3 dollars and 50 cents!'],
    ['A $1 bill, a $20 bill', 'A 1 dollar bill, a 20 dollar bill'],
    ['about 1,250 people', 'about 1250 people'],
    ['3.5% of 10-20 cases', '3 point 5 percent of 10 to 20 cases'],
    ['Dr. Lee vs. Mr. Fox', 'Doctor Lee versus Mister Fox'],
    ['in 2005 and 1900 and 1905', 'in 2005 and 19 hundred and 19 oh 5'],
    ['at 7:05 or 9:00', 'at 7 oh 5 or 9 o\'clock'],
    ['a $2b company', 'a 2 billion dollar company'],
  ])('%s', (text, want) => expect(forms(text)).toBe(want));
  it('keeps one form per written word', () => { const w = wordsOf('NASA paid $5 million — in 1977 — for #1.'); expect(spokenForms(w)).toHaveLength(w.length); });
});

describe('which sound belongs to which word', () => {
  it.each(['In 1977, NASA launched a message to strangers, and nobody knows who will find it.', 'The cost of the whole thing? $5 million, or 3.5% of it.', "You've never seen one of these. Nobody has.", 'It was a kind of a trap: and it worked!'])('%s', async (text) => {
    const words = wordsOf(text), { sounds, owner } = await read(words, say, 'american');
    const seen = [...owner].filter((o) => o >= 0);
    expect(new Set(seen).size).toBe(words.length);
    // Words come in order: time never runs backwards in a caption.
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect([...sounds].every((c) => c in SOUNDS)).toBe(true);
  });
  it('survives words the full reading swallows', () => expect([...align('əvðə', ['ʌv', 'ðiː'])]).toEqual([0, 0, 1, 1]));
});

it('breaks long text only where a speaker would', () => {
  const text = Array.from({ length: 12 }, () => 'This is a sentence of eight words, roughly.').join(' '), parts = breaths(wordsOf(text));
  expect(parts.flat().join(' ')).toBe(text); expect(parts.length).toBeGreaterThan(1);
  for (const p of parts) { expect(p.length).toBeLessThanOrEqual(42); expect(p[p.length - 1]).toMatch(/[.,]$/); }
});
it('guesses a believable length', () => expect(guess('In 1977, NASA launched a message to strangers, and nobody knows who will find it.')).toBeGreaterThan(4));
