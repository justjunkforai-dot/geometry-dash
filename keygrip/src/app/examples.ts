import type { Kit, Shot, SpokenWord, Story } from '../engine/types.ts';
import { plainLine } from '../engine/narration.ts';

/** Finished stories that come with the app: script, pictures and voice, so the first one opens without any waiting. */
export interface Example {
  id: string; label: string; format: string; shape: Kit['shape']; story: Story;
  /** One picture per line, and how its shot differs from what the format would do. */
  shots: { source: string; focus: [number, number]; amount?: number; effect?: number; relief?: number }[];
}

const line = (say: string, move: string, effect: string | null = null, card: string | null = null) => ({ say, picture: '', search: '', move, effect, card });
const at = (name: string, x: number, y: number, amount = 1, effect = 0.9, relief?: number) => ({ source: `sample:jupiter-${name}`, focus: [x, y] as [number, number], amount, effect, relief });

export const EXAMPLES: Example[] = [
  {
    id: 'jupiter', label: 'What if you fell into Jupiter?', format: 'what-if', shape: '9:16',
    // Speed, temperature and time are those of the Galileo probe, which NASA dropped into Jupiter on 7 December 1995.
    story: {
      title: 'Falling into Jupiter', look: 'none', music: 'pulse',
      lines: [
        line('What if you fell into *Jupiter*?', 'super-push'),
        line('There is nothing to land on. Only *down*.', 'crane-down'),
        line('You hit the air at 106,000 miles an hour.', 'fpv-dive', null, '106,000 MPH'),
        line('That is Los Angeles to New York in *90 seconds*.', 'drone-rise', null, '90 SECONDS'),
        line('The air in front of you burns as bright as the *Sun*.', 'crash-zoom-in', 'embers'),
        line('But say you *survive* that.', 'arc-left'),
        line('First, clouds of ammonia, at *minus 234* degrees.', 'spiral-in', 'fog', '−234 DEGREES'),
        line('Then the *wind*. Up to 335 miles an hour.', 'truck-left', 'storm', '335 MPH'),
        line('Then *lightning*, in the dark.', 'creep', 'lightning'),
        line('In 1995, NASA dropped a *probe* in here.', 'pedestal-down', 'embers', '1995'),
        line('It lasted 58 minutes. Then it went *silent*.', 'slow-zoom', 'glitch', '58 MINUTES'),
        line('Deeper, the gas is crushed into an *ocean* of hydrogen.', 'dolly-in', 'flood'),
        line('Deeper still, it turns into something like *metal*.', 'vertigo-in'),
        line('Nobody finds you. You are part of *Jupiter* now.', 'rack-in'),
        line('And the storm above you never even *blinks*.', 'pull-reveal'),
      ],
      post: {
        titles: ['What if you fell into Jupiter?', 'NASA dropped a probe into Jupiter. It lasted 58 minutes.', 'There is no ground on Jupiter. Only down.'],
        description: 'There is no ground on Jupiter, so a fall never ends. This is what it would do to you, one layer at a time, with the numbers from the only probe that ever tried. Would you look down?',
        tags: ['jupiter', 'space', 'what if', 'nasa', 'planets', 'astronomy', 'science facts', 'galileo probe'],
      },
    },
    shots: [
      at('planet', 0.49, 0.49), at('alone', 0.52, 0.34), at('entry', 0.7, 0.36), at('newyork', 0.5, 0.42, 1, 0.9, 0.4), at('sun', 0.6, 0.5, 0.8, 0.9, 0.5), at('drift', 0.6, 0.55), at('clouds', 0.42, 0.52, 1, 0.4), at('winds', 0.74, 0.3, 1, 0.5),
      at('lightning', 0.62, 0.45), at('probe', 0.52, 0.52, 1, 0.5), at('silence', 0.5, 0.56, 1, 0.5), at('ocean', 0.56, 0.36), at('metal', 0.5, 0.5, 1, 0.9, 0.7), at('face', 0.28, 0.36),
      // Back out of the storm to the whole planet, which is also where the film begins.
      at('planet', 0.8, 0.33),
    ],
  },
];
export const exampleById = new Map(EXAMPLES.map((e) => [e.id, e]));
/** The settings that only this example has, laid over a shot that was cut by the format. */
export const dressed = (s: Shot, d: Example['shots'][number]): Shot => ({ ...s, focus: { x: d.focus[0], y: d.focus[1] }, relief: d.relief ?? s.relief, moves: s.moves.map((m) => ({ ...m, amount: d.amount ?? m.amount })), effects: s.effects.map((e) => ({ ...e, amount: d.effect ?? e.amount })) });

/* ---- Lines that were spoken before the app shipped ---- */

interface Spoken { voice: string; speed: number; rate: number; /** Samples in the whole file, to notice a decoder that adds some. */ total: number; takes: Record<string, { from: number; length: number; words: SpokenWord[] }> }
const loaded = new Map<string, Promise<{ about: Spoken; sound: Float32Array }>>();
async function open(id: string) {
  const base = `${import.meta.env.BASE_URL}stories/${id}`, [about, file] = await Promise.all([fetch(`${base}.json`), fetch(`${base}.mp3`)]);
  if (!about.ok || !file.ok) throw new Error('The voice of this example is missing.');
  const info = (await about.json()) as Spoken, b = await new OfflineAudioContext(1, 1, info.rate).decodeAudioData(await file.arrayBuffer());
  return { about: info, sound: b.getChannelData(0) };
}
/** A finished take for a line of an example, or null when it has to be spoken here. */
export async function spokenBefore(voice: string, speed: number, text: string): Promise<{ pcm: Int16Array<ArrayBuffer>; rate: number; words: SpokenWord[] } | null> {
  const e = EXAMPLES.find((x) => x.story.lines.some((l) => plainLine(l.say) === text)); if (!e) return null;
  try {
    let p = loaded.get(e.id); if (!p) { p = open(e.id); loaded.set(e.id, p); }
    const { about, sound } = await p, t = about.takes[text]; if (!t || about.voice !== voice || Math.abs(about.speed - speed) > 0.001) return null;
    // Some browsers keep the silence that MP3 puts in front of a recording.
    const shift = sound.length - about.total > 500 ? 1105 : 0, pcm = new Int16Array(t.length);
    for (let i = 0; i < t.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, sound[t.from + shift + i] ?? 0)) * 32767);
    return { pcm, rate: about.rate, words: t.words };
  } catch { loaded.delete(e.id); return null; }
}
