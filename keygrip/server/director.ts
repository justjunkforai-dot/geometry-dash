/** The Director turns an idea into a shot list the studio can film, or a rough note into a strong prompt. */
import { z } from 'zod';
import type { Plan, Task } from '../src/engine/types.ts';
import { clean, menu, oneOf } from './claude.ts';
import { TASKS } from './fal/catalogue.ts';
import { Problem } from './problem.ts';
import type { PickWriter } from './writers.ts';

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

/** The same work for a model on a home computer: fewer rules, and every one of them short. */
const SMALL_DIRECTOR = `You plan short videos that are made from still pictures: an image model makes each picture, then a camera moves through it.

Rules:
1. The first shot makes people stop. Every later shot adds something new. The last one is the picture they remember.
2. Shots next to each other differ: wide, then a close detail, then another place.
3. "picture": two sentences in English. What is close to the camera, what is in the middle, what is far behind, where the light comes from and its colour. Each picture stands alone: describe people and things again every time. No written words in it.
4. "action": one sentence in English. One thing that moves during the shot.
5. "move": the camera move that fits. Never the same twice in a row. "effect": null for most shots. "look": the same one for all shots.
6. "duration": 2 to 6 seconds.
7. Shot titles and the title have two to four words. "logline" says in one sentence what the video is about.
Plain words. No emoji, no dashes.`;
const SMALL_PROMPTER = `You turn a rough idea into one finished prompt for an image or video model. Keep everything the person asked for. Add what is missing: where things are in the frame, two real details of the place, where the light comes from and its colour. Write flowing sentences in English, no lists, no words such as "masterpiece". No emoji, no dashes.

Length and content by kind of model:
text-to-image: one frozen moment, 40 to 80 words.
image-to-image: what changes and what stays the same, 15 to 50 words.
text-to-video: the picture, then one thing that happens, then the camera, 50 to 90 words.
image-to-video: only what moves and how, and the camera, 20 to 50 words.`;
/** A few of each kind are enough, and a small model chooses better from them. */
const SMALL_MENU = 14;
/** Takes them from all over the list, because neighbours in it are alike. */
const few = <T>(items: T[]) => (items.length <= SMALL_MENU ? items : Array.from({ length: SMALL_MENU }, (_, i) => items[Math.floor((i * items.length) / SMALL_MENU)]));

const TOO_LONG = 'The plan grew too long to finish. Ask for fewer shots, or shorten the idea.';

export function createDirector(pick: PickWriter) {
  return {
    async plan({ idea, count, seconds, aspect, ...all }: z.infer<typeof PlanBody>, signal: AbortSignal): Promise<Plan> {
      const { ask, small } = await pick(), moves = small ? few(all.moves) : all.moves, effects = small ? few(all.effects) : all.effects, looks = small ? few(all.looks) : all.looks;
      const shots = count ?? Math.min(12, Math.max(1, Math.round((seconds ?? 20) / 4)));
      // A small model stops early, or never, unless the form says how many.
      const counted = <T extends z.ZodType>(shot: T) => (small ? z.array(shot).min(shots).max(shots) : z.array(shot));
      const choice = (items: { id: string }[]) => (small ? oneOf(items).catch(items[0].id) : oneOf(items));
      const shape = z.object({
        title: z.string(),
        logline: z.string(),
        shots: counted(z.object({
          title: z.string(),
          picture: z.string().describe('The frame, complete in itself, for an image model'),
          action: z.string().describe('What moves during the shot, for a video model'),
          move: choice(moves).describe('Id of a camera move'),
          effect: effects.length ? (small ? oneOf(effects).nullable().catch(null) : oneOf(effects).nullable()).describe('Id of an effect, or null for none') : z.null(),
          look: choice(looks).describe('Id of a look'),
          duration: z.number().describe('Seconds, from 1.5 to 10'),
        })),
      });
      const length = seconds ?? (count ? count * 4 : 20);
      const brief = [
        `<idea>\n${idea}\n</idea>`,
        count || small ? `Plan exactly ${shots} ${shots === 1 ? 'shot' : 'shots'}, about ${length} seconds in total.` : `Plan about ${length} seconds in total, with as many shots as the idea needs, up to 12.`,
        aspect ? `The frame is ${aspect}. Compose for it.` : '',
        menu('moves', moves), effects.length ? menu('effects', effects) : '', menu('looks', looks),
      ].filter(Boolean).join('\n\n');

      const plan = await ask({ tooLong: TOO_LONG, system: small ? SMALL_DIRECTOR : DIRECTOR, brief, shape, signal });
      if (!plan.shots.length) throw new Problem(502, 'The plan came back without shots. Describe the idea in a little more detail and try again.');
      if (small) plan.shots.forEach((shot, i) => {
        if (shot.move === plan.shots[i - 1]?.move) shot.move = moves.find(({ id }) => id !== shot.move && id !== plan.shots[i + 1]?.move)?.id ?? shot.move;
        shot.look = plan.shots[0].look;
      });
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
      const { ask, small } = await pick();
      const { prompt } = await ask({ tooLong: TOO_LONG, system: small ? SMALL_PROMPTER : PROMPTER, brief, shape: z.object({ prompt: z.string() }), signal });
      if (!prompt.trim()) throw new Problem(502, 'The prompt came back empty. Try again.');
      return { prompt: clean(prompt) };
    },
  };
}
