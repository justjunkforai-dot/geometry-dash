/** The story writer: a topic becomes a narrated short with a picture for every line, and a post to publish it with. */
import { writeRule } from '../src/engine/voice/languages.ts';
import { z } from 'zod';
import { formatById } from '../src/engine/formats.ts';
import { hooksPrompt, readHooks } from '../src/engine/story.ts';
import type { Hook, Idea, Post, Story, StoryBrief } from '../src/engine/types.ts';
import { clean } from './claude.ts';
import { Problem } from './problem.ts';
import { fullStory, HOUSE, PostShape, TITLES } from './story/full.ts';
import { bare, oneStar, postFaults, rulesFor, tidyLine, tidyPost, wordsOf } from './story/rules.ts';
import { smallPost, smallStory } from './story/small.ts';
import type { PickWriter } from './writers.ts';

export { ownWords } from './story/rules.ts';

/** About four minutes. Longer answers stop fitting into one reply. */
const MAX_SCRIPT = 600;

const channel = z.string().trim().max(1000, 'Describe the channel in under 1000 characters.').optional();
const language = z.enum(['en', 'hi', 'es', 'fr', 'it', 'pt']).optional();
const format = z.string().trim().max(40).nullish().transform((id) => id || undefined);
export const StoryBody = z.object({
  topic: z.string('Write what the video is about first.').trim().min(1, 'Write what the video is about first.').max(8000, 'Shorten the text to under 8000 characters.'),
  verbatim: z.boolean().optional(), filmed: z.boolean().optional(),
  seconds: z.number().min(5, 'A story needs at least 5 seconds.').max(240, 'A story can run up to 240 seconds.'),
  channel, tone: z.string().trim().max(300, 'Describe the tone in under 300 characters.').optional(), format, language,
}) satisfies z.ZodType<StoryBrief>;
export const IdeasBody = z.object({
  channel: z.string('Describe the channel first.').trim().min(1, 'Describe the channel first.').max(1000, 'Describe the channel in under 1000 characters.'),
  count: z.number().int().min(1).max(20, 'Ask for up to 20 ideas at a time.').default(8),
  avoid: z.array(z.string().max(300)).max(300).default([]), format, language,
});
export const PostBody = z.object({ script: z.string('There is no script yet.').trim().min(1, 'There is no script yet.').max(12_000, 'Shorten the script to under 12000 characters.'), channel });

export const HooksBody = z.object({ lines: z.array(z.string().trim().min(1).max(600)).min(1, 'There is no script yet.').max(120), count: z.number().int().min(1).max(6).default(3), format });

const IDEAS = `You plan a faceless short-video channel. You find subjects that make a stranger stop, and that a one-minute narrated video can really tell.

A good idea is one specific thing and not a category: "The clock that Paris forgot for forty years", not "Amazing facts about clocks". It has a contradiction, a mystery or a decision at its centre, a beginning and an end, and things to look at. It fits the channel, and it is true: use only events, people and facts you are confident about, and leave out anything doubtful. Only a format that asks for invented stories lifts that rule.

Spread the ideas out: different periods, places, scales and feelings. Put the strongest first. Do not repeat or rephrase anything from the list of ideas to avoid.

\`title\`: under 70 characters, what the video would be called. \`hook\`: the first spoken line, 4 to 12 words. Its first five words already hold something that does not add up. No "did you know", no "in this video", no "imagine".

${HOUSE}`;

const SMALL_IDEAS = `You find subjects for short narrated videos. Each idea is one specific thing that a stranger would stop for: one event, one person, one animal, one object, one place. Never a category such as "amazing facts about space".

"title": under 60 characters, says the strange thing plainly. "hook": the first spoken line, 4 to 12 words, and it already holds the contradiction. All ideas differ from each other. Only things you are sure are true, unless the format asks for invented stories. Plain words. No emoji, no dashes, never "did you know".

Good: title "The clock Paris forgot for forty years", hook "For forty years, nobody noticed the clock had stopped."
Bad: title "The secret world of clocks", hook "Clocks are full of secrets."`;

const POSTER = `You write the title, description and tags for a narrated short video on a faceless channel. You get the finished script.

${TITLES}

Claim nothing that the script does not say. ${HOUSE}`;

const TOO_LONG = 'The answer grew too long to finish. Ask for less at once, and try again.';

/** `note` hears what a slow writer is doing right now, in words for the person who waits. */
export function createWriter(pick: PickWriter, note: (text: string) => void = () => {}) {
  return {
    async story(brief: StoryBrief, signal: AbortSignal): Promise<Story> {
      const script = wordsOf(brief.topic).length, rules = rulesFor(brief);
      if (brief.verbatim && script > MAX_SCRIPT) throw new Problem(400, `This script has ${script} words. Keep one video to ${MAX_SCRIPT} words, which is about four minutes, or split it in two.`);
      const { ask, small } = await pick();
      return small ? smallStory(ask, brief, rules, signal, note) : fullStory(ask, brief, rules, signal);
    },

    async ideas({ channel, count, avoid, format: id, language }: z.infer<typeof IdeasBody>, signal: AbortSignal): Promise<{ ideas: Idea[] }> {
      const format = id ? formatById.get(id) : undefined;
      if (id && !format) throw new Problem(400, `There is no kind of video called "${id}".`);
      const { ask, small } = await pick();
      const known = (small ? avoid.slice(-40) : avoid).map((title) => `- ${clean(title)}`).join('\n');
      const brief = [
        `<channel>\n${channel}\n</channel>`, known ? `<avoid>\n${known}\n</avoid>` : '',
        format ? `<format>\nAll ideas are for videos of the kind "${format.label}": ${format.hint}. The tone, in examples that must not be used themselves:\n${format.ideas.map((idea) => `- ${idea}`).join('\n')}\nHow such a video is written: ${format.write}\n</format>` : '',
        `Give ${count} ${count === 1 ? 'idea' : 'ideas'}.`, writeRule(language, 'every title and hook'),
      ].filter(Boolean).join('\n\n');
      const key = (title: string) => wordsOf(title).map(bare).join(' '), seen = new Set([...avoid, ...(format?.ideas ?? [])].map(key));
      const list = z.array(z.object({ title: z.string(), hook: z.string() }));
      // A small model stops early, or never, unless the form says how many.
      const { ideas } = await ask({ tooLong: TOO_LONG, system: small ? SMALL_IDEAS : IDEAS, brief, shape: z.object({ ideas: small ? list.min(count).max(count + 2) : list }), signal });
      const fresh = ideas.map(({ title, hook }) => ({ title: tidyLine(title).replaceAll('*', ''), hook: oneStar(tidyLine(hook)) })).filter(({ title, hook }) => title && hook && !seen.has(key(title)) && seen.add(key(title))).slice(0, count);
      if (!fresh.length) throw new Problem(502, 'No new ideas came back. Describe the channel in more detail, or try again.');
      return { ideas: fresh };
    },

    /** Other first lines for a finished script. */
    async hooks({ lines, count, format: id }: z.infer<typeof HooksBody>, signal: AbortSignal): Promise<{ hooks: Hook[] }> {
      const { ask } = await pick(), said = lines.map((line) => line.replaceAll('*', '')), shape = z.object({ hooks: z.array(z.object({ say: z.string(), card: z.string().nullable().catch(null) })).min(1).max(count) });
      const first = said[0].toLowerCase(), { hooks } = await ask({ system: `You write the first lines of short videos. ${HOUSE}`, brief: hooksPrompt(said, count, id), shape, signal, tooLong: TOO_LONG });
      const fresh = readHooks(hooks).filter(({ say }) => say.replaceAll('*', '').toLowerCase() !== first);
      if (!fresh.length) throw new Problem(502, 'No new openings came back. Try again.');
      return { hooks: fresh.slice(0, count) };
    },

    async post({ script, channel }: z.infer<typeof PostBody>, signal: AbortSignal): Promise<Post> {
      const { ask, small } = await pick(), said = script.replaceAll('*', '');
      if (small) return smallPost(ask, said, channel, signal);
      const brief = [channel ? `<channel>\n${channel}\n</channel>` : '', `<script>\n${said}\n</script>`].filter(Boolean).join('\n\n');
      const question = { tooLong: TOO_LONG, system: POSTER, shape: PostShape, signal };
      const first = tidyPost(await ask({ ...question, brief })), faults = postFaults(first);
      if (!faults.length) return first;
      const second = tidyPost(await ask({ ...question, brief: `${brief}\n\n${faults.join(' ')}` }));
      return postFaults(second).length <= faults.length ? second : first;
    },
  };
}
