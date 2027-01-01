export type { MotionTrack, SoundSpec } from './types.ts';
export type { Beats } from './beats.ts';
export type { Music } from './mix.ts';
export { scheduleShot, renderSound } from './mix.ts';
export { detectBeats } from './beats.ts';
export { SCORES, renderScore } from './score.ts';
export { automate, duckPoints, levelAt, loudness, master, polish, UNDER_VOICE, type Span } from './voice.ts';
export { CEILING, limit } from './limiter.ts';
