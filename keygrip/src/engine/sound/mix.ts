import { clamp } from '../math.ts';
import { camera } from './camera.ts';
import { RECIPES } from './effects.ts';
import { CEILING, limit } from './limiter.ts';
import { material } from './material.ts';
import { board, summing } from './stage.ts';
import type { SoundSpec } from './types.ts';

const TAIL = 1.6;

/** Straight up to 0.7, then bends and never passes 0.96. Input is scaled by half so the curve covers twice full scale. */
const CLIP = Float32Array.from({ length: 4097 }, (_, i) => {
  const x = (i / 2048 - 1) * 2, a = Math.abs(x);
  return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.26 * Math.tanh((a - 0.7) / 0.26));
});

/**
 * Plays one shot's sound into `out`. `offset` starts in the middle of the shot and lands on the same sound a full
 * playback would have at that point. Works the same in a live and an offline context.
 */
export function scheduleShot(ctx: BaseAudioContext, out: AudioNode, spec: SoundSpec, when: number, offset = 0): { stop(): void } {
  const { duration } = spec.motion, tail = Math.max(0, spec.tail ?? TAIL), end = duration + tail;
  if (!(duration > 0) || !(spec.volume > 0) || offset >= end - 0.02) return { stop() {} };
  const start = Math.max(when, ctx.currentTime), skip = Math.max(0, offset), finish = start + end - skip;

  const bus = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), send = ctx.createGain(), hall = ctx.createConvolver(), glue = ctx.createDynamicsCompressor();
  const floor = ctx.createBiquadFilter(), trim = ctx.createGain(), clip = ctx.createWaveShaper(), level = ctx.createGain(), gate = ctx.createGain();
  hall.buffer = material(ctx).reverb;
  floor.type = 'highpass'; floor.frequency.value = 30; floor.Q.value = -3;
  glue.threshold.value = -20; glue.knee.value = 16; glue.ratio.value = 2.5; glue.attack.value = 0.008; glue.release.value = 0.22;
  trim.gain.value = 0.5; clip.curve = CLIP;
  // Filters and reverb start over when their channel count changes, which would cut their ringing off as voices end.
  for (const node of [hall, floor, glue]) { node.channelCount = 2; node.channelCountMode = 'explicit'; }
  send.connect(hall).connect(wet);
  const add = summing(ctx, bus);
  add(dry); add(wet);
  bus.connect(floor).connect(glue).connect(trim).connect(clip).connect(level).connect(gate).connect(out);

  const fade = Math.min(finish - start, tail > 0.1 ? tail * 0.5 : 0.03);
  level.gain.setValueAtTime(skip ? 0 : spec.volume, start);
  if (skip) level.gain.linearRampToValueAtTime(spec.volume, start + Math.min(0.012, (finish - start - fade) / 2 + 0.001));
  level.gain.setValueAtTime(spec.volume, Math.max(start + 0.013, finish - fade));
  level.gain.linearRampToValueAtTime(0, finish);

  const desk = board(ctx, dry, send, { when: start, offset: skip, duration, tail, seed: spec.seed });
  camera(desk.stage('camera', 0.8, 1), spec.motion);
  for (const { id, amount } of spec.effects) {
    const recipe = Object.hasOwn(RECIPES, id) ? RECIPES[id] : undefined, strength = clamp(amount, 0, 1.5);
    if (recipe && strength > 0) recipe.play(desk.stage(id, recipe.level * strength, strength));
  }

  const release = () => { gate.disconnect(); bus.disconnect(); dry.disconnect(); send.disconnect(); };
  let over = false;
  desk.onEnd(() => {
    // The reverb still rings after the last source; let it finish before letting go of the graph.
    if (!over && ctx.state === 'running' && !(ctx instanceof OfflineAudioContext)) setTimeout(release, 3000);
  });
  return {
    stop() {
      if (over) return;
      over = true;
      const now = ctx.currentTime;
      gate.gain.setTargetAtTime(0, now, 0.012);
      desk.stop(now + 0.1);
      if (!(ctx instanceof OfflineAudioContext)) setTimeout(release, 250);
    },
  };
}

/** How loud the effects are over time, 0..1 in 10 ms steps: quick to rise, slow to let go. */
export function presence(channels: readonly Float32Array[], sampleRate: number): Float32Array {
  const hop = Math.round(sampleRate / 100), n = Math.ceil(channels[0].length / hop), out = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    let sum = 0, count = 0;
    for (const c of channels) for (let i = b * hop; i < Math.min(c.length, (b + 1) * hop); i++) { sum += c[i] * c[i]; count++; }
    out[b] = clamp(Math.sqrt(sum / Math.max(1, count)) / 0.16);
  }
  for (let b = 1; b < n; b++) out[b] = Math.max(out[b], out[b - 1] * 0.975);
  // Running backwards makes room shortly before a hit instead of after it.
  for (let b = n - 2; b >= 0; b--) out[b] = Math.max(out[b], out[b + 1] * 0.8);
  return out;
}

export interface Music {
  buffer: AudioBuffer;
  volume: number;
  /** Seconds into the music at which the film starts. */
  offset: number;
  /** Seconds of fade at the end. */
  fadeOut: number;
  /** 0..1, how far the music steps back under loud effects. */
  duck: number;
}

export async function renderSound(items: { spec: SoundSpec; at: number }[], duration: number, music?: Music, sampleRate = 48000): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round(duration * sampleRate));
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const add = summing(ctx, ctx.destination);
  for (const { spec, at } of items) {
    if (at >= duration) continue;
    const shot = ctx.createGain();
    add(shot);
    scheduleShot(ctx, shot, spec, Math.max(0, at), Math.max(0, -at));
  }
  const mix = await ctx.startRendering();
  const channels = [mix.getChannelData(0), mix.getChannelData(1)];

  if (music && music.volume > 0 && music.offset < music.buffer.duration) {
    const deck = new OfflineAudioContext(2, length, sampleRate), source = deck.createBufferSource();
    source.buffer = music.buffer;
    source.connect(deck.destination);
    source.start(0, Math.max(0, music.offset));
    const played = await deck.startRendering(), loud = presence(channels, sampleRate), last = loud.length - 1;
    const fadeOut = Math.max(0.01, Math.min(music.fadeOut, duration)), fadeIn = music.offset > 0 ? 0.02 : 0.002;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate, p = Math.min(last, t * 100), b = Math.floor(p), e = loud[b] + (loud[Math.min(last, b + 1)] - loud[b]) * (p - b);
      const edge = Math.min(1, t / fadeIn) * Math.sin(Math.PI / 2 * clamp((duration - t) / fadeOut));
      const gain = music.volume * edge * (1 - clamp(music.duck) * e);
      channels.forEach((c, k) => { c[i] += played.getChannelData(k)[i] * gain; });
    }
  }
  limit(channels, sampleRate, CEILING);
  return mix;
}
