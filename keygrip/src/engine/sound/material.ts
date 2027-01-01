import { random } from './random.ts';

/** Raw material shared by every shot: looping noise and a reverb impulse, made once per sample rate. */

export type Channels = [Float32Array, Float32Array];
export type NoiseColor = 'white' | 'pink' | 'brown';
export interface Material { noise: Record<NoiseColor, AudioBuffer>; seconds: number; reverb: AudioBuffer }

const SECONDS = 6;

function colored(color: NoiseColor, length: number, seed: number, rate: number): Float32Array {
  const rand = random(seed), out = new Float32Array(length);
  // Brown noise levels off at 40 Hz. Below that it only eats headroom that no speaker gives back.
  const keep = Math.exp(-2 * Math.PI * 40 / rate);
  let a = 0, b = 0, c = 0, brown = 0;
  for (let i = 0; i < length; i++) {
    const w = rand() * 2 - 1;
    if (color === 'white') out[i] = w;
    else if (color === 'pink') {
      a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913;
      out[i] = a + b + c + w * 0.1848;
    } else out[i] = brown = brown * keep + w;
  }
  return out;
}

/** Folds the end over the beginning so the loop has no seam, and brings every colour to the same loudness. */
function loop(source: Float32Array, length: number): Float32Array {
  const out = source.slice(0, length), fold = source.length - length;
  for (let i = 0; i < fold; i++) {
    const t = (i / fold) * Math.PI / 2;
    out[i] = source[i] * Math.sin(t) + source[length + i] * Math.cos(t);
  }
  let sum = 0;
  for (const v of out) sum += v * v;
  const gain = 0.25 / Math.sqrt(sum / length);
  for (let i = 0; i < length; i++) out[i] *= gain;
  return out;
}

/** A large, dark hall: a few early reflections, then a dense tail that loses its top end as it fades. */
function hall(sampleRate: number): Channels {
  const length = Math.round(sampleRate * 2.6);
  return [1, 2].map((seed) => {
    const rand = random(seed * 7919), out = new Float32Array(length);
    let low = 0, rumble = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const cutoff = 700 + 7500 * Math.exp(-t / 0.35);
      low += (rand() * 2 - 1 - low) * (1 - Math.exp(-2 * Math.PI * cutoff / sampleRate));
      rumble += (low - rumble) * (1 - Math.exp(-2 * Math.PI * 110 / sampleRate));
      const build = Math.min(1, Math.max(0, (t - 0.012) / 0.03));
      out[i] = (low - rumble) * build * Math.exp(-t / 0.42) * (1 - i / length);
    }
    for (let k = 0; k < 9; k++) out[Math.round((0.009 + 0.06 * rand() ** 1.4) * sampleRate)] += (rand() < 0.5 ? -1 : 1) * 0.5 * (1 - k / 12);
    return out;
  }) as Channels;
}

const cache = new Map<number, Material>();

export function material(ctx: BaseAudioContext): Material {
  const rate = ctx.sampleRate;
  const known = cache.get(rate);
  if (known) return known;
  const buffer = (channels: Channels) => {
    const b = ctx.createBuffer(2, channels[0].length, rate);
    channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    return b;
  };
  const length = SECONDS * rate, fold = Math.round(rate * 0.25);
  const noise = (color: NoiseColor, seed: number) => buffer([loop(colored(color, length + fold, seed, rate), length), loop(colored(color, length + fold, seed + 1, rate), length)]);
  const made: Material = { noise: { white: noise('white', 11), pink: noise('pink', 21), brown: noise('brown', 31) }, seconds: SECONDS, reverb: buffer(hall(rate)) };
  cache.set(rate, made);
  return made;
}
