/** The Director: Claude turns an idea into a shot list the studio can film, or a rough note into a strong prompt. */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Plan, Task } from '../src/engine/types.ts';
import { TASKS } from './fal/catalogue.ts';
import { Problem } from './problem.ts';

const MODEL = 'claude-opus-5-6';

const Choice = z.object({ id: z.string().min(1).max(60), label: z.string().max(80).default(''), hint: z.string().max(300).default('') });
const idea = z.string().trim().min(1, 'Describe the idea first.').max(8000, 'Shorten the idea to under 8000 characters.');

export const PlanBody = z.object({
  idea,
  count: z.number().int().min(1).max(12, 'A plan can have up to 12 shots.').optional(),
  seconds: z.number().min(1).max(180, 'A plan can run up to 180 seconds.').optional(),
  aspect: z.string().max(20).optional(),
  moves: z.array(Choice).min(1).max(200), effects: z.array(Choice).max(200).default([]), looks: z.array(Choice).min(1).max(200),
});
export const PromptBody = z.object({ idea, task: z.enum(TASKS), move: z.string().max(300).optional() });

const DIRECTOR = `You are a working director of commercials and short films. You plan short-form video that is shot one still at a time: for every shot an image model makes the frame, then a camera move and an optional effect bring it to life, or a video model animates it from your description of the action.

What makes your plans good:

Story. Find the one idea worth watching and build everything around it. Open on an image that makes someone stop scrolling. Every later shot adds something new: a closer look, a turn, a reveal, a consequence. Finish on the image people will remember. A single shot can be a whole film if it changes while we watch.

Variety with purpose. Neighbouring shots differ in size, angle or subject, the way an editor would want them: wide, then detail, then face. Never the same framing twice in a row.

Continuity. The image model has no memory: it sees one \`picture\` and nothing else. Decide the cast, wardrobe, location, time of day, light and palette once, then repeat those exact details in every picture where they appear. Write "a woman in her sixties with cropped silver hair and a mustard raincoat" each time, never "the same woman", "she" or "the raincoat from before".

\`picture\` is one frozen moment, written for an image model, in two to four sentences. Say who or what is in frame and exactly what they look like, where they are in the frame, the setting with two or three real, specific details, where the light comes from and its colour, and the lens or shot size. Concrete nouns, visible facts. Leave clear depth between foreground, subject and background, because the camera will move through the space. No camera movement here, no mood words that cannot be seen, no written words, logos or watermarks in the picture unless the idea needs them.

\`action\` is what happens in those seconds, in one or two sentences for a video model: one main movement that a body, an object, water, cloth or light can physically complete in that time, plus at most one small secondary movement. Name the camera move in plain words if it matters. No cuts, no changes of place, no lists of events.

Camera. Pick each move for what it means: pushing in for a decision or a realisation, pulling out for loneliness or scale, an arc for presence and beauty, a whip or crash for energy, stillness when the frame is strong enough. Do not use a move twice in a row unless repetition is the point. Most shots need no effect. Use one only where the story earns it. Keep to one look, or two if the story crosses between worlds.

Time. Shots usually run 2 to 6 seconds: quick for energy, longer to let something land. Together they come close to the requested length.

Titles are two to four plain words, like slates on set. The logline is one sentence that would make a producer say yes. Use the language of the idea for the title, the logline and shot titles, and English for \`picture\` and \`action\`, which the models understand best. Keep real people's names and brands only when the idea names them. Write without emoji and without em dashes.`;

const PROMPTER = `You write prompts for image and video models, the way a cinematographer briefs a crew: exact, visual and short enough to act on. You receive a rough idea and the kind of model it is for. Return one finished prompt and nothing else.

Keep everything the person asked for, including names, quoted words and numbers, and keep their intention when it is unusual. Add only what the model needs and they left open. Choose one clear picture instead of listing alternatives.

text-to-image: one frozen moment in 40 to 90 words. Subject and what makes it particular, where it sits in the frame, setting with a few specific details, light source and colour, lens or shot size, material and texture.
image-to-image: an instruction, in 15 to 60 words. Say what changes, and name what must stay the same: face, pose, framing, light. Do not describe the whole picture again.
text-to-video: 50 to 110 words. The same visual detail as an image, then one action that fits in a few seconds, then how the camera moves, then sound if it matters.
image-to-video: 20 to 60 words. The picture already fixes what everything looks like, so describe only what moves and how: the subject's action, one secondary motion such as hair, steam or leaves, and the camera. End on what has settled or changed.

If a camera move is given, build it into the prompt in plain words. Write in English, in flowing sentences and not keyword lists. No filler such as "masterpiece" or "8k", no negative instructions unless the person gave them, no emoji, no em dashes.`;

/** Text from a model is shown to people and sent to other models, so it follows the house style even when the model forgets. */
const clean = (text: string) => text.replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ').trim();

function explain(error: unknown): Problem {
  if (error instanceof Problem) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new Problem(499, 'The request was cancelled.');
  if (error instanceof Anthropic.AuthenticationError) return new Problem(409, 'Claude did not accept the API key. Check it in Settings, or make a new one at platform.claude.com.');
  if (error instanceof Anthropic.PermissionDeniedError) return new Problem(409, 'This API key may not use Claude Opus 5.6. Check the workspace of the key at platform.claude.com.');
  if (error instanceof Anthropic.RateLimitError) return new Problem(429, 'Claude is receiving too many requests from this account. Wait a minute and try again.');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new Problem(504, 'Claude took too long to answer. Try again, or ask for fewer shots.');
  if (error instanceof Anthropic.APIConnectionError) return new Problem(502, 'Could not reach Claude. Check your internet connection and try again.');
  if (error instanceof Anthropic.APIError) {
    const text = error.message;
    if (/credit balance|billing/i.test(text)) return new Problem(402, 'Your Claude API credit is used up. Add credit at platform.claude.com, then try again.');
    if (/retention/i.test(text)) return new Problem(409, 'Claude Opus 5.6 needs 30-day data retention, which is switched off for the organization of this API key. Use a key from another organization.');
    if (error instanceof Anthropic.NotFoundError) return new Problem(409, 'This API key has no access to Claude Opus 5.6. Check the workspace of the key at platform.claude.com.');
    console.error(`Claude answered with ${error.status} (${error.requestID ?? 'no request id'}).`);
    if ((error.status ?? 500) >= 500) return new Problem(503, 'Claude is busy right now. Try again in a minute.');
    return new Problem(502, 'Claude could not handle this request. Shorten the idea and try again.');
  }
  throw error;
}

export function createDirector(key: () => string | null, baseURL?: string) {
  const ask = async <T>(system: string, brief: string, shape: z.ZodType<T>, signal: AbortSignal): Promise<T> => {
    const apiKey = key();
    if (!apiKey) throw new Problem(409, 'The Director needs a Claude API key. Add one in Settings, or plan offline without it.');
    const client = new Anthropic({ apiKey, authToken: null, ...(baseURL ? { baseURL } : {}), timeout: 240_000 });
    try {
      // The second try is for an answer that did not fit the shape. The SDK already repeats failed connections.
      for (let attempt = 0; attempt < 2; attempt++) {
        const message = await client.beta.messages.create({
          model: MODEL, max_tokens: 16_000, system,
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          output_config: { effort: 'medium', format: betaZodOutputFormat(shape) },
          messages: [{ role: 'user', content: brief }],
        }, { signal });
        if (message.stop_reason === 'refusal') throw new Problem(422, 'Claude declined this idea. Describe it differently and try again.');
        if (message.stop_reason === 'max_tokens') throw new Problem(502, 'The plan grew too long to finish. Ask for fewer shots, or shorten the idea.');
        if (message.stop_reason !== 'end_turn') continue;
        // With a fallback the first text can belong to the model that stopped. The last one is the answer.
        const text = message.content.filter((block) => block.type === 'text').at(-1)?.text ?? '';
        try {
          const answer = shape.safeParse(JSON.parse(text));
          if (answer.success) return answer.data;
        } catch { /* cut-off JSON: ask once more */ }
      }
    } catch (error) { throw explain(error); }
    throw new Problem(502, 'Claude\'s answer could not be read, twice. Try again, or describe the idea more simply.');
  };

  const menu = (name: string, items: z.infer<typeof Choice>[]) =>
    `<${name}>\n${items.map(({ id, label, hint }) => `${id}: ${[label, hint].filter(Boolean).join('. ')}`).join('\n')}\n</${name}>`;
  const ids = (items: { id: string }[]) => z.enum([...new Set(items.map((i) => i.id))]);

  return {
    async plan({ idea, count, seconds, aspect, moves, effects, looks }: z.infer<typeof PlanBody>, signal: AbortSignal): Promise<Plan> {
      const shape = z.object({
        title: z.string(),
        logline: z.string(),
        shots: z.array(z.object({
          title: z.string(),
          picture: z.string().describe('The frame, complete in itself, for an image model'),
          action: z.string().describe('What moves during the shot, for a video model'),
          move: ids(moves).describe('Id of a camera move'),
          effect: effects.length ? ids(effects).nullable().describe('Id of an effect, or null for none') : z.null(),
          look: ids(looks).describe('Id of a look'),
          duration: z.number().describe('Seconds, from 1.5 to 10'),
        })),
      });
      const length = seconds ?? (count ? count * 4 : 20);
      const brief = [
        `<idea>\n${idea}\n</idea>`,
        count ? `Plan exactly ${count} ${count === 1 ? 'shot' : 'shots'}, about ${length} seconds in total.` : `Plan about ${length} seconds in total, with as many shots as the idea needs, up to 12.`,
        aspect ? `The frame is ${aspect}. Compose for it.` : '',
        menu('moves', moves), effects.length ? menu('effects', effects) : '', menu('looks', looks),
      ].filter(Boolean).join('\n\n');

      const plan = await ask(DIRECTOR, brief, shape, signal);
      if (!plan.shots.length) throw new Problem(502, 'Claude returned a plan without shots. Describe the idea in a little more detail and try again.');
      return {
        title: clean(plan.title), logline: clean(plan.logline),
        shots: plan.shots.slice(0, count ?? 12).map((shot) => ({
          title: clean(shot.title), picture: clean(shot.picture), action: clean(shot.action), move: shot.move, effect: shot.effect, look: shot.look,
          duration: Math.round(Math.min(15, Math.max(1, shot.duration)) * 2) / 2,
        })),
      };
    },

    async prompt({ idea, task, move }: { idea: string; task: Task; move?: string }, signal: AbortSignal): Promise<{ prompt: string }> {
      const brief = [`Kind of model: ${task}`, move ? `Camera move: ${move}` : '', `<idea>\n${idea}\n</idea>`].filter(Boolean).join('\n\n');
      const { prompt } = await ask(PROMPTER, brief, z.object({ prompt: z.string() }), signal);
      if (!prompt.trim()) throw new Problem(502, 'Claude returned an empty prompt. Try again.');
      return { prompt: clean(prompt) };
    },
  };
}
