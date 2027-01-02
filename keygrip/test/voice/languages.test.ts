import { describe, expect, it } from 'vitest';
import { joined } from '../../src/engine/voice/espeak.ts';
import { guessLang, langOf, LANGUAGES, writeIn, writeRule } from '../../src/engine/voice/languages.ts';
import { read, SOUNDS, wordsOf } from '../../src/engine/voice/text.ts';
import { voiceFor, VOICES, voicesIn } from '../../src/engine/voice/voices.ts';
import { splitScript } from '../../src/engine/narration.ts';
import { keywords, storyPrompt, stress } from '../../src/engine/story.ts';
import { existsSync } from 'node:fs';

const SAID = { en: 'What if you fell into Jupiter? There is nothing to land on.', hi: 'अगर आप बृहस्पति में गिर जाएँ तो क्या होगा?', es: '¿Qué pasaría si cayeras en Júpiter? No hay suelo donde aterrizar.', fr: "Et si vous tombiez dans Jupiter ? Il n'y a pas de sol.", it: "E se cadessi dentro Giove? Non c'è un suolo, solo la caduta.", pt: 'E se você caísse em Júpiter? Não há chão para pousar.' } as const;
describe('languages', () => {
  it('are recognised from a sentence', () => { for (const [lang, text] of Object.entries(SAID)) expect(guessLang(text), lang).toBe(lang); });
  it('are not guessed from nothing', () => { for (const t of ['', '1995', 'Jupiter', 'NASA, 58%']) expect(guessLang(t), t).toBeNull(); });
  it('each have a voice, a greeting and the files for it', () => { for (const l of LANGUAGES) { expect(voicesIn(l.id).length, l.id).toBeGreaterThan(0); if (l.id !== 'en') expect(guessLang(l.hello) ?? l.id, l.id).toBe(l.id); } for (const v of VOICES) expect(existsSync(`public/voices/${v.id}.bin`), v.id).toBe(true); expect(existsSync('public/voices/sounds.bin')).toBe(true); expect(new Set(VOICES.map((v) => v.id)).size).toBe(VOICES.length); });
  it('find a voice that speaks them, and leave other voices alone', () => { expect(langOf(voiceFor('local:am_michael', SAID.hi))).toBe('hi'); expect(voiceFor('local:hm_psi', SAID.hi)).toBe('local:hm_psi'); expect(voiceFor('local:am_michael', SAID.en)).toBe('local:am_michael'); for (const v of ['eleven:abc', 'own:1', 'none']) expect(voiceFor(v, SAID.es)).toBe(v); });
  it('stress a word that matters', () => { expect(stress('अगर आप बृहस्पति में गिर जाएँ तो क्या होगा?')).toBe('अगर आप बृहस्पति में *गिर* जाएँ तो क्या होगा?'); expect(stress('No hay suelo donde aterrizar, nunca.')).toContain('*aterrizar*'); expect(keywords(SAID.hi)).toContain('बृहस्पति'); });
  it('reach the writer', () => {
    expect(writeIn('Jupiter', 'local:hm_omega')).toBe('hi'); expect(writeIn(SAID.es, 'local:am_michael')).toBe('es'); expect(writeIn(SAID.en, 'local:am_michael')).toBeUndefined(); expect(writeRule('en', 'it')).toBe('');
    const ask = (language?: 'hi') => storyPrompt([{ topic: 'Jupiter', seconds: 30, language }]).prompt; expect(ask('hi')).toContain('Devanagari'); expect(ask()).not.toContain('native speaker');
  });
});
describe('reading another language', () => {
  const sound = async (t: string) => [...t.toLowerCase()].filter((c) => c in SOUNDS).join('');
  it('takes two letters without a gap for one sound', () => { expect(joined('dʒ_ˈo_v_e')).toBe('ʤˈove'); expect(joined('t_s')).toBe('ts'); expect(joined('p_ˈi_tsː_a')).toBe('pˈiʦːa'); expect(joined('ˈoː_ɡ_aː | (en)_j_uː_(hi) l_a- β_ˈeɪ_n_t_e')).toBe('ˈoːɡaː juː la βˈAnte'); });
  it('keeps every word and knows its sounds', async () => { const words = wordsOf('¿Qué pasa aquí? Nada, nunca.'), { sounds, owner } = await read(words, sound, 'other'); expect(sounds).not.toMatch(/[¿¡]/); for (let i = 0; i < words.length; i++) expect([...owner].includes(i), words[i]).toBe(true); });
  it('leaves French signs with their word', () => { expect(wordsOf('Jupiter ? Oui : « non » !')).toEqual(['Jupiter\u00a0?', 'Oui\u00a0:', '«\u00a0non\u00a0»\u00a0!']); expect(wordsOf('a\u00a0b  c')).toEqual(['a', 'b', 'c']); });
  it('says years the Hindi way', async () => { const heard: string[] = []; await read(wordsOf('1995 में 1900 तक 2005'), async (t) => { heard.push(t); return ''; }, 'other'); expect(heard[0]).toBe('19 सौ 95 में 19 सौ तक 2005'); });
  it('ends sentences at a danda', () => { expect(splitScript('वह 58 मिनट तक चला। फिर वह खामोश हो गया।').length).toBe(2); });
});
