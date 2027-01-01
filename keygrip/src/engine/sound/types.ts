export interface MotionTrack {
  duration: number;
  /**
   * Evenly spaced samples over the shot, 60 per second. 0.1 is a slow push-in, 1 a fast move, 3 and up a whip pan
   * (roughly picture widths per second). Anything above 1 only saturates, so the scale does not need to be exact.
   */
  speed: Float32Array;
  /** Signed lateral speed in the same unit, positive to the right, for panning. */
  pan: Float32Array;
  /** 0..1 shake energy. */
  shake: Float32Array;
}

export interface SoundSpec {
  motion: MotionTrack;
  effects: { id: string; amount: number }[];
  /** Linear, 1 is the designed level. */
  volume: number;
  seed: number;
  /** Seconds the sound may ring on after the shot. */
  tail?: number;
}
