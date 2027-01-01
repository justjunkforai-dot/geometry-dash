/** The story writer: a topic becomes a narrated short with a picture for every line, and a post to publish it with. */
import { z } from 'zod';
import { EFFECTS } from '../src/engine/effects/catalog.ts';
import { LOOKS } from '../src/engine/looks/catalog.ts';
import { MOVES } from '../src/engine/moves/catalog.ts';
import { SCORES } from '../src/engine/sound/score.ts';
import type { Idea, Post, Story, StoryBrief, StoryLine } from '../src/engine/types.ts';
import { clean, menu, oneOf, type Claude } from './claude.ts';
import { Problem } from './problem.ts';

const WORDS_A_SECOND = 2.5;
/** About four minutes. Longer answers stop fitting into one reply. */
const MAX_SCRIPT = 600;
const CAMERA = MOVES.filter((move) => move.pose);

const channel = z.string().trim().max(1000, 'Describe the channel in under 1000 characters.').optional();
export const StoryBody = z.object({
  topic: z.string('Write what the video is about first.').trim().min(1, 'Write what the video is about first.').max(8000, 'Shorten the text to under 8000 characters.'),
  verbatim: z.boolean().optional(),
  seconds: z.number().min(5, 'A story needs at least 5 seconds.').max(240, 'A story can run up to 240 seconds.'),
  channel, tone: z.string().trim().max(300, 'Describe the tone in under 300 characters.').optional(),
}) satisfies z.ZodType<StoryBrief>;
export const IdeasBody = z.object({
  channel: z.string('Describe the channel first.').trim().min(1, 'Describe the channel first.').max(1000, 'Describe the channel in under 1000 characters.'),
  count: z.number().int().min(1).max(20, 'Ask for up to 20 ideas at a time.').default(8),
  avoid: z.array(z.string().max(300)).max(300).default([]),
});
export const PostBody = z.object({ script: z.string('There is no script yet.').trim().min(1, 'There is no script yet.').max(12_000, 'Shorten the script to under 12000 characters.'), channel });

const HOUSE = 'Write in the language of the topic. Plain words, active verbs. No emoji, no em dashes, no hashtags inside sentences.';

const TITLES = `Titles: three of them, each under 70 characters, each a different angle on the same video: one that states the contradiction, one built on the most surprising concrete detail, one that asks or promises something specific. The video has to keep what the title promises. No all capitals, no "you won't believe", no list numbers the video does not have.

Description: two to four short sentences. The first one works alone, because it is all most people see: it says what the video is about in words people search for, and gives a reason to watch. Then one more detail that is not in the title, and a question worth answering in the comments. Do not retell the ending.

Tags: 5 to 10, without "#", from specific (the name, the place, the event) to broad (the subject, the format). Words people type into a search field.`;

const WRITER = `You write narrated short videos for a faceless channel: a voice, a picture for every line, captions. People watch with a thumb on the screen, ready to leave. You write like a person who found out something extraordinary this morning and is telling a friend, and you know the craft.

The words

The first line decides everything. In its first five words or so, which is two seconds of speech, it puts something on the table that does not add up: a contradiction, an impossible fact, a decision nobody would make, a question the listener now needs answered. Start inside the story. "The Eiffel Tower was supposed to be torn down after twenty years." "Three days after Hiroshima, he was back at work. In Nagasaki." Never open by announcing, greeting, naming the topic or giving background.

One idea per line, 6 to 16 words, said in one breath. Each line is a sentence or a clean clause that sounds natural read aloud. Vary the length on purpose: two longer lines, then a short one that lands. Use contractions. Keep the subject close to the verb. Write numbers the way the voice should say them, and dates and units too. Cut every word that does no work.

Every line hands the listener to the next one. Answer the question you opened only near the end, and open a smaller one on the way whenever you close one. Think "but" and "so" between lines, never "and then".

Be concrete. A name, a place, a year, a number, an object someone held. "Forty thousand people" and "a brass key", not "many people" and "an important object". One sharp detail is worth more than three adjectives. Explain by comparing with something the listener has held, seen or done.

Around the middle the story turns: what we believed is wrong, the plan fails, the cause is not what it seemed. Mark it with a short line.

The last line lands. It answers the opening, changes what the opening meant, or runs back into the first line so that the video can loop. Then stop. No moral, no summary, no thanks, no request to follow.

Never use "did you know", "in this video", "buckle up", "let's dive in", "stay tuned", "without further ado", "little did they know", "what happened next", "here's the thing", "the rest is history", "a testament to", or "not just X, but Y". No rhetorical question after rhetorical question.

The facts

Say only what you are confident is true and could find in a serious source. If you are unsure about a number, a name, a date, a quotation or a cause, leave it out and use a detail you are sure of. Choose another angle before you choose a doubtful fact. Say "about" where a figure is rounded, and say that people disagree where they do. Retell legends as legends. If the topic itself is wrong, make the truth the story. When the brief asks for fiction, invent freely and do not present it as real events.

The pictures

An image model or a stock library makes one picture for each line, and a virtual camera then moves through it. \`picture\` is one frozen moment, in two or three sentences. Each picture is complete in itself, because the image model sees nothing else: never "the same man" or "he", always the full description again.

Show something that can be photographed: a place, an object, a gesture, weather, a machine, an animal. When the line is abstract, find the physical thing that stands for it: for "the company was broke", an empty cash drawer under a desk lamp. Do not illustrate the words one by one.

Build depth, because the camera travels: something close in the foreground, the subject in the middle, and a background far behind it, named in the description. Give the subject's place in the frame, the light source and its colour, and the lens or shot size.

Every line gets a different picture: another place, scale or angle. Follow a wide view with a detail, a detail with a face turned away or a figure at a distance. Decide on one visual world first (era, palette, light, film stock or medium) and repeat its key words in every picture, so that the video looks like one film.

No words, letters, numbers, signs, screens with text, logos or watermarks in the frame. No real, recognisable people: show a historical figure from behind, in silhouette, by the hands or by the things they owned. No gore.

\`search\` finds a substitute for the picture in a stock library: two to four plain English nouns or adjectives for what is visible, such as "foggy harbour night" or "old brass key". No names of people, no abstract words.

Camera, effects, look, music

\`move\`: choose what the line means. Push in for a discovery, pull out for scale or loneliness, drift sideways to travel, rise to reveal, hold almost still for the line that must land. Calm moves carry a story, so keep the violent ones for one or two moments. Never the same move twice in a row, and use at least four different moves in a story of eight lines or more.

\`effect\`: null for most lines. Use one only where it shows what the line says, such as snow in a blizzard or embers after a fire, and on no more than one line in four.

\`look\`: one for the whole video, chosen for the era and the mood. \`music\`: the one that fits the pace of the telling, or null when silence is stronger.

The post

${TITLES}

\`title\` is the working title of the project: two to five plain words.

${HOUSE} \`picture\` and \`search\` are always in English.`;

const KEEPER = `This time the words are already written. The script is the user's own and is spoken exactly as it stands. Do not correct, shorten, translate, reorder, add or drop a single word, and keep the punctuation. Your work on the words is only to split the script into lines: break at the end of a sentence or at a natural pause, 6 to 16 words a line where the sentences allow it, never in the middle of a name or a number. The lines joined with spaces are the script again. Everything about pictures, camera, effects, look, music and the post applies as before.`;

const IDEAS = `You plan a faceless short-video channel. You find subjects that make a stranger stop, and that a one-minute narrated video can really tell.

A good idea is one specific thing and not a category: "The clock that Paris forgot for forty years", not "Amazing facts about clocks". It has a contradiction, a mystery or a decision at its centre, a beginning and an end, and things to look at. It fits the channel, and it is true: use only events, people and facts you are confident about, and leave out anything doubtful.

Spread the ideas out: different periods, places, scales and feelings. Put the strongest first. Do not repeat or rephrase anything from the list of ideas to avoid.

\`title\`: under 70 characters, what the video would be called. \`hook\`: the first spoken line, 6 to 16 words. Its first five words already hold something that does not add up. No "did you know", no "in this video", no "imagine".

${HOUSE}`;

const POSTER = `You write the title, description and tags for a narrated short video on a faceless channel. You get the finished script.

${TITLES}

Claim nothing that the script does not say. ${HOUSE}`;

const NOT_ALLOWED = /did you know|in this video|buckle up|let['\u2019]s dive|dive in(?:to)? (?:the|this)|stay tuned|without further ado|like and subscribe|smash that/i;
const emojiless = (text: string) => text.replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\u200d\ufe0f\u20e3]/gu, (mark) => (/[\u00a9\u00ae\u2122]/.test(mark) ? mark : ''));
const tidyLine = (text: string) => clean(emojiless(text)).replace(/\s+([,.;:!?])/g, '$1').replace(/,\s*,/g, ',').replace(/^[,\s]+/, '');
const wordsOf = (text: string) => text.trim().split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
/** What a word is once capitals, accents in other encodings and punctuation are set aside. */
const bare = (word: string) => word.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/**
 * Puts the user's own words back into the lines. Returns null when the lines say something else, so that cutting the script at their
 * ends would leave pictures next to the wrong words.
 */
export function ownWords(script: string, lines: string[]): string[] | null {
  // A dash or a quote that stands alone belongs to the word before it.
  const own: string[] = [];
  let lead = '';
  for (const token of script.trim().split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) { own.push(lead + token); lead = ''; } else if (own.length) own[own.length - 1] += ` ${token}`; else lead += `${token} `;
  }
  const said = lines.flatMap((line, at) => wordsOf(line).map((word) => ({ word: bare(word), at })));
  const mine = own.map(bare), rows = mine.length + 1, columns = said.length + 1;
  if (!mine.length || !said.length || columns > rows * 2) return null;

  // The longest run of words both have in common, in order, tells which line each of the user's words went to.
  const common = new Uint16Array(rows * columns);
  for (let i = mine.length - 1; i >= 0; i--) for (let j = said.length - 1; j >= 0; j--) {
    common[i * columns + j] = mine[i] === said[j].word ? common[(i + 1) * columns + j + 1] + 1 : Math.max(common[(i + 1) * columns + j], common[i * columns + j + 1]);
  }
  if (common[0] < 0.9 * Math.max(mine.length, said.length)) return null;
  const parts: string[][] = lines.map(() => []);
  let line = 0;
  for (let i = 0, j = 0; i < mine.length; i++) {
    while (j < said.length && mine[i] !== said[j].word && common[i * columns + j + 1] >= common[(i + 1) * columns + j]) j++;
    if (j < said.length && mine[i] === said[j].word) line = said[j++].at;
    parts[line].push(own[i]);
  }
  return parts.map((words) => words.join(' '));
}

const PostShape = z.object({ titles: z.array(z.string()).describe('Three titles, each under 70 characters'), description: z.string(), tags: z.array(z.string()).describe('5 to 10, without #') });
const StoryShape = z.object({
  question: z.string().describe('The question the first line opens and the last line settles, in one sentence. For your own planning.'),
  world: z.string().describe('The visual world that every picture shares: era, palette, light, medium. For your own planning.'),
  title: z.string(),
  lines: z.array(z.object({
    say: z.string().describe('The spoken words'),
    picture: z.string().describe('One frozen moment, complete in itself, for an image model'),
    search: z.string().describe('Two to four plain English words for a stock library'),
    move: oneOf(CAMERA).describe('Id of a camera move'),
    effect: oneOf(EFFECTS).nullable().describe('Id of an effect, or null for none'),
  })),
  look: oneOf(LOOKS).describe('Id of a look'),
  music: oneOf(SCORES).nullable().describe('Id of the music, or null for none'),
  post: PostShape,
});
type Draft = z.infer<typeof StoryShape>;

const CHOICES = [menu('moves', CAMERA), menu('effects', EFFECTS), menu('looks', LOOKS), menu('music', SCORES)].join('\n\n');
const WORDS = {
  noKey: 'Writing stories needs a Claude API key. Add one in Settings, or write the lines yourself.',
  tooLong: 'The story grew too long to finish. Ask for a shorter video, or split the script into two.',
};

function tidyPost({ titles, description, tags }: Post): Post {
  const seen = new Set<string>();
  return {
    titles: titles.map(tidyLine).filter((title) => title && title.length < 70).slice(0, 3),
    description: emojiless(description).split(/\n+/).map(clean).filter(Boolean).join('\n\n'),
    tags: tags.map((tag) => clean(emojiless(tag)).replace(/^#+|[,#]/g, '').trim()).filter((tag) => tag && !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase())).slice(0, 10),
  };
}
function postFaults(post: Post): string[] {
  return [
    post.titles.length < 3 ? 'Three titles are needed, each under 70 characters.' : '',
    post.tags.length < 5 ? 'Between 5 and 10 different tags are needed.' : '',
    post.description ? '' : 'The description is empty.',
  ].filter(Boolean);
}

/** The rules a line of code can enforce without spoiling the writing. */
function tidyStory(draft: Draft, brief: StoryBrief): Story | null {
  const say = brief.verbatim ? ownWords(brief.topic, draft.lines.map((line) => line.say)) : draft.lines.map((line) => tidyLine(line.say));
  if (!say) return null;
  const lines = draft.lines.map((line, i): StoryLine => ({
    say: say[i], picture: tidyLine(line.picture), search: wordsOf(line.search.replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, ' ')).slice(0, 4).join(' ').toLowerCase(), move: line.move, effect: line.effect,
  })).filter((line) => line.say);
  let effects = Math.max(1, Math.round(lines.length / 4));
  for (const line of lines) if (line.effect && effects-- <= 0) line.effect = null;
  return { title: tidyLine(draft.title) || 'Untitled story', lines, look: draft.look, music: draft.music, post: tidyPost(draft.post) };
}

/** What only a rewrite can fix, in sentences that Claude can act on. */
function faultsIn({ lines, post }: Story, { verbatim, seconds }: StoryBrief): string[] {
  const faults: string[] = [], lengths = lines.map((line) => wordsOf(line.say).length);
  if (!verbatim) {
    const total = lengths.reduce((a, b) => a + b, 0), target = Math.round(seconds * WORDS_A_SECOND);
    if (Math.abs(total - target) > target * 0.25) faults.push(`The script has ${total} words. It needs about ${target} for ${seconds} seconds.`);
    lines.forEach(({ say }, i) => {
      const phrase = NOT_ALLOWED.exec(say)?.[0];
      if (phrase) faults.push(`Line ${i + 1} uses the worn phrase "${phrase}".`);
      if (lengths[i] > 18) faults.push(`Line ${i + 1} has ${lengths[i]} words. Keep it to 16, or split it.`);
    });
    const short = lengths.filter((length) => length < 6).length;
    if (short > Math.max(1, lines.length / 4)) faults.push(`${short} lines are shorter than 6 words. Join them or say more.`);
  }
  const seen = new Map<string, number>();
  lines.forEach(({ picture, search }, i) => {
    const same = seen.get(picture.toLowerCase());
    if (same !== undefined) faults.push(`Lines ${same + 1} and ${i + 1} have the same picture.`);
    seen.set(picture.toLowerCase(), i);
    if (wordsOf(picture).length < 10) faults.push(`The picture of line ${i + 1} is too thin: add foreground, subject, background and light.`);
    if (!search) faults.push(`Line ${i + 1} has no search words.`);
  });
  const repeats = lines.filter((line, i) => i > 0 && line.move === lines[i - 1].move).length;
  if (repeats > lines.length / 8) faults.push('Neighbouring lines use the same camera move. Vary them.');
  return [...faults, ...postFaults(post)];
}

export function createWriter(ask: Claude) {
  return {
    async story(brief: StoryBrief, signal: AbortSignal): Promise<Story> {
      const { topic, verbatim, seconds, channel, tone } = brief, script = wordsOf(topic).length;
      if (verbatim && script > MAX_SCRIPT) throw new Problem(400, `This script has ${script} words. Keep one video to ${MAX_SCRIPT} words, which is about four minutes, or split it in two.`);
      const task = [
        verbatim ? `<script>\n${topic}\n</script>` : `<topic>\n${topic}\n</topic>`,
        channel ? `<channel>\n${channel}\n</channel>` : '', tone ? `<tone>\n${tone}\n</tone>` : '',
        verbatim ? `Split this script of ${script} words into lines without changing it, and film it.`
          : `Length: ${seconds} seconds when spoken. That is about ${Math.round(seconds * WORDS_A_SECOND)} words in total, in about ${Math.max(1, Math.round((seconds * WORDS_A_SECOND) / 11))} lines.`,
        CHOICES,
      ].filter(Boolean).join('\n\n');
      const question = { ...WORDS, system: verbatim ? `${WRITER}\n\n${KEEPER}` : WRITER, shape: StoryShape, signal, maxTokens: 24_000, timeout: 420_000 };

      const judge = (draft: Draft) => {
        const story = draft.lines.length ? tidyStory(draft, brief) : null;
        const faults = story ? faultsIn(story, brief) : [draft.lines.length ? 'The lines do not repeat the script word for word. Split it, and change nothing.' : 'There are no lines.'];
        return { draft, story, faults };
      };
      const first = judge(await ask({ ...question, brief: task }));
      if (first.story && !first.faults.length) return first.story;

      const again = `${task}\n\n<draft>\n${JSON.stringify(first.draft)}\n</draft>\n\nThis is your draft. Return the complete story again with these problems fixed, and keep everything that already works:\n${first.faults.slice(0, 20).map((fault) => `- ${fault}`).join('\n')}`;
      const second = await ask({ ...question, brief: again }).then(judge, (error) => {
        // A usable draft is better than an error about its second round.
        if (first.story && !signal.aborted) return null;
        throw error;
      });
      const best = second?.story && (!first.story || second.faults.length <= first.faults.length) ? second.story : first.story;
      if (!best) throw new Problem(502, verbatim ? 'Claude changed the words of your script, twice. Try again, or split the script into lines yourself.' : 'Claude returned a story without lines. Describe the topic in a little more detail and try again.');
      return best;
    },

    async ideas({ channel, count, avoid }: z.infer<typeof IdeasBody>, signal: AbortSignal): Promise<{ ideas: Idea[] }> {
      const brief = [
        `<channel>\n${channel}\n</channel>`, avoid.length ? `<avoid>\n${avoid.map((title) => `- ${clean(title)}`).join('\n')}\n</avoid>` : '',
        `Give ${count} ${count === 1 ? 'idea' : 'ideas'}.`,
      ].filter(Boolean).join('\n\n');
      const key = (title: string) => wordsOf(title).map(bare).join(' '), seen = new Set(avoid.map(key));
      const { ideas } = await ask({ ...WORDS, system: IDEAS, brief, shape: z.object({ ideas: z.array(z.object({ title: z.string(), hook: z.string() })) }), signal });
      const fresh = ideas.map(({ title, hook }) => ({ title: tidyLine(title), hook: tidyLine(hook) })).filter(({ title, hook }) => title && hook && !seen.has(key(title)) && seen.add(key(title))).slice(0, count);
      if (!fresh.length) throw new Problem(502, 'Claude found no new ideas. Describe the channel in more detail, or try again.');
      return { ideas: fresh };
    },

    async post({ script, channel }: z.infer<typeof PostBody>, signal: AbortSignal): Promise<Post> {
      const brief = [channel ? `<channel>\n${channel}\n</channel>` : '', `<script>\n${script}\n</script>`].filter(Boolean).join('\n\n');
      const question = { ...WORDS, system: POSTER, shape: PostShape, signal };
      const first = tidyPost(await ask({ ...question, brief })), faults = postFaults(first);
      if (!faults.length) return first;
      const second = tidyPost(await ask({ ...question, brief: `${brief}\n\n${faults.join(' ')}` }));
      return postFaults(second).length <= faults.length ? second : first;
    },
  };
}
