import { lerp } from '../math.ts';
import { read, readMotion } from './motion.ts';
import { wander } from './random.ts';
import type { Stage } from './stage.ts';
import { thump, whip } from './synth.ts';
import type { MotionTrack } from './types.ts';

/** The air the camera moves through. */
export function camera(s: Stage, track: MotionTrack): void {
  const cues = readMotion(track), last = track.duration;
  const energy = (t: number) => read(cues.energy, Math.min(t, last));
  const pan = (t: number) => read(cues.pan, Math.min(t, last));
  const drift = s.rand() * 100;

  // Barely there: a room instead of digital silence under a slow move.
  s.bed('pink', { filters: [['bandpass', (t) => 380 + 260 * wander(t * 0.4, drift), 1.1]], gain: (t) => 0.05 + 0.02 * energy(t), pan: (t) => pan(t) * 0.5, send: 0.3 });

  if (cues.energy.some((e) => e > 0.01)) {
    s.bed('pink', {
      filters: [['bandpass', (t) => lerp(170, 1300, energy(t)), 0.8]],
      phaser: (t) => lerp(280, 2600, energy(t)) * (0.85 + 0.3 * wander(t * 1.3, drift + 5)),
      gain: (t) => 1.3 * energy(t) ** 1.15, pan, send: 0.16,
    });
    s.bed('white', { filters: [['bandpass', (t) => lerp(700, 5200, energy(t)), 1.1], ['lowpass', 7500]], gain: (t) => 0.85 * energy(t) ** 2.1, pan: (t) => pan(t) * 1.25, send: 0.2 });
    s.bed('brown', { filters: [['lowpass', (t) => lerp(70, 210, energy(t))]], gain: (t) => 0.8 * energy(t) ** 1.6, send: 0.05 });
  }
  if (cues.shake.some((v) => v > 0.02)) {
    const shake = (t: number) => read(cues.shake, Math.min(t, last));
    s.bed('brown', { filters: [['lowpass', 95, 1.1]], gain: (t) => 0.9 * shake(t) * (0.55 + 0.45 * wander(t * 9, drift + 9)), send: 0.06 });
    s.bed('pink', { filters: [['bandpass', 230, 1.4]], gain: (t) => 0.42 * shake(t) ** 1.3 * wander(t * 13, drift + 13) });
  }

  const PEAK = 0.11;
  for (const cue of cues.whips) s.play(Math.max(0, cue.time - PEAK), whip(s.rate, s.rand, Math.min(PEAK, Math.max(0.02, cue.time))), { gain: 0.5 * cue.strength, pan: pan(cue.time + 0.05), send: 0.3 });
  for (const cue of cues.stops) s.play(cue.time, thump(s.rate, s.rand), { gain: 0.34 * cue.strength, send: 0.35 });
}
