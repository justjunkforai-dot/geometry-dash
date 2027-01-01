import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { detectBeats } from '../../engine/sound/index.ts';
import { SCORES } from '../../engine/sound/score.ts';
import { layout, onBeat } from '../../engine/film.ts';
import { newId } from '../../engine/shot.ts';
import { db } from '../state/db.ts';
import { edit, useFilm } from '../state/film.ts';
import { problem, toast } from '../state/ui.ts';
import { musicBuffer } from './sound.ts';
import { timingFor } from './voice.ts';
import { leastLengths } from '../../engine/narration.ts';

export interface MusicInfo { file: string; duration: number; peaks: Float32Array; rate: number; bpm: number; beats: number[]; bars: Set<number>; sure: boolean }
const RATE = 100;
const known = create<{ info: Record<string, MusicInfo | 'working' | 'failed'> }>(() => ({ info: {} }));

async function study(file: string, seconds: number, key: string) {
  known.setState((s) => ({ info: { ...s.info, [key]: 'working' } }));
  try {
    const b = await musicBuffer(file, seconds), n = Math.ceil(b.duration * RATE), peaks = new Float32Array(n), data = b.getChannelData(0), hop = b.sampleRate / RATE;
    let top = 0.05;
    for (let i = 0; i < n; i++) { let v = 0; for (let k = Math.floor(i * hop); k < Math.min(data.length, (i + 1) * hop); k += 4) v = Math.max(v, Math.abs(data[k])); peaks[i] = v; top = Math.max(top, v); }
    for (let i = 0; i < n; i++) peaks[i] /= top;
    const score = SCORES.find((s) => `score:${s.id}` === file);
    // The built-in scores know their own grid; anything else is listened to.
    const found = score ? { bpm: score.bpm, beats: Array.from({ length: Math.floor((b.duration * score.bpm) / 60) }, (_, i) => (i * 60) / score.bpm), bars: [] as number[], confidence: 1 } : detectBeats(b);
    const bars = new Set(score ? found.beats.filter((_, i) => i % 4 === 0) : found.bars);
    known.setState((s) => ({ info: { ...s.info, [key]: { file, duration: b.duration, peaks, rate: RATE, bpm: found.bpm, beats: found.beats, bars, sure: found.confidence > 0.25 } } }));
  } catch (e) { known.setState((s) => ({ info: { ...s.info, [key]: 'failed' } })); problem(e); }
}

/** Waveform and beat of the film's music, worked out once per piece. */
export function useMusic(): MusicInfo | null {
  const music = useFilm((s) => s.film.music), total = useFilm((s) => Math.ceil(layout(s.film).total)), [settled, setSettled] = useState(total);
  // A score follows the film's length, but not on every step of a drag.
  useEffect(() => { const t = setTimeout(() => setSettled(total), 500); return () => clearTimeout(t); }, [total]);
  const key = music ? (music.file.startsWith('score:') ? `${music.file}@${settled}` : music.file) : '', info = known((s) => (key ? s.info[key] : undefined));
  useEffect(() => { if (music && key && !info) void study(music.file, settled, key); }, [key, !info]); // eslint-disable-line
  return info && typeof info === 'object' ? info : null;
}

export function setMusic(file: string, name: string) { edit((f) => ({ ...f, music: { file, name, offset: 0, volume: f.music?.volume ?? 0.7 } })); }
export async function addMusicFile(f: File) {
  try {
    await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error('This browser cannot read this audio file. Try an MP3, WAV or M4A.'); });
    const key = `m_${newId()}`; await db.put('files', key, f); setMusic(`file:${key}`, f.name.replace(/\.[a-z0-9]+$/i, ''));
  } catch (e) { problem(e); }
}
/** Retimes every shot so the cuts fall on beats. */
export function cutToBeat(info: MusicInfo) {
  const { film } = useFilm.getState(), least = leastLengths(film, timingFor(film)), lengths = onBeat(film, info.beats, film.music?.offset ?? 0, least);
  // Spoken shots keep their line whole; the beat decides how long the pause after it is.
  edit((f) => ({ ...f, shots: f.shots.map((s, i) => (least[i] ? { ...s, duration: lengths[i], pause: lengths[i] - least[i] } : { ...s, duration: lengths[i] })) }));
  toast(film.shots.length > 1 ? 'Every cut now lands on a beat.' : 'The shot now ends on a beat.');
}
export { SCORES };
