import { material, type Channels } from '../sound/material.ts';
import { montagem } from '../sound/montagem.ts';
import { CEILING, limit } from '../sound/limiter.ts';
import { foley } from '../sound/foley.ts';
import { random, seedFor } from '../sound/random.ts';
import { renderScore, type Cue } from '../sound/score.ts';
import { duckPoints, levelAt, master, type Span } from '../sound/voice.ts';
import { lengthOf, lines, starts, type Film, type Said, type Who } from './film.ts';

const LOUD: Partial<Record<Who, number>> = { storm: 1.14, tiny: 1.05, rook: 1.06, crowd: 0.45 }, WET: Partial<Record<Who, number>> = { storm: 0.3, tiny: 0.05, rook: 0.07, caller: 0.35, crowd: 0.3 };
/** Everything a film sounds like: voices, the sounds of each shot, and music that steps back for both. */
export async function soundtrack(film: Film, voices: Record<string, Float32Array>, said: Record<string, Said>, o: { only?: 'voice' | 'foley' | 'music'; /** Without music, for a film that gets a song from the library of the app it is posted in. */ bare?: boolean; /** The recording a film asks for with `own`. */ song?: Channels } = {}): Promise<Channels> {
  const RATE = 48000, length = lengthOf(film), ctx = new OfflineAudioContext(2, Math.ceil(length * RATE), RATE), hall = ctx.createConvolver(), wet = ctx.createGain(), sum = ctx.createGain(); hall.buffer = material(ctx).reverb; wet.gain.value = 0.9; hall.connect(wet).connect(sum); sum.connect(ctx.destination);
  const bus = (name: 'voice' | 'foley' | 'music') => { const g = ctx.createGain(), s = ctx.createGain(); if (!o.only || o.only === name) { g.connect(sum); s.connect(hall); } return { g, s }; }, talk = bus('voice'), noise = bus('foley'), music = bus('music');
  const put = (to: { g: GainNode; s: GainNode }, c: readonly Float32Array[], at: number, gain: number, pan = 0, send = 0) => { const b = ctx.createBuffer(c.length, Math.max(1, c[0].length), RATE); c.forEach((x, i) => b.copyToChannel(x as Float32Array<ArrayBuffer>, i)); const n = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); n.buffer = b; g.gain.value = gain; p.pan.value = pan; n.connect(g).connect(p); p.connect(to.g); if (send > 0) { const q = ctx.createGain(); q.gain.value = send; p.connect(q).connect(to.s); } n.start(Math.max(0, at)); };
  const spans: Span[] = [], cues: Cue[] = [], all = starts(film);
  for (const { shot, from } of all) { if (shot.mood) cues.push({ at: from, mood: shot.mood }); for (const l of lines(shot)) { const v = voices[l.id]; if (!v) continue; put(talk, [v], from + l.at, (film.own ? 1.25 : 0.9) * (LOUD[l.who] ?? 1), 0, WET[l.who] ?? 0.05); spans.push([from + l.at, from + l.at + (said[l.id]?.d ?? v.length / RATE)]); } (shot.sound ?? []).forEach((h, i) => put(noise, foley(h.id, RATE, random(seedFor(film.seed + i, shot.id + h.id)), h), from + h.at, h.gain ?? 1, h.pan, h.send ?? 0.12)); }
  // Words come first, then what happens, then the music.
  const points = (g: GainNode, low: number, high: number) => { const p = duckPoints(spans, low / high); g.gain.setValueAtTime(levelAt(p, 0) * high, 0); for (const [t, v] of p) if (t > 0 && t < length) g.gain.linearRampToValueAtTime(v * high, t); };
  if (spans.length) { points(noise.g, film.own ? 0.5 : 0.34, film.own ? 0.95 : 0.5); if (film.own) points(music.g, 0.15, 0.62); else if (film.track) points(music.g, 0.19, 0.56); else points(music.g, 0.5, 1.25); }
  if (!o.bare && (!film.own || o.song) && (!o.only || o.only === 'music')) { const n = ctx.createBufferSource(); if (film.own) { const from = Math.round(film.own.from * RATE), size = Math.ceil(length * RATE), b = ctx.createBuffer(2, size, RATE); for (let c = 0; c < 2; c++) { const x = o.song![c].slice(from, from + size), y = new Float32Array(size); y.set(x); for (const [a, e] of film.own.still) { const i0 = Math.round(a * RATE), i1 = Math.round(e * RATE), down = 0.03 * RATE, up = 0.004 * RATE; for (let i = Math.max(0, i0); i < Math.min(size, i1); i++) y[i] *= Math.max(1 - (i - i0) / down, 1 - (i1 - i) / up, 0.02); } b.copyToChannel(y, c); } n.buffer = b; }
    else if (film.track) { const m = montagem(length, film.track.plan, RATE, Object.fromEntries(Object.entries(voices).filter(([k]) => k.startsWith('chop-')).map(([k, v]) => [k.slice(5), v])), film.seed, film.track.song, film.track.bpm), b = ctx.createBuffer(2, m[0].length, RATE); m.forEach((x, i) => b.copyToChannel(x as Float32Array<ArrayBuffer>, i)); n.buffer = b; } else n.buffer = await renderScore(film.score, length, film.seed, RATE, cues.length ? cues : undefined); n.connect(music.g); n.start(); }
  const b = await ctx.startRendering(), out: Channels = [b.getChannelData(0), b.getChannelData(1)]; if (!o.only) master(out, RATE, () => limit(out, RATE, CEILING)); return out;
}
