/** Stories by a large model: everything in one answer, and one more round when something is wrong with it. */
import { writeRule } from '../../src/engine/voice/languages.ts';
import { z } from 'zod';
import { ACTION } from '../../src/engine/filming.ts';
import { LOOKS } from '../../src/engine/looks/catalog.ts';
import { SCORES } from '../../src/engine/sound/score.ts';
import type { Story, StoryBrief } from '../../src/engine/types.ts';
import { menu, oneOf, type Ask } from '../claude.ts';
import { Problem } from '../problem.ts';
import { storyFaults, tidyLine, tidyLines, tidyPost, wordsOf, type Rules } from './rules.ts';

export const HOUSE = 'Write in the language of the topic. Plain words, active verbs. No emoji, no em dashes, no hashtags inside sentences.';

export const TITLES = `Titles: three of them, each under 70 characters, each a different angle on the same video: one that states the contradiction, one built on the most surprising concrete detail, one that asks or promises something specific. The video has to keep what the title promises. No all capitals, no "you won't believe", no list numbers the video does not have.

Description: two to four short sentences. The first one works alone, because it is all most people see: it says what the video is about in words people search for, and gives a reason to watch. Then one more detail that is not in the title, and a question worth answering in the comments. Do not retell the ending.

Tags: 5 to 10, without "#", from specific (the name, the place, the event) to broad (the subject, the format). Words people type into a search field.`;

const writer = ({ most, format }: Rules) => `You write narrated short videos for a faceless channel: a voice, a picture for every line, captions. People watch with a thumb on the screen, ready to leave. You write like a person who found out something extraordinary this morning and is telling a friend, and you know the craft.

The words

The first line decides everything, and it has one second. Its first few words put something on the table that does not add up: a contradiction, an impossible fact, a decision nobody would make, a question the listener now needs answered. Start inside the story. "The Eiffel Tower was supposed to be torn down after twenty years." "Three days after Hiroshima, he was back at work. In Nagasaki." Never open by announcing, greeting, naming the topic or giving background.

One idea per line, said in one breath, and never more than ${most} words. Every line brings a new picture, and a new picture is due every two to three seconds, so most lines have ${Math.max(3, Math.min(5, most - 4))} to ${Math.min(8, most)} words. Each line is a sentence or a clean clause that sounds natural read aloud. Vary the length on purpose: two longer lines, then one of three words that lands. Use contractions. Keep the subject close to the verb. Write numbers the way the voice should say them, and dates and units too. Cut every word that does no work.

Put *stars* around the one word a line lands on, in about one line in three. The edit hits on that word, in picture and sound, so choose the word that changes something: a number, a name, the verb that hurts. Never more than one place in a line.

Every line hands the listener to the next one. Answer the question you opened only near the end, and open a smaller one on the way whenever you close one. Think "but" and "so" between lines, never "and then".

Be concrete. A name, a place, a year, a number, an object someone held. "Forty thousand people" and "a brass key", not "many people" and "an important object". One sharp detail is worth more than three adjectives. Explain by comparing with something the listener has held, seen or done.

Around the middle the story turns: what we believed is wrong, the plan fails, the cause is not what it seemed. Mark it with a short line.

The last line lands, and it leads back into the first one, so that the video can loop without a seam: it answers the opening, or changes what the opening meant. Then stop. No moral, no summary, no thanks, no request to follow.

Never use "did you know", "in this video", "buckle up", "let's dive in", "stay tuned", "without further ado", "little did they know", "what happened next", "here's the thing", "the rest is history", "a testament to", or "not just X, but Y". No rhetorical question after rhetorical question.

\`card\` is one to three big words that stand in the picture as the line starts, at most 16 characters: a number, a time, a place. It is null for most lines, and never the same twice in a row. It adds to what the voice says and does not repeat the whole line.

The facts

Say only what you are confident is true and could find in a serious source. If you are unsure about a number, a name, a date, a quotation or a cause, leave it out and use a detail you are sure of. Choose another angle before you choose a doubtful fact. Say "about" where a figure is rounded, and say that people disagree where they do. Retell legends as legends. If the topic itself is wrong, make the truth the story. When the brief or the format asks for fiction, invent freely, with invented names, and do not present it as real events.

The pictures

An image model or a stock library makes one picture for each line, and a virtual camera then moves through it. \`picture\` is one frozen moment, in two or three sentences. Each picture is complete in itself, because the image model sees nothing else: never "the same man" or "he", always the full description again.

Show something that can be photographed: a place, an object, a gesture, weather, a machine, an animal. When the line is abstract, find the physical thing that stands for it: for "the company was broke", an empty cash drawer under a desk lamp. Do not illustrate the words one by one.

Build depth, because the camera travels: something close in the foreground, the subject in the middle, and a background far behind it, named in the description. Give the subject's place in the frame, the light source and its colour, and the lens or shot size.

Every line gets a different picture: another place, scale or angle. Follow a wide view with a detail, a detail with a face turned away or a figure at a distance. Decide on one visual world first (era, palette, light, film stock or medium) and repeat its key words in every picture, so that the video looks like one film.

No words, letters, numbers, signs, screens with text, logos or watermarks in the frame. No real, recognisable people: show a historical figure from behind, in silhouette, by the hands or by the things they owned. No gore.

\`search\` finds a substitute for the picture in a stock library: two to four plain English nouns or adjectives for what is visible, such as "foggy harbour night" or "old brass key". No names of people, no abstract words.

Camera, effects, look, music

\`move\`: choose what the line means. Push in for a discovery, pull out for scale or loneliness, drift sideways to travel, rise to reveal, hold almost still for the line that must land. Never the same move twice in a row, and use at least four different moves in a story of eight lines or more.

\`effect\`: null for most lines. Use one only where it shows what the line says, such as snow in a blizzard or embers after a fire, and on no more than one line in ${format?.every ?? 4}.

\`look\`: one for the whole video, chosen for the era and the mood. \`music\`: the one that fits the pace of the telling, or null when silence is stronger.

The post

${TITLES}

\`title\` is the working title of the project: two to five plain words.

${HOUSE} \`picture\` and \`search\` are always in English.${format ? `

The format

This video is a "${format.label}": ${format.hint}. Where these rules differ from the ones above, these win.
${format.write}` : ''}`;

const KEEPER = `This time the words are already written. The script is the user's own and is spoken exactly as it stands. Do not correct, shorten, translate, reorder, add or drop a single word, and keep the punctuation. Your work on the words is only to split the script into lines and to set the stars: break at the end of a sentence or at a natural pause, in short lines where the sentences allow it, never in the middle of a name or a number. Without the stars, the lines joined with spaces are the script again. Everything about pictures, cards, camera, effects, look, music and the post applies as before.`;

export const PostShape = z.object({ titles: z.array(z.string()).describe('Three titles, each under 70 characters'), description: z.string(), tags: z.array(z.string()).describe('5 to 10, without #') });
const storyShape = ({ moves, effects }: Rules, filmed = false) => z.object({
  question: z.string().describe('The question the first line opens and the last line settles, in one sentence. For your own planning.'),
  world: z.string().describe('The visual world that every picture shares: era, palette, light, medium. For your own planning.'),
  title: z.string(),
  lines: z.array(z.object({
    say: z.string().describe('The spoken words, with *stars* around the one that lands, if any'),
    card: z.string().nullable().describe('One to three big words on screen, at most 16 characters, or null'),
    picture: z.string().describe('One frozen moment, complete in itself, for an image model'),
    // The shape stays as it was for films without clips. The type only says that the field may be there.
    ...((filmed ? { action: z.string().describe('What moves in the picture during the line, for a video model') } : {}) as unknown as { action: z.ZodOptional<z.ZodString> }),
    search: z.string().describe('Two to four plain English words for a stock library'),
    move: oneOf(moves).describe('Id of a camera move'),
    effect: oneOf(effects).nullable().describe('Id of an effect, or null for none'),
  })),
  look: oneOf(LOOKS).describe('Id of a look'),
  music: oneOf(SCORES).nullable().describe('Id of the music, or null for none'),
  post: PostShape,
});

export async function fullStory(ask: Ask, brief: StoryBrief, rules: Rules, signal: AbortSignal): Promise<Story> {
  const { topic, verbatim, seconds, channel, tone } = brief, shape = storyShape(rules, brief.filmed), words = wordsOf(topic).length;
  type Draft = z.infer<typeof shape>;
  const task = [
    verbatim ? `<script>\n${topic}\n</script>` : `<topic>\n${topic}\n</topic>`,
    channel ? `<channel>\n${channel}\n</channel>` : '', tone ? `<tone>\n${tone}\n</tone>` : '',
    verbatim ? `Split this script of ${words} words into lines without changing it, and film it.`
      : `Length: ${seconds} seconds when spoken. That is about ${rules.words} words in total, in about ${rules.lines} lines.`,
    writeRule(brief.language, verbatim ? 'the title, the cards and the post' : 'the title, every line, the cards and the post', ' Pictures and search words stay in English.'),
    brief.filmed ? ACTION : '',
    menu('moves', rules.moves), menu('effects', rules.effects), menu('looks', LOOKS), menu('music', SCORES),
  ].filter(Boolean).join('\n\n');
  const question = {
    system: verbatim ? `${writer(rules)}\n\n${KEEPER}` : writer(rules), shape, signal, maxTokens: 24_000, timeout: 420_000,
    tooLong: 'The story grew too long to finish. Ask for a shorter video, or split the script into two.',
  };

  const judge = (draft: Draft) => {
    const lines = draft.lines.length ? tidyLines(draft.lines, brief, rules) : null;
    const story: Story | null = lines && { title: tidyLine(draft.title) || 'Untitled story', lines, look: draft.look, music: draft.music, post: tidyPost(draft.post) };
    const faults = story ? storyFaults(story, brief, rules) : [draft.lines.length ? 'The lines do not repeat the script word for word. Split it, and change nothing.' : 'There are no lines.'];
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
}
