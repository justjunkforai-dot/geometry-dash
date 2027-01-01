import { clamp, smooth } from '../math.ts';
import { material } from './material.ts';
import type { Channels, NoiseColor } from './material.ts';
import { random, seedFor } from './random.ts';
import type { Random } from './random.ts';
import { addGrain, silence } from './synth.ts';
import type { Grain } from './synth.ts';

/** A value that is fixed, or a function of seconds within the shot. */
export type Curve = number | ((t: number) => number);
export type Filter = readonly [type: BiquadFilterType, frequency: Curve, q?: number];

export interface Voice {
  gain?: Curve;
  pan?: Curve;
  /** How much goes to the shared reverb. */
  send?: number;
  filters?: readonly Filter[];
  /** Centre frequency of a four-stage phaser. */
  phaser?: Curve;
  /** Seconds within the shot. The default is the whole shot with a soft start and a fade into the tail. */
  from?: number;
  to?: number;
}

export interface Stage {
  readonly rate: number;
  readonly duration: number;
  /** Duration plus tail. */
  readonly end: number;
  readonly amount: number;
  readonly rand: Random;
  /** Looping noise. */
  bed(color: NoiseColor, voice: Voice): void;
  tone(type: OscillatorType, frequency: Curve, voice: Voice): void;
  /** A sound made ahead of time, starting at `at`. */
  play(at: number, channels: Channels, voice?: Voice): void;
  /** Scatters grains over time. `max` is the densest rate per second, `density` scales it. */
  grains(o: { from?: number; to?: number; max: number; density?: (t: number) => number; grain: (t: number, rand: Random) => Grain }, voice?: Voice): void;
}

/** Points per second in automation curves. Web Audio draws straight lines between them, so this is far above zipper noise. */
const CURVE_RATE = 90;

/**
 * Adds any number of nodes into one. Chrome sums the inputs of a node in no fixed order, and the last bits of a float
 * sum depend on it. In chains of pairs the order is ours, so the same shot gives exactly the same samples. The chains
 * are kept short because the browser walks them recursively.
 */
export function summing(ctx: BaseAudioContext, out: AudioNode): (node: AudioNode) => void {
  const split = (joint: AudioNode): [AudioNode, AudioNode] => { const a = ctx.createGain(), b = ctx.createGain(); a.connect(joint); b.connect(joint); return [a, b]; };
  let rest = out, joint = out, count = 0;
  return (node) => {
    if (count++ % 24 === 0) [joint, rest] = split(rest);
    const next = ctx.createGain();
    node.connect(joint); next.connect(joint);
    joint = next;
  };
}

export interface Board {
  /** A group of sounds with its own level and its own random numbers. */
  stage(name: string, level: number, amount: number): Stage;
  stop(at: number): void;
  onEnd(done: () => void): void;
}

export function board(ctx: BaseAudioContext, dry: AudioNode, wet: AudioNode, o: { when: number; offset: number; duration: number; tail: number; seed: number }): Board {
  const { when, offset, duration } = o, end = duration + o.tail, rate = ctx.sampleRate;
  const sources: AudioScheduledSourceNode[] = [];
  const { noise, seconds } = material(ctx);
  const at = (t: number) => when + Math.max(0, t - offset);
  const fadeOut = Math.min(o.tail * 0.7, 0.7);

  const draw = (param: AudioParam, curve: Curve, from: number, to: number) => {
    if (typeof curve === 'number') { param.value = curve; return; }
    const a = Math.max(from, offset), n = Math.max(2, Math.ceil((to - a) * CURVE_RATE) + 1);
    const points = new Float32Array(n);
    for (let i = 0; i < n; i++) points[i] = curve(a + (to - a) * i / (n - 1));
    param.value = points[0];
    param.setValueCurveAtTime(points, at(a), to - a);
  };

  const addDry = summing(ctx, dry), addWet = summing(ctx, wet);

  // Chrome lets go of nodes without a source, at no fixed time. Silence up to the very end keeps the chain behind them whole.
  const silent = ctx.createConstantSource();
  silent.offset.value = 0;
  silent.connect(dry); silent.connect(wet);
  silent.start(when); silent.stop(when + end - offset);
  sources.push(silent);

  const stage = (name: string, level: number, amount: number): Stage => {
    const rand = random(seedFor(o.seed, name));

    const patch = (source: AudioScheduledSourceNode, v: Voice, from: number, to: number, shape: (t: number) => number) => {
      let node: AudioNode = source;
      const through = (next: AudioNode) => { node.connect(next); node = next; };
      for (const [type, frequency, q = 0.7] of v.filters ?? []) {
        const filter = ctx.createBiquadFilter();
        filter.type = type; filter.Q.value = type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(q) : q;
        if ('buffer' in source) { filter.channelCount = 2; filter.channelCountMode = 'explicit'; }
        draw(filter.frequency, frequency, from, to);
        through(filter);
      }
      if (v.phaser !== undefined) {
        const input = node, sum = ctx.createGain();
        sum.gain.value = 0.7;
        for (let i = 0; i < 4; i++) {
          const pass = ctx.createBiquadFilter();
          pass.type = 'allpass'; pass.Q.value = 0.6;
          draw(pass.frequency, v.phaser, from, to);
          through(pass);
        }
        input.connect(sum); through(sum);
      }
      const gain = ctx.createGain(), g = v.gain ?? 1;
      draw(gain.gain, (t) => level * (typeof g === 'number' ? g : g(t)) * shape(t), from, to);
      through(gain);
      if (v.pan !== undefined) {
        const panner = ctx.createStereoPanner(), pan = v.pan;
        draw(panner.pan, typeof pan === 'number' ? clamp(pan, -1, 1) : (t) => clamp(pan(t), -1, 1), from, to);
        through(panner);
      }
      addDry(node);
      if (v.send) { const send = ctx.createGain(); send.gain.value = v.send; node.connect(send); addWet(send); }
      sources.push(source);
    };

    /** Continuous sounds never start or stop on a hard edge. */
    const sustained = (source: AudioScheduledSourceNode, v: Voice, start: (time: number) => void) => {
      const from = v.from ?? 0, to = Math.min(end, v.to ?? duration + fadeOut);
      if (to <= offset + 0.01 || to <= from) return;
      const shape = v.to === undefined
        ? (t: number) => smooth(from, from + 0.12, t) * (1 - smooth(duration - 0.04, to, t))
        : (t: number) => smooth(from, from + 0.012, t) * (1 - smooth(to - 0.02, to, t));
      patch(source, v, from, to, shape);
      start(at(from)); source.stop(at(to) + 0.01);
    };

    return {
      rate, duration, end, amount, rand,
      bed(color, v) {
        const source = ctx.createBufferSource(), phase = rand() * seconds;
        source.buffer = noise[color]; source.loop = true;
        sustained(source, v, (time) => source.start(time, (phase + Math.max(offset, v.from ?? 0)) % seconds));
      },
      tone(type, frequency, v) {
        const source = ctx.createOscillator();
        source.type = type;
        draw(source.frequency, frequency, v.from ?? 0, Math.max(offset + 0.02, Math.min(end, v.to ?? duration + fadeOut)));
        sustained(source, v, (time) => source.start(time));
      },
      play(time, channels, v = {}) {
        const length = Math.min(channels[0].length / rate, end - time), skip = Math.max(0, offset - time);
        if (length - skip < 0.005) return;
        const source = ctx.createBufferSource(), buffer = ctx.createBuffer(2, channels[0].length, rate);
        channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
        source.buffer = buffer;
        const cut = channels[0].length / rate > length + 0.001;
        patch(source, v, time, time + length, (t) => (cut ? 1 - smooth(time + length - 0.25, time + length, t) : 1));
        source.start(at(time), skip);
        source.stop(at(time) + length - skip);
      },
      grains({ from = 0, to = duration, max, density, grain }, v) {
        if (to <= from) return;
        // Some grains ring on after the last one starts.
        const out = silence(rate, Math.min(to + 1.5, end) - from);
        for (let t = from; ;) {
          t -= Math.log(1 - rand()) / max;
          if (t >= to) break;
          const dense = density ? density(t) : 1;
          const g = grain(t, rand);
          if (rand() < dense) addGrain(out, rate, t - from, g, rand);
        }
        this.play(from, out, v);
      },
    };
  };

  return {
    stage,
    stop(time) { for (const s of sources) try { s.stop(time); } catch { /* not started or already over */ } },
    onEnd(done) {
      let left = sources.length;
      if (!left) done();
      for (const s of sources) s.onended = () => { if (--left === 0) done(); };
    },
  };
}
