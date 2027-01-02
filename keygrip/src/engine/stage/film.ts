import type { Cue } from '../sound/score.ts';
import type { Ask, FoleyId } from '../sound/foley.ts';
import { MONTAGEM_BPM, type Section, type SongId } from '../sound/montagem.ts';
import { mix } from './poses.ts';
import type { Lull } from './lull.ts';
import type { Moment, Output } from './world.ts';

/** What was said: how long it takes, when each word comes and how far the mouth is open, sixty times a second. */
export interface Said { d: number; env: number[]; words: [string, number, number][]; text: string }
export type Who = 'narrator' | 'rook' | 'storm' | 'tiny' | 'nell' | 'juno' | 'cass' | 'caller' | 'captain' | 'grandpa' | 'crowd';
export interface Line { id: string; who: Who; /** Seconds into the shot. */ at: number; text: string; /** Height of the words, 0 top to 1 bottom. */ y?: number }
/** A sound inside a shot. It may ring on into the next one. */
export interface Hit extends Ask { id: FoleyId; at: number; gain?: number; pan?: number; /** How much of it reaches the walls of the town. */ send?: number }
/** Mouths of everybody who speaks in this shot, 0 shut to 1 open. */
export type Mouths = Partial<Record<Who, number>>;
export interface Shot { id: string; d: number; say?: Line; /** More voices in the same shot. */ also?: Line | Line[]; sound?: Hit[]; /** A word stamped across the top the moment the shot begins. */ stamp?: string; /** What it weighs in kilograms, as digits and zeros: counts up while it goes into the umbrella. */ mass?: [number, number]; /** Where the music turns. */ mood?: Cue['mood']; play: (L: Lull, t: number, d: number, mouth: number, T: number, mouths: Mouths) => Moment }
export interface Film { id: string; title: string; shots: Shot[]; score: string; seed: number; /** A song that is laid under the cuts, section by section. Without it the music follows `mood`. */ track?: { song: SongId; plan: Section[]; bpm?: number }; /** A finished recording that plays under the film: from which second of it, and the seconds of the film in which it holds its breath. */ own?: { from: number; still: [number, number][] }; /** How hard the camera is hit at a moment, 0 to about 1. */ pulse?: (T: number) => number }
/** A way of cutting a film: the speed of a song, the beats of every shot, and lines that have to come earlier than they used to. */
export interface Cut { bpm: number; beats: Record<string, number>; early?: Record<string, number>; /** Seconds of a shot that are skipped, so that its blow falls exactly on the cut. */ lead?: Record<string, number> }
/** A blow on every beat that dies away before the next one. `parts` says from which beat on how hard. */
export const beating = (bpm: number, parts: readonly (readonly [number, number])[]) => (T: number): number => { const b = (T * bpm) / 60 + 1e-6; if (b < 0) return 0; let k = 0; for (const [from, hard] of parts) if (b >= from) k = hard; return k * Math.exp(-(b % 1) * 5.2) * (Math.floor(b) % 4 === 0 ? 1.25 : 1); };

/** Puts a shot on the beat: it lasts `beats`, and what happens in it runs a little faster or slower to fit. At 24 pictures a second a beat is exactly ten pictures. */
export function onBeat(s: Shot, beats: number, loose = false, bpm = MONTAGEM_BPM): Shot { const d = (beats * 60) / bpm, k = d / s.d, line = (l: Line): Line => ({ ...l, at: l.at * Math.min(1, k) }); return { ...s, d, say: s.say && line(s.say), also: Array.isArray(s.also) ? s.also.map(line) : s.also && line(s.also), sound: s.sound?.map((h) => ({ ...h, at: h.at * k })), play: loose ? s.play : (L, t, _d, m, T, o) => s.play(L, t / k, s.d, m, T, o) }; }

/** Skips the first `by` seconds of a shot without making it shorter; what sounded in them sounds at once. */
export const lead = (s: Shot, by: number): Shot => ({ ...s, sound: s.sound?.map((h) => ({ ...h, at: Math.max(0, h.at - by) })), play: (L, t, d, m, T, o) => s.play(L, t + by, d, m, T, o) });

export const lines = (s: Shot): Line[] => [...(s.say ? [s.say] : []), ...(Array.isArray(s.also) ? s.also : s.also ? [s.also] : [])];
export const lengthOf = (f: Film) => f.shots.reduce((n, s) => n + s.d, 0);
export const starts = (f: Film): { shot: Shot; from: number }[] => { let from = 0; return f.shots.map((shot) => { const o = { shot, from }; from += shot.d; return o; }); };
/** Where in which shot the second `T` falls. */
export function shotAt(f: Film, T: number): { shot: Shot; from: number } { const all = starts(f); return all.find((s) => T < s.from + s.shot.d - 1e-6) ?? all[all.length - 1]; }
/** Draws the second `T` of a film. */
export function drawFilm(L: Lull, film: Film, T: number, said: Record<string, Said>, o: Output) { for (const _ of filmPasses(L, film, T, said, o)); }
/** The same in small steps, so that the graphics card can rest in between. */
export function filmPasses(L: Lull, film: Film, T: number, said: Record<string, Said>, o: Output): Generator<number, void> {
  const { shot, from } = shotAt(film, T + 1e-4), all = lines(shot); L.faces = true;
  return L.world.passes(T, (time) => {
    const t = time - from, mouths: Mouths = {}; let mouth = 0; for (const s of all) { const v = said[s.id]; if (!v) continue; const q = (t - s.at) * 60, i = Math.floor(q), open = q < 0 || i >= v.env.length ? 0 : mix(v.env[i], v.env[i + 1] ?? 0, q - i); mouths[s.who] = Math.max(mouths[s.who] ?? 0, open); mouth = Math.max(mouth, open); }
    L.clear(); const m = shot.play(L, t, shot.d, mouth, time, mouths), p = film.pulse?.(time) ?? 0; L.faces = false;
    // The lens jumps closer on the beat and falls back; the colours come apart a little with it.
    if (p > 0.004) { const side = Math.floor(time * 2) % 2 ? 1 : -1; m.aim = { ...m.aim, fov: m.aim.fov * (1 - 0.06 * p), roll: (m.aim.roll ?? 0) + 0.006 * p * side }; m.grade = { ...m.grade, split: (m.grade?.split ?? 0) + 0.35 * p, exposure: (m.grade?.exposure ?? 1) * (1 + 0.07 * p) }; } return m;
  }, o);
}
