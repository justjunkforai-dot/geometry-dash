import type { Kit } from './types.ts';

/**
 * Kinds of faceless video that hold people, each with the rules that make it work: how it is written, how fast it is
 * cut, which moves and effects suit it, and how it sounds. Shared by the app and the server.
 */
export interface Format {
  id: string;
  label: string;
  hint: string;
  /** Topics a person can start from. */
  ideas: string[];
  /** Instructions for whoever writes the script. */
  write: string;
  /** Most words in one line. Fewer words mean more pictures per minute. */
  most: number;
  moves: string[];
  /** Effects that fit, used on about one line in `every`. */
  effects: string[]; every: number;
  kit: Partial<Omit<Kit, 'narration' | 'captions' | 'edit'>> & { voice: string; speed: number; style: Kit['captions']['style']; accent: string; punch: number; hits: number };
}

export const FORMATS: Format[] = [
  {
    id: 'never-ask', label: 'Never ask', hint: 'One calm person, one rule, one fool who breaks it', most: 7, every: 3,
    ideas: ['In this town, you never ask the baker to open his oven', 'Nobody asks the new kid to take off her gloves', 'You never tell the night porter to turn on the light', 'There is one man you do not ask to close his umbrella'],
    write: 'An invented story of one minute about somebody quiet who can do something impossible. First line: the rule, said like a warning, such as "There is one door in this hotel that nobody knocks on", with a name and a rule of your own. Second: one powerful person asked. Once. Then three rounds: the powerful one shouts an order in two or three words, and the calm one answers in one to three ordinary words, never explaining and never threatening. Each order is louder, each answer is smaller. Then one tiny movement, and a silence. What happens next grows in four steps, each ten times bigger than the last: the street, the sky, the planet, further. Then the powerful one learns that this was the small one, begs for it to be undone, and hears "Okay." It is undone in one line. Then the question everybody has by now: what about the other one? Make them wait, and answer with something small, funny and kind. The last line is the beginning of a sentence that the first line finishes, such as "So now…", so the film starts again without a seam. card only for the biggest shouted words.',
    moves: ['dolly-in', 'creep', 'crash-zoom-in', 'pull-reveal', 'crash-zoom-out', 'whip-pan', 'rack-in', 'tilt-up'], effects: ['snow', 'shockwave', 'lightning', 'storm', 'freeze', 'dust'],
    kit: { voice: 'local:bm_george', speed: 1.02, style: 'punch', accent: '#ffe08a', punch: 1, hits: 1, music: 'montagem', musicVolume: 0.6, look: 'auto', cuts: 'hard', seconds: 60, cards: true },
  },
  {
    id: 'legend', label: 'Nobody to legend', hint: 'Everybody has a gift. One has nothing', most: 9, every: 4,
    ideas: ['Everyone is born with a beast inside. Mine never came', 'On your tenth birthday you hear your star. I heard silence', 'Every family has a door that only they can open. Ours was painted on', 'In this city your shadow picks your job. I have no shadow'],
    write: 'An invented saga told by the one it happened to, in the past tense. Line one: "In this world, everyone…" and the gift. Then the ranks, four of them, one line each, card names them, every one far stronger than the last. The day of the test: others get wonders, the rival gets the best, the narrator gets nothing, card says so. People laugh, and one laugh hurts most. A door stays shut. Alone, the narrator learns something nobody else bothers to notice, a small habit of the great ones: show it once, in passing, because the end needs it. Years later something comes that the strongest cannot stop, and the one who laughed is in danger. The small habit is the only thing that works, and there is time to save one person. Silence. Then a voice that was there all along, and everything from the start means something else. Stop on the question, not on the answer: the next part begins there.',
    moves: ['drone-rise', 'dolly-in', 'truck-right', 'pull-reveal', 'crash-zoom-in', 'arc-left', 'handheld', 'dolly-out'], effects: ['embers', 'lightning', 'gold', 'dust', 'shockwave', 'storm'],
    kit: { voice: 'local:am_fenrir', speed: 1.08, style: 'karaoke', accent: '#ffd60a', punch: 0.9, hits: 1, music: 'melodic', musicVolume: 0.55, look: 'auto', cuts: 'hard', seconds: 90, cards: true },
  },
  {
    id: 'pov', label: 'POV', hint: 'You wake up somewhere you should not be', most: 10, every: 4,
    ideas: ['You wake up in Pompeii on the morning Vesuvius erupts', 'You are the last person awake on a night train that never stops', 'You wake up as a sailor on the Titanic, the evening before', 'You are a medieval peasant on the day the plague arrives'],
    write: 'Second person, present tense, happening to the viewer right now. The first line begins with "You wake up" or "You are" and something in it is already wrong. Every few lines move the clock: card gives the time, such as 6:14 AM, and only when it changes. Use the body: heat, smell, sound, weight. Small wrong details first, real danger by the middle. The last line stops at the worst moment, or turns back into the first.',
    moves: ['dolly-in', 'handheld', 'truck-right', 'rack-in', 'tilt-up', 'slider-push', 'run', 'pedestal-up', 'crash-zoom-in'], effects: ['ash', 'embers', 'smoke', 'fog', 'dust', 'rain'],
    kit: { voice: 'local:am_fenrir', speed: 1.05, style: 'punch', accent: '#ffd60a', punch: 0.8, hits: 0.9, music: 'pulse', musicVolume: 0.5, look: 'auto', cuts: 'mixed', seconds: 45, cards: true },
  },
  {
    id: 'what-if', label: 'What if', hint: 'One impossible thing, second by second', most: 11, every: 4,
    ideas: ['What if you fell into Jupiter?', 'What if the Moon came twice as close tonight?', 'What if the Earth stopped turning for one second?', 'What if you dug a hole straight through the planet?'],
    write: 'Answer one "what if" with real science. The first line asks it in under ten words, or drops the viewer straight into it. Then go in order of time or depth, every stage worse than the one before. card marks each stage: 10 SECONDS, 300 MILES DOWN. Use exact numbers and compare them with something ordinary. Say what the viewer would see and feel, not only what is true. The last line says what would be left, and leads back to the question.',
    moves: ['super-push', 'dolly-in', 'fpv-dive', 'arc-left', 'crash-zoom-in', 'drone-rise', 'truck-left', 'vertigo-in', 'spiral-in'], effects: ['lightning', 'storm', 'fire', 'shockwave', 'smoke', 'burn', 'dust'],
    kit: { voice: 'local:am_michael', speed: 1.08, style: 'punch', accent: '#39c6f0', punch: 0.9, hits: 1, music: 'pulse', musicVolume: 0.5, look: 'auto', cuts: 'mixed', seconds: 45, cards: true },
  },
  {
    id: 'fake', label: 'Sounds fake', hint: 'Facts nobody believes, fast', most: 9, every: 6,
    ideas: ['3 facts about octopuses that sound made up', '3 things about the 1800s that sound like lies', '3 places on Earth that break the rules', '3 animals that refuse to die'],
    write: 'Three facts that sound invented and are true. The first line says so in a fresh way, never "did you know". Each fact: the claim in one short line, then two or three lines that prove it with a name, a number or a place. card numbers them: #1, #2, #3. Go from strange to stranger to "no way", the best one last. End on a line that makes people want to check it.',
    moves: ['crash-zoom-in', 'truck-right', 'punch-steps', 'dolly-in', 'whip-pan', 'arc-right', 'step-in', 'dolly-out'], effects: ['gold', 'glitch', 'confetti', 'freeze', 'bubbles'],
    kit: { voice: 'local:am_puck', speed: 1.12, style: 'punch', accent: '#3ddc84', punch: 1, hits: 0.9, music: 'swagger', musicVolume: 0.5, look: 'auto', cuts: 'hard', seconds: 30, cards: true },
  },
  {
    id: 'scary', label: 'Scary story', hint: 'Told quietly, by someone who was there', most: 11, every: 3,
    ideas: ['The tenant on the third floor who paid rent for 40 years after dying', 'My sister plays hide and seek with someone', 'The radio in the cabin answers back', 'We found a door in the basement that was not on the plans'],
    write: 'An invented story in the first person, past tense, told quietly as if to one friend late at night. Never use real names or a real address. Start in the middle, with a detail that is slightly off. Ordinary things, one rule that gets broken, and silence where others would scream. Never explain the thing and never show it. The last line changes what the first one meant. Use card at most twice, for a time of night such as 3:07 AM.',
    moves: ['creep', 'slow-zoom', 'adrift', 'peek', 'dolly-in', 'rack-out', 'pedestal-down', 'dutch'], effects: ['rain', 'fog', 'nightfall', 'storm', 'ash'],
    kit: { voice: 'local:af_nicole', speed: 0.97, style: 'single', accent: '#f3f3f2', punch: 0.35, hits: 0.7, music: 'drift', musicVolume: 0.55, look: 'day-for-night', cuts: 'soft', seconds: 60, cards: true },
  },
  {
    id: 'mystery', label: 'Unsolved', hint: 'A case with one detail that does not fit', most: 12, every: 5,
    ideas: ['The ship found sailing with nobody on board', 'The signal from space that lasted 72 seconds', 'The lighthouse whose three keepers vanished', 'The book nobody has ever been able to read'],
    write: 'A real and well documented mystery, told like a short documentary. Open on the single strangest fact. Then the place and the year, what was found, and the details that do not fit, one per line. Give the best explanation fairly, then the one thing it cannot explain. card shows the year or the place. Accuse nobody who is alive. The last line leaves the question open, in the fewest words possible.',
    moves: ['slow-zoom', 'dolly-in', 'truck-left', 'pull-reveal', 'creep', 'crane-down', 'rack-in', 'arc-left'], effects: ['fog', 'rain', 'dust', 'rays', 'storm'],
    kit: { voice: 'local:bm_george', speed: 1, style: 'tape', accent: '#ffd60a', punch: 0.5, hits: 0.8, music: 'drift', musicVolume: 0.55, look: 'silver', cuts: 'mixed', seconds: 60, cards: true },
  },
  {
    id: 'countdown', label: 'Countdown', hint: 'Five of something, the best one last', most: 10, every: 6,
    ideas: ['5 places humans are not allowed to go', '5 sounds scientists still cannot explain', '5 animals that could end you in a minute', '5 abandoned places with a strange reason'],
    write: 'Count down from five to one. The first line promises number one without giving it away. Two or three short lines per entry: what it is, then the one detail people will repeat to a friend. card is the number: #5, #4, #3, #2, #1. Never use the same kind of detail twice. Number one is a real surprise, and the last line is about it, not a goodbye.',
    moves: ['crash-zoom-in', 'flyby', 'drone-rise', 'truck-right', 'fpv-weave', 'dolly-in', 'over-arc', 'super-push'], effects: ['fog', 'dust', 'lightning', 'snow', 'bubbles', 'fire'],
    kit: { voice: 'local:am_michael', speed: 1.1, style: 'punch', accent: '#ffd60a', punch: 0.9, hits: 0.9, music: 'pulse', musicVolume: 0.5, look: 'auto', cuts: 'mixed', seconds: 60, cards: true },
  },
  {
    id: 'body', label: 'Hour by hour', hint: 'What happens to you, and when', most: 10, every: 6,
    ideas: ['What happens if you do not sleep for 11 days', 'What 24 hours without your phone does to your brain', 'What happens to your body at the top of Everest', 'What a year in space does to an astronaut'],
    write: 'What happens to a person over time, strictly what is well documented. Second person, present tense. The first line makes the promise, then card moves the clock: HOUR 24, DAY 3. Every stage has one thing the viewer would notice about themselves and the plain reason behind it. Name the person or the study when there is one. Give no advice and no instructions. The last line is the thing nobody expects.',
    moves: ['dolly-in', 'heartbeat', 'focus-in', 'vertigo-in', 'adrift', 'truck-left', 'rack-in', 'creep'], effects: ['thermal', 'scan', 'freeze', 'glitch', 'fog'],
    kit: { voice: 'local:af_heart', speed: 1.05, style: 'marker', accent: '#ff8a3d', punch: 0.7, hits: 0.8, music: 'pulse', musicVolume: 0.45, look: 'auto', cuts: 'mixed', seconds: 45, cards: true },
  },
  {
    id: 'true-story', label: 'True story', hint: 'One life, one twist', most: 11, every: 7,
    ideas: ['The man who sold the Eiffel Tower', 'The woman who survived three sinking ships', 'The pigeon that saved 194 soldiers', 'The boy who found a lost city from his bedroom'],
    write: 'One true story about one person or animal, in the past tense. The first line is the most unbelievable part. Then go back: who they were in one line, what they wanted, what went wrong, what they did next that nobody else would have done. card gives the year when it changes. One concrete object or number per line. The twist comes late, and the last line is quiet.',
    moves: ['dolly-in', 'truck-right', 'pedestal-up', 'arc-left', 'pull-reveal', 'slider-push', 'dolly-out', 'crane-up'], effects: ['dust', 'rays', 'snow', 'rain', 'embers'],
    kit: { voice: 'local:bm_fable', speed: 1.05, style: 'karaoke', accent: '#ffd60a', punch: 0.55, hits: 0.7, music: 'lift', musicVolume: 0.5, look: 'print', cuts: 'mixed', seconds: 60, cards: true },
  },
  {
    id: 'scale', label: 'Scale', hint: 'Bigger, and bigger, and bigger', most: 10, every: 7,
    ideas: ['How big the largest black hole really is', 'How deep the ocean goes', 'How long a billion seconds is', 'How empty an atom is'],
    write: 'Make one number felt. Start with something the viewer can hold, then grow step by step, each step far bigger than the last, every one compared with the one before. card carries the number of each step. Short lines, steady rhythm, no adjectives where a number will do. At the top, stop for one line. Then bring it back to the viewer.',
    moves: ['pull-reveal', 'drone-rise', 'dolly-out', 'crash-zoom-out', 'crane-up', 'over-arc', 'vertigo-out', 'flyby'], effects: ['points', 'rays', 'dust', 'shockwave'],
    kit: { voice: 'local:bf_emma', speed: 1.05, style: 'punch', accent: '#39c6f0', punch: 0.7, hits: 0.9, music: 'lift', musicVolume: 0.5, look: 'auto', cuts: 'mixed', seconds: 45, cards: true },
  },
  {
    id: 'mindset', label: 'Mindset', hint: 'For the moment they want to quit', most: 7, every: 8,
    ideas: ['For the days nobody claps', 'What the sea teaches about patience', 'Nobody is coming, and that is good news', 'The version of you that kept going'],
    write: 'Speak to one tired person, honestly. Very short lines, three to seven words, with air between them. Plain words, one image carried through from start to end, no quotes put in famous mouths and no hustle talk. Turn in the middle from what hurts to what can be done today. The last line is the one they will save. No cards.',
    moves: ['creep', 'dolly-in', 'pedestal-up', 'arc-left', 'dolly-out', 'arc-right', 'crane-up', 'slow-zoom'], effects: ['rays', 'rain', 'embers', 'snow', 'fog'],
    kit: { voice: 'local:am_fenrir', speed: 0.93, style: 'single', accent: '#f3f3f2', punch: 0.5, hits: 0.6, music: 'drift', musicVolume: 0.65, look: 'noir', cuts: 'soft', seconds: 30, cards: false },
  },
];
export const formatById = new Map(FORMATS.map((f) => [f.id, f]));

/** A channel's or a video's settings, moved to what suits a format. What the person chose elsewhere stays. */
export function withFormat(kit: Kit, id: string | null): Kit {
  const f = id ? formatById.get(id) : undefined;
  if (!f) return { ...kit, format: null };
  const { voice, speed, style, accent, punch, hits, ...rest } = f.kit;
  return { ...kit, ...rest, format: f.id, narration: { ...kit.narration, voice: kit.narration.voice.startsWith('local:') ? voice : kit.narration.voice, speed }, captions: { ...kit.captions, on: true, style, accent, size: 1 }, edit: { punch, hits } };
}
