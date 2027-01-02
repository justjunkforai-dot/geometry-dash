/**
 * Stories by a model on a home computer. It gets one small task at a time, with few choices and short rules: first the words, then a
 * picture for each of them, then the post. Code does everything that does not need imagination.
 */
import { writeRule } from '../../src/engine/voice/languages.ts';
import { z } from 'zod';
import { ACTION } from '../../src/engine/filming.ts';
import { LOOKS } from '../../src/engine/looks/catalog.ts';
import { SCORES } from '../../src/engine/sound/score.ts';
import { splitScript } from '../../src/engine/narration.ts';
import { cardFor, keywords, stress } from '../../src/engine/story.ts';
import type { Post, Story, StoryBrief } from '../../src/engine/types.ts';
import { oneOf, type Ask } from '../claude.ts';
import { oneStar, postFaults, scriptFaults, tidyLine, tidyLines, tidyPost, wordsOf, type RawLine, type Rules } from './rules.ts';

const PLAIN = 'Plain words. No emoji, no dashes, no hashtags.';

const scripter = ({ most, format, cards }: Rules) => `You write scripts for short vertical videos. A voice reads them and every line gets its own picture. People leave after one second if nothing grabs them.

Rules:
1. Line 1 is the hook. It says the strangest thing of the whole story at once, or asks the question nobody can leave alone. No greeting, no announcement, no background.
2. One thought per line, ${Math.max(3, Math.min(5, most - 4))} to ${most} words. Short. Spoken. Like telling a friend.
3. Every line says something new that can be seen or touched: a number, a name, a place, an object, a part of the body. Never the same thought in other words.
4. Each line makes people need the next one. Think "but" and "so".
5. In the middle something turns out differently than expected. Mark it with a very short line.
6. The last line lands hard and leads back to the first line. No moral, no goodbye.
7. Put *stars* around one word in about every third line: the word that hits.${cards ? '\n8. "card" is a big word on screen: a number, a time, a year or a place of at most 16 characters. Use null on most lines.' : '\n8. "card" is always null.'}
${format?.id === 'scary' ? 'The story is invented.' : 'Only facts you are sure of. A wrong number is worse than no number.'} Never write "did you know", "in this video", "imagine", "little did they know" or "buckle up". ${PLAIN}

An example of the rhythm, about another subject:
The Eiffel Tower was built to be *torn down*.
Twenty years. That was the deal.
Then it goes to the scrapyard.
So Gustave Eiffel needed a reason to keep it.
He found it three hundred metres up.
*Radio.*
From the top, the army could hear the enemy talk.
In 1914 it caught a message from the German front.
The cavalry has stopped. It cannot go on.
Paris attacked, and Paris *held*.
Nobody ever asked for the scrapyard again.
The tower was only meant to *visit*.`;

const PAINTER = `You choose the pictures for a narrated video. For every line you describe one photo that fits what is said at that moment.

Rules:
1. "picture": one or two sentences, 15 to 35 words, in English. Say what is close to the camera, what is in the middle and what is far behind it, and where the light comes from.
2. Show things that exist and can be photographed: a place, an object, hands, an animal, weather, a machine. If the line is an idea, find a thing that stands for it.
3. Every picture shows something different: first wide, then a close detail, then another place.
4. Each picture stands alone. Never "the same man" or "he". Say again what we see.
5. No words, numbers, signs or screens in the picture. No famous faces.
6. "search": two or three plain English words for that picture in a photo library. Things, not ideas. "lightning storm", "old brass key".
7. "move": the camera move that fits. Never the same twice in a row.
8. "effect": null for most lines. Only where the line is about exactly that.
"world" comes first: the time, colours and light all pictures share, in under fifteen words.`;

const POSTER = `You write the text that goes with a finished short video, so that people who like such things find it and stop.

Rules:
1. "titles": three different titles, each under 60 characters. One states the strangest fact. One names the best detail. One asks a question. The video must keep what they promise.
2. "description": two or three short sentences. The first says what the video is about, in words people search for. The last asks the viewers something they want to answer. Do not give the ending away.
3. "tags": 6 to 8 words or short phrases people search for, from specific to broad. No "#".
4. "title": the name of the project, two to five words.
Say only what the script says. ${PLAIN}`;

const Lines = (least: number, most: number) => z.object({
  plan: z.string().catch('').describe('What is strange about this, and how it ends, in one sentence'),
  lines: z.array(z.object({ say: z.string().catch(''), card: z.string().nullable().catch(null) })).min(least).max(most),
});

interface Said { say: string; card: string | null }

/** Shortens by splitting, which changes nothing that is said. */
const fit = (lines: Said[], { most }: Rules): Said[] => lines.flatMap(({ say, card }) => {
  const text = oneStar(tidyLine(say));
  return wordsOf(text).length > most + 2 ? splitScript(text, most).map((part, i) => ({ say: part, card: i ? null : card })) : [{ say: text, card }];
}).filter(({ say }) => say);

const wanted = (brief: StoryBrief, rules: Rules) => [
  rules.format ? `<format>\n${rules.format.label}: ${rules.format.hint}.\n${rules.format.write}\n</format>` : '',
  brief.channel ? `<channel>\n${brief.channel}\n</channel>` : '', brief.tone ? `<tone>\n${brief.tone}\n</tone>` : '',
  `<topic>\n${brief.topic}\n</topic>`,
].filter(Boolean).join('\n\n');

type Note = (text: string) => void;

async function words(ask: Ask, brief: StoryBrief, rules: Rules, signal: AbortSignal, note: Note): Promise<Said[]> {
  note('Writing the script');
  const shape = Lines(Math.max(1, rules.lines - 2), rules.lines + 4);
  const length = `Write the script: ${rules.lines} lines, about ${rules.words} words in all, in the language of the topic.${brief.language ? ` ${writeRule(brief.language, 'every line and card')}` : ''}${rules.format ? ' The rules of the format win over all others.' : ''}`;
  const question = { system: scripter(rules), shape, signal, tooLong: 'The script grew too long to finish. Ask for a shorter video.' };
  const judge = (lines: Said[]) => { const fitted = fit(lines, rules); return { lines: fitted, faults: fitted.length ? scriptFaults(fitted.map(({ say }) => say), rules) : ['There are no lines.'] }; };

  const first = judge((await ask({ ...question, brief: `${wanted(brief, rules)}\n\n${length}` })).lines);
  if (!first.faults.length) return first.lines;
  note('Improving the script');
  const again = `${wanted(brief, rules)}\n\n<draft>\n${first.lines.map(({ say, card }) => (card ? `[${card}] ${say}` : say)).join('\n')}\n</draft>\n\n${length} This is your draft. Write it again, better, and fix this:\n${first.faults.slice(0, 6).map((fault) => `- ${fault}`).join('\n')}`;
  const second = await ask({ ...question, brief: again }).then((draft) => judge(draft.lines), (error) => { if (first.lines.length && !signal.aborted) return null; throw error; });
  return second?.lines.length && second.faults.length <= first.faults.length ? second.lines : first.lines;
}

/** Ten at a time: with more, a small model starts to repeat itself, and it loses count. */
const BATCH = 10;
async function pictures(ask: Ask, brief: StoryBrief, lines: Said[], rules: Rules, signal: AbortSignal, note: Note): Promise<RawLine[]> {
  const out: RawLine[] = [];
  let world = '';
  for (let from = 0; from < lines.length; from += BATCH) {
    const some = lines.slice(from, from + BATCH);
    note(`Choosing pictures ${from + 1} to ${from + some.length} of ${lines.length}`);
    const one = z.object({
      picture: z.string().catch(''), ...(brief.filmed ? { action: z.string().catch('') } : {}), search: z.string().catch(''), move: oneOf(rules.moves).catch(''),
      effect: oneOf(rules.effects).nullable().catch(null),
    });
    // One named place for each line, so that no picture can slip to the line next to it.
    const shape = z.object({ world: z.string().catch(''), ...Object.fromEntries(some.map((_, i) => [`line${from + i + 1}`, one])) }) as unknown as z.ZodType<Record<string, z.infer<typeof one>> & { world: string }>;
    const list = (items: { id: string; hint: string }[]) => items.map(({ id, hint }) => `${id}: ${hint}`).join('\n');
    const task = [
      `<subject>\n${brief.verbatim ? brief.topic.slice(0, 600) : brief.topic}\n</subject>`, brief.tone ? `<tone>\n${brief.tone}\n</tone>` : '',
      `<moves>\n${list(rules.moves)}\n</moves>`, `<effects>\n${list(rules.effects)}\n</effects>`,
      world ? `<world>\n${world}\n</world>` : '', out.length ? `<earlier>\n${out.slice(-3).map(({ picture }) => picture).join('\n')}\n</earlier>` : '',
      `<script>\n${some.map(({ say }, i) => `line${from + i + 1}: ${say.replaceAll('*', '')}`).join('\n')}\n</script>`,
      `Describe the picture for each of these ${some.length} lines.`,
    ].filter(Boolean).join('\n\n');
    const answer = await ask({ system: brief.filmed ? `${PAINTER}\n10. "action": ${ACTION.slice(ACTION.indexOf('"action"') + 9)}` : PAINTER, brief: task, shape, signal, tooLong: 'The pictures grew too long to finish. Ask for a shorter video.' });
    world ||= tidyLine(answer.world).replace(/[.,;\s]+$/, '');
    some.forEach(({ say, card }, i) => {
      const { picture, search, move, effect, ...more } = answer[`line${from + i + 1}`], action = 'action' in more ? tidyLine(String(more.action)) : '';
      // The shared look goes into every picture by code: a small model forgets it after the third.
      const scene = tidyLine(picture) || say.replaceAll('*', '');
      out.push({ say, card, picture: world ? `${scene.replace(/[.\s]+$/, '')}. ${world}.` : scene, ...(action ? { action } : {}), search: search.trim() || keywords(tidyLine(picture) || say), move, effect });
    });
  }
  return out;
}

const Wrapped = z.object({ title: z.string().catch(''), look: oneOf(LOOKS).catch('none'), music: oneOf(SCORES).catch('drift'), titles: z.array(z.string()).min(3).max(3), description: z.string().catch(''), tags: z.array(z.string()).min(5).max(8) });
/** Fills what is still missing with the video's own words. */
const mended = (post: Post, script: string[]): Post => {
  const plain = script.map((line) => line.replaceAll('*', '')), titles = [...post.titles];
  for (const line of [plain[0], plain.at(-1)!, ...plain]) if (titles.length < 3 && line && line.length < 70 && !titles.includes(line.replace(/\.$/, ''))) titles.push(line.replace(/\.$/, ''));
  const tags = [...new Set([...post.tags, ...keywords(plain.join(' '), 8).toLowerCase().split(' ')])].filter(Boolean);
  return { titles, description: post.description || plain.slice(0, 2).join(' '), tags: post.tags.length < 5 ? tags.slice(0, 8) : post.tags };
};

export async function smallPost(ask: Ask, script: string, channel: string | undefined, signal: AbortSignal): Promise<Post> {
  const { titles, description, tags } = await ask({
    system: POSTER, brief: `${channel ? `<channel>\n${channel}\n</channel>\n\n` : ''}<script>\n${script}\n</script>`, signal, tooLong: 'The post grew too long to finish. Try again.',
    shape: Wrapped.pick({ title: true, titles: true, description: true, tags: true }),
  });
  const post = tidyPost({ titles, description, tags });
  return postFaults(post).length ? mended(post, script.split(/\n+/).filter(Boolean)) : post;
}

export async function smallStory(ask: Ask, brief: StoryBrief, rules: Rules, signal: AbortSignal, note: Note = () => {}): Promise<Story> {
  // The user's own words are only divided, and dividing is done best by code.
  const own = brief.verbatim && brief.topic.includes('*');
  const said = brief.verbatim
    ? splitScript(brief.topic, rules.most + 2).map((say, i) => ({ say: own || i % 3 ? say : stress(say), card: rules.cards && i % 3 === 0 ? cardFor(say) : null }))
    : await words(ask, brief, rules, signal, note);
  const raw = await pictures(ask, brief, said, rules, signal, note);
  const lines = tidyLines(raw, { ...brief, verbatim: false }, rules)!;
  const script = lines.map(({ say }) => say.replaceAll('*', ''));
  const kit = rules.format?.kit, fixed = { look: kit?.look && kit.look !== 'auto' ? kit.look : null, music: kit?.music && kit.music !== 'auto' ? kit.music : null };
  const list = (items: { id: string; hint: string }[]) => items.map(({ id, hint }) => `${id}: ${hint}`).join('\n');
  const choices = [fixed.look ? '' : `"look" is the colour of the whole video:\n${list(LOOKS)}`, fixed.music ? '' : `"music" is the mood behind the voice:\n${list(SCORES)}`].filter(Boolean).join('\n\n');
  note('Writing the title and the description');
  const ending = await ask({
    system: POSTER, brief: [brief.channel ? `<channel>\n${brief.channel}\n</channel>` : '', `<script>\n${script.join('\n')}\n</script>`, choices].filter(Boolean).join('\n\n'), signal,
    shape: Wrapped, tooLong: 'The post grew too long to finish. Try again.',
  }).catch((error) => {
    // Everything that takes long is done. A plain post is better than starting over.
    if (signal.aborted) throw error;
    return { title: '', look: 'none', music: 'drift', titles: [], description: '', tags: [] };
  });
  return {
    title: tidyLine(ending.title).replace(/[.!]+$/, '') || keywords(script[0], 4) || 'Untitled story', lines,
    look: fixed.look ?? ending.look, music: fixed.music ?? ending.music, post: mended(tidyPost(ending), script),
  };
}
