import { describe, expect, it } from 'vitest';
import { EFFECTS } from '../../src/engine/effects/catalog.ts';
import { LOOKS } from '../../src/engine/looks/catalog.ts';
import { LOCAL_MOVES } from '../../src/engine/moves/catalog.ts';
import { SCORES } from '../../src/engine/sound/score.ts';
import { FORMATS, formatById, withFormat } from '../../src/engine/formats.ts';
import { cardFor, keywords, looseJson, matchPictures, plainStory, readAnswer, readStory, storyPrompt, storySchema, stress } from '../../src/engine/story.ts';
import { CAPTION_STYLES } from '../../src/engine/captions.ts';
import { VOICES } from '../../src/engine/voice/voices.ts';
import type { Kit, StoryBrief } from '../../src/engine/types.ts';

const brief: StoryBrief = { topic: 'What if you fell into Jupiter?', seconds: 45, format: 'what-if' };
const line = (say: string, more = {}) => ({ say, card: null, picture: 'clouds', search: 'storm clouds', move: 'dolly-in', effect: null, ...more });
const plan = (lines: unknown[], more = {}) => ({ title: 'Falling', look: 'teal', music: 'pulse', lines, post: { titles: ['Falling into Jupiter'], description: 'A long way down.', tags: ['#space'] }, ...more });

describe('formats', () => {
  it('only uses moves, effects, looks, scores, voices and caption styles that exist', () => {
    const has = (list: { id: string }[]) => new Set(list.map((x) => x.id)), moves = has(LOCAL_MOVES), fx = has(EFFECTS), looks = has(LOOKS), songs = has(SCORES), voices = has(VOICES), styles = has(CAPTION_STYLES);
    for (const f of FORMATS) {
      expect([...new Set(f.moves)].filter((m) => !moves.has(m)), f.id).toEqual([]); expect(f.moves.length).toBe(new Set(f.moves).size); expect(f.effects.filter((e) => !fx.has(e)), f.id).toEqual([]);
      expect(f.kit.look === 'auto' || looks.has(f.kit.look!), f.id).toBe(true); expect(songs.has(f.kit.music!), f.id).toBe(true); expect(voices.has(f.kit.voice.replace('local:', '')), f.id).toBe(true); expect(styles.has(f.kit.style), f.id).toBe(true);
      expect(f.ideas.length).toBeGreaterThanOrEqual(4);
    }
  });
  it('sets a kit up and leaves alone what a format says nothing about', () => {
    const kit = { narration: { voice: 'local:af_heart', speed: 1, volume: 1.2 }, captions: { on: false, style: 'quiet', accent: '#fff', y: 0.7, size: 1.2 }, shape: '1:1', pictures: 'mine', format: null, overlay: { handle: '@me', bar: true } } as unknown as Kit, next = withFormat(kit, 'scary');
    expect(next).toMatchObject({ format: 'scary', shape: '1:1', pictures: 'mine', look: 'day-for-night', overlay: { handle: '@me' }, narration: { voice: 'local:af_nicole', volume: 1.2 }, captions: { on: true, style: 'single', y: 0.7 } });
    expect(withFormat({ ...kit, narration: { ...kit.narration, voice: 'eleven:abc' } }, 'scary').narration.voice).toBe('eleven:abc');
    expect(withFormat(next, null)).toEqual({ ...next, format: null });
  });
});

describe('reading a script without help', () => {
  it('finds the number worth showing', () => {
    expect(cardFor('At 3:07 am the radio came on')).toBe('3:07 AM'); expect(cardFor('It fell for 1,000 miles before it stopped')).toBe('1,000 MILES'); expect(cardFor('In 1925 he sold it')).toBe('1925');
    expect(cardFor('After 10 seconds you are gone')).toBe('10 SECONDS'); expect(cardFor('One of 3 brothers')).toBeNull(); expect(cardFor('Nothing here')).toBeNull(); expect(cardFor('It is 60% water')).toBe('60%');
  });
  it('stresses the last word that means something, and only once', () => { expect(stress('Nobody came for the keeper.')).toBe('Nobody came for the *keeper*.'); expect(stress('He went back to it.')).toBe('He went back to it.'); expect(stress('A *red* door stood there')).toBe('A *red* door stood there'); });
  it('builds a whole story from plain text', () => {
    const s = plainStory('In 1900 a ship passed a dark lighthouse. Nobody answered the signal. The table was set for dinner. One chair lay on the floor.', 'mystery');
    expect(s.lines).toHaveLength(4); expect(s.lines[0].card).toBe('1900'); expect(s.lines.every((l, i) => i === 0 || l.move !== s.lines[i - 1].move)).toBe(true); expect(s.lines.every((l) => formatById.get('mystery')!.moves.includes(l.move))).toBe(true); expect(s.music).toBe('drift'); expect(s.look).toBe('silver'); expect(s.post.titles[0]).toContain('1900');
  });
  it('looks for things, not for filler', () => { expect(keywords('And then the old lighthouse in Scotland went dark')).toMatch(/lighthouse Scotland/); });
});

describe('reading what a chat answered', () => {
  const good = JSON.stringify(plan([line('You fall.'), line('It gets hot.', { move: 'super-push' })]));
  it('takes JSON out of fences, greetings and goodbyes', () => { for (const t of [good, `\`\`\`json\n${good}\n\`\`\``, `Here you go!\n\n${good}\n\nWant another one?`, good.replace(/,"post"/, ',\n"post"')]) expect((looseJson(t) as { title: string }).title).toBe('Falling'); });
  it('repairs typographic quotes and stray commas', () => { expect(looseJson('{“title”: “Falling”, “lines”: [1, 2,],}')).toEqual({ title: 'Falling', lines: [1, 2] }); });
  it('keeps brackets inside sentences', () => { expect(looseJson('{"a":"one } two { three \\" four"} bye')).toEqual({ a: 'one } two { three " four' }); });
  it('says what is wrong in words a person can act on', () => { expect(() => looseJson(good.slice(0, -30))).toThrow(/stops in the middle/); expect(() => looseJson('Sorry, no.')).toThrow(/no plan/); expect(() => looseJson('{"a": nope}')).toThrow(/damaged/); });
  it('reads several videos, one video, and a plain script', () => {
    expect(readAnswer(`{"videos":[${good},${good}]}`, [brief, brief])).toHaveLength(2); expect(readAnswer(good, [brief])[0].title).toBe('Falling'); expect(readAnswer(`[${good}]`, [brief])).toHaveLength(1);
    expect(readAnswer('You fall. It gets hot. Nobody hears you.', [brief])[0].lines).toHaveLength(3); expect(readAnswer('First video. It is short.\n\nSecond video. Also short.', [brief, brief])).toHaveLength(2);
  });
  it('mends a story that breaks the rules', () => {
    const s = readStory(plan([line('You fall \u2014 and fall.', { move: 'dolly-in', card: '10 seconds' }), line('Hotter now.', { move: 'dolly-in', effect: 'unicorns', card: '10 SECONDS' }), line(''), line('Dark.', { move: 'nonsense', search: '', card: 'this is far too long for a card' })], { look: 'sepia', music: 'jazz' }), brief);
    expect(s.lines.map((l) => l.say)).toEqual(['You fall, and fall.', 'Hotter now.', 'Dark.']); expect(s.lines.map((l) => l.card)).toEqual(['10 SECONDS', null, null]); expect(s.lines[1].effect).toBeNull(); expect(new Set(s.lines.map((l) => l.move)).size).toBe(3); expect(s).toMatchObject({ look: 'none', music: 'pulse', post: { tags: ['space'] } });
  });
  it('cuts a line that runs on into shots of its own', () => { const s = readStory(plan([line('The wind here is three times faster than any hurricane, and it never stops, not once in three hundred years of watching it.')]), brief); expect(s.lines.length).toBeGreaterThan(1); });
  it('never lets a writer change a finished script', () => { const own = 'The door was open. Nobody was home.', s = readStory(plan([line('The door stood open.'), line('Nobody was home.')]), { topic: own, seconds: 30, verbatim: true }); expect(s.lines.map((l) => l.say.replace(/\*/g, ''))).toEqual(['The door was open.', 'Nobody was home.']); expect(readStory(plan([line('The *door* was open.'), line('Nobody was home.')]), { topic: own, seconds: 30, verbatim: true }).lines[0].say).toBe('The *door* was open.'); });
  it('refuses an empty answer', () => expect(() => readStory({}, brief)).toThrow(/no script/));
});

describe('asking', () => {
  it('puts the rules of the format and only its tools into the prompt', () => {
    const { system, prompt } = storyPrompt([brief]); expect(system).toMatch(/hook/); expect(prompt).toContain(formatById.get('what-if')!.write); expect(prompt).toContain('What if you fell into Jupiter?'); expect(prompt).toContain('super-push'); expect(prompt).not.toContain('heartbeat');
    expect(prompt.length + system.length).toBeLessThan(7500); expect(storyPrompt([brief], true).prompt.length).toBeLessThan(prompt.length);
  });
  it('asks for several at once, in order', () => { const { prompt } = storyPrompt([brief, { ...brief, topic: 'What if the Moon left?' }]); expect(prompt).toContain('"videos"'); expect(prompt).toMatch(/1\. What if you fell[\s\S]*2\. What if the Moon left/); });
  it('offers a schema a small model can be held to', () => { const s = JSON.stringify(storySchema('fake')); expect(s).toContain('punch-steps'); expect(s).not.toContain('bullet-time'); });
});

describe('pictures for a story when nobody chose any', () => {
  const shelf = [{ source: 'cow', words: 'cow cattle grass' }, { source: 'tower', words: 'lighthouse tower sea' }, { source: 'city', words: 'city street taxi' }], line = (say: string, search = '') => ({ say, search, picture: '' });
  it('show what the line talks about', () => expect(matchPictures([line('This lighthouse has been empty since 1900.'), line('Three *cities* went dark.'), line('The cows knew first.')], shelf, ['x'])).toEqual(['tower', 'city', 'cow']));
  it('use the words for searching as well', () => expect(matchPictures([line('Nobody came back.', 'old lighthouse')], shelf, ['x'])).toEqual(['tower']));
  it('take turns where nothing fits, and never come twice in a row', () => { const got = matchPictures([line('Nobody knows.'), line('A lighthouse.'), line('The lighthouse again.'), line('And then silence.'), line('Nothing.')], shelf, ['tower', 'a', 'b']); got.slice(1).forEach((g, i) => expect(g).not.toBe(got[i])); expect(got.every(Boolean)).toBe(true); });
});
