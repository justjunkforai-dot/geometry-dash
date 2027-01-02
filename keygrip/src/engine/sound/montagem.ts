import type { Channels } from './material.ts';
import type { Cue } from './phonk.ts';
import { random } from './random.ts';

/**
 * Brazilian phonk, made for cutting pictures to: 144 beats a minute are exactly ten pictures a beat at 24 pictures a second, so every cut can
 * sit on a beat. An 808 that is driven until it growls, the drums of a favela party, a cowbell hook and chopped voices. The melody is our own.
 */
export const MONTAGEM_BPM = 144;
/** What the music does. `gap` is silence but for what still rings, `slam` one blow every two beats. */
export type Gear = 'hook' | 'groove' | 'slam' | 'hush' | 'joke' | 'drop' | 'ride' | 'dark' | 'strut' | 'build' | 'max' | 'veil' | 'gap' | 'suck';
/** Everything in beats. `chop` puts a voice at a beat of the section. */
export interface Section { at: number; to: number; gear: Gear; /** Words that are sung on the hook: one voice for every sixteenth it comes on, over two bars. */ chant?: readonly (readonly [number, string])[]; chops?: { id: string; at: number; pitch?: number; gain?: number; stutter?: number }[] }

const { sin, PI, max, min, exp, tanh, round, floor } = Math, TAU = PI * 2, hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
type Bar = readonly (readonly [number, number])[];
/** A song: four bars of [sixteenth, note], the bass under them, where kick and clap sit, and what plays the hook. All of them run on the same beat, so a film can change its song without moving a cut. */
export interface Song { hook: readonly Bar[]; root: readonly number[]; bass: readonly number[]; kick: readonly number[]; clap: readonly number[]; lead: 'bell' | 'glass' | 'siren'; chords?: readonly (readonly number[])[] }
export type SongId = 'montagem' | 'melodic' | 'turbo';
export const SONGS: Record<SongId, Song> = {
  // A cowbell over the drums of a favela party: tchu, tcha, tcha, tchu-tchu, tcha. A leading tone at the end wants to go home.
  montagem: { lead: 'bell', root: [30, 33, 38, 37], bass: [0, 3, 6, 10, 12], kick: [0, 8, 10], clap: [3, 6, 12], hook: [
    [[0, 66], [3, 66], [6, 69], [8, 68], [10, 66], [12, 61], [14, 64]], [[0, 66], [3, 66], [6, 69], [8, 71], [10, 69], [12, 68], [14, 64]],
    [[0, 66], [3, 66], [6, 73], [8, 71], [10, 69], [12, 71], [14, 69]], [[0, 68], [3, 68], [6, 69], [8, 68], [10, 65], [12, 61], [14, 65]]] },
  // Wistful bells over chords, and a backbeat that hits.
  melodic: { lead: 'glass', root: [30, 38, 33, 28], bass: [0, 3, 6, 8, 11, 14], kick: [0, 3, 8, 10], clap: [4, 12], chords: [[54, 57, 61, 64], [50, 57, 61, 66], [52, 57, 61, 64], [52, 56, 59, 66]], hook: [
    [[0, 61], [3, 66], [6, 64], [8, 61], [10, 59], [12, 61], [14, 57]], [[0, 62], [3, 66], [6, 64], [8, 62], [10, 61], [12, 57], [14, 59]],
    [[0, 61], [3, 64], [6, 69], [8, 68], [10, 64], [12, 61], [14, 59]], [[0, 59], [3, 64], [6, 68], [8, 66], [10, 64], [12, 59], [14, 56]]] },
  // A siren that hangs on half a tone, four kicks to the bar and claps in every gap.
  turbo: { lead: 'siren', root: [30, 30, 31, 29], bass: [0, 2, 6, 8, 10, 14], kick: [0, 4, 8, 12], clap: [3, 6, 11, 14], hook: [
    [[0, 66], [2, 66], [3, 67], [6, 66], [8, 66], [10, 64], [11, 66], [14, 61]], [[0, 66], [2, 66], [3, 67], [6, 66], [8, 69], [10, 67], [11, 66], [14, 64]],
    [[0, 67], [2, 67], [3, 69], [6, 67], [8, 67], [10, 66], [11, 67], [14, 62]], [[0, 65], [2, 65], [3, 66], [6, 65], [8, 73], [10, 69], [11, 66], [14, 65]]] },
};

export function montagem(seconds: number, plan: readonly Section[], R: number, chops: Record<string, Float32Array> = {}, seed = 7, id: SongId = 'montagem', bpm = MONTAGEM_BPM): Channels {
  const { hook: HOOK, root: ROOT, bass: CLAVE, kick: KICKS, clap: CLAPS, lead: LEAD, chords: CHORDS } = SONGS[id];
  const N = round(seconds * R), beat = 60 / bpm, step = beat / 4, rand = random(seed), noise = () => rand() * 2 - 1;
  const bus = () => [new Float32Array(N), new Float32Array(N)] as [Float32Array, Float32Array], drum = bus(), low = bus(), lead = bus(), air = bus(), send = new Float32Array(N), kicks: number[] = [];
  const put = (b: [Float32Array, Float32Array], x: Float32Array, at: number, g = 1, pan = 0, wet = 0) => { const s = round(at * R), l = g * min(1, 1 - pan), r = g * min(1, 1 + pan); for (let i = max(0, -s); i < x.length && s + i < N; i++) { b[0][s + i] += x[i] * l; b[1][s + i] += x[i] * r; if (wet) send[s + i] += x[i] * g * wet; } };
  const make = (len: number, f: (t: number, i: number) => number) => { const x = new Float32Array(round(len * R)); for (let i = 0; i < x.length; i++) x[i] = f(i / R, i); return x; }, kept = new Map<string, Float32Array>(), keep = (k: string, f: () => Float32Array) => { let v = kept.get(k); if (!v) kept.set(k, (v = f())); return v; };
  /** A filter that lets a band through (`mode` 1), everything below (0) or everything above (2). */
  const svf = (x: Float32Array, f: number | ((t: number) => number), q: number, mode: 0 | 1 | 2) => { let a = 0, b = 0; const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) { const c = min(R * 0.45, typeof f === 'number' ? f : f(i / R)), g = Math.tan((PI * c) / R), k = 1 / q, d = 1 / (1 + g * (g + k)), v3 = x[i] - b, v1 = d * a + g * d * v3, v2 = b + g * v1; a = 2 * v1 - a; b = 2 * v2 - b; y[i] = mode === 0 ? v2 : mode === 1 ? v1 * k : x[i] - k * v1 - v2; } return y; };

  // The drums.
  const KICK = keep('kick', () => { let p = 0; return make(0.3, (t) => { p += (TAU * (47 + 210 * exp(-t / 0.014) + 60 * exp(-t / 0.05))) / R; return tanh(3.6 * sin(p) * exp(-t / 0.13)) * (t > 0.26 ? (0.3 - t) / 0.04 : 1) + (t < 0.006 ? noise() * 0.5 * (1 - t / 0.006) : 0); }); });
  const CLAP = keep('clap', () => { const x = make(0.26, (t) => noise() * (t < 0.034 ? exp(-(t % 0.0115) / 0.0035) : exp(-(t - 0.034) / 0.062))), a = svf(x, 1750, 1.1, 1), b = svf(x, 5200, 0.8, 1); return a.map((v, i) => tanh(3.4 * v + 1.3 * b[i])); });
  const RIM = keep('rim', () => make(0.07, (t) => tanh(3 * (sin(TAU * 1720 * t) + 0.7 * sin(TAU * 2510 * t)) * exp(-t / 0.012))));
  const HAT = keep('hat', () => svf(make(0.06, (t) => noise() * exp(-t / 0.014)), 8200, 0.8, 2)), OPEN = keep('open', () => svf(make(0.2, (t) => noise() * exp(-t / 0.07)), 7200, 0.8, 2)), SHAKE = keep('shake', () => svf(make(0.05, (t) => noise() * min(1, t / 0.008) * exp(-t / 0.018)), 6000, 0.7, 2));
  const TOM = (f: number) => keep('tom' + f, () => { let p = 0; return make(0.34, (t) => { p += (TAU * f * (1 + 0.9 * exp(-t / 0.03))) / R; return tanh(2.6 * sin(p) * exp(-t / 0.12)); }); });
  const CRASH = keep('crash', () => { const x = svf(make(1.9, (t) => noise() * exp(-t / 0.55)), 4200, 0.7, 2); return x.map((v) => tanh(1.5 * v)); }), BOOM = keep('boom', () => { let p = 0; return make(1.5, (t) => { p += (TAU * (34 + 70 * exp(-t / 0.12))) / R; return tanh(3 * sin(p) * exp(-t / 0.5)); }); });

  /** The bass: a sine that is driven until it growls. What a phone cannot play is heard through its overtones. */
  const bass = (m: number, len: number, from = m, grit = 1) => keep(`b${m}/${len.toFixed(3)}/${from}/${grit}`, () => { let p = 0; const x = make(len, (t) => { const f = hz(m + (from - m) * exp(-t / 0.035)) * (1 + 0.7 * exp(-t / 0.012)); p += (TAU * f) / R; const e = min(1, t / 0.002) * min(1, (len - t) / 0.018), d = (3.2 + 7 * exp(-t / 0.09)) * grit, s = sin(p) + 0.22 * sin(2 * p + 0.6); return tanh(d * s) * e; }), h = svf(svf(x, 190, 0.8, 2), (t) => 900 + 3200 * exp(-t / 0.07), 0.9, 0), b = svf(x, 150, 0.7, 0); return x.map((_, i) => b[i] * 0.95 + tanh(2.4 * h[i]) * 0.5 * grit); });
  /** The bell of a cow, tuned. */
  const bell = (m: number) => keep('c' + m, () => { const f = hz(m), a = TAU * f, b = TAU * f * 1.504, sq = (p: number, n: number) => { let s = 0; for (let k = 1; k <= n; k += 2) s += sin(p * k) / k; return s; }, na = floor(9000 / f), nb = floor(9000 / (f * 1.5)), x = make(0.42, (t) => (sq(a * t, na) + 0.62 * sq(b * t, nb)) * (0.7 * exp(-t / 0.03) + 0.45 * exp(-t / 0.15))); return svf(x, max(700, f * 1.7), 0.75, 1).map((v) => tanh(4.2 * v)); });
  /** A music box made of glass, two octaves of it. */
  const glass = (m: number) => keep('q' + m, () => { const a = TAU * hz(m); return make(0.9, (t) => tanh(1.6 * ((sin(a * t + 2.6 * sin(a * 2 * t) * exp(-t / 0.06)) * 0.8 + sin(a * 4.01 * t) * 0.28 * exp(-t / 0.05)) * exp(-t / 0.24) * min(1, t / 0.0015)))); });
  /** A siren: it slides into every note and shakes. */
  const siren = (m: number, len = 0.19) => keep(`w${m}/${len}`, () => { let p = 0; const x = make(len + 0.03, (t) => { p += (TAU * hz(m + 1.6 * exp(-t / 0.02) + 0.28 * sin(TAU * 7.5 * t))) / R; let v = 0; for (let k = 1; k * hz(m) < 9500; k++) v += (sin(p * k) / k) * (k % 2 ? 1 : 0.5); return v * min(1, t / 0.003) * (t > len ? exp(-(t - len) / 0.008) : 1); }); return svf(x, (t) => 2600 + 3800 * exp(-t / 0.05), 2.4, 0).map((v) => tanh(2.4 * v)); });
  /** What sings the hook, one octave above where it is written. */
  const sing = (m: number) => LEAD === 'bell' ? bell(m + 12) : LEAD === 'glass' ? glass(m + 12) : siren(m + 12);
  /** A chord that fills the back of the room. */
  const chord = (notes: readonly number[], len: number) => keep(`h${notes.join()}/${len.toFixed(2)}`, () => { const x = new Float32Array(round(len * R)); for (const [q, m] of notes.entries()) for (const d of [-0.09, 0.08]) { const f = hz(m + d), ph = q * 2.1 + d * 30; for (let i = 0; i < x.length; i++) { const t = i / R; let v = 0; for (let k = 1; k < 9; k++) v += sin(TAU * f * k * t + ph * k) / k; x[i] += v * 0.1 * min(1, t / 0.02) * min(1, (len - t) / 0.06); } } return svf(x, 2400, 0.8, 0).map((v) => tanh(1.6 * v)); });
  /** A short, wide saw that falls into its note. */
  const stab = (m: number, len = 0.15) => keep(`s${m}/${len}`, () => { const D = [-0.13, -0.05, 0, 0.06, 0.12], ph = D.map((_, i) => i * 1.7); const n = floor(8500 / hz(m)), x = make(len + 0.05, (t) => { let s = 0; D.forEach((d, j) => { ph[j] += (TAU * hz(m + d + 1.1 * exp(-t / 0.011))) / R; for (let k = 1; k <= n; k += j === 2 ? 1 : 2) s += sin(ph[j] * k) / k; }); return s * 0.42 * min(1, t / 0.002) * (t > len ? exp(-(t - len) / 0.012) : 1); }); return svf(x, (t) => 1500 + 6000 * exp(-t / 0.05), 1.3, 0).map((v) => tanh(2.2 * v)); });
  const growl = (m: number, len: number) => keep(`g${m}/${len}`, () => { let p = 0, q = 0; const x = make(len, (t) => { p += (TAU * hz(m)) / R; q += (TAU * hz(m) * 0.5) / R; const w = 0.5 + 0.5 * sin(TAU * 4.8 * t); return tanh(4 * sin(p + (1.5 + 4.5 * w) * sin(q))) * min(1, t / 0.03) * min(1, (len - t) / 0.08); }); return svf(x, (t) => 260 + 1500 * (0.5 + 0.5 * sin(TAU * 4.8 * t)) ** 2, 2.2, 0).map((v) => tanh(1.8 * v)); });
  /** A voice, faster and higher or slower and deeper, and as hard as everything else. */
  const voice = (id: string, pitch: number) => keep(`v${id}/${pitch}`, () => { const v = chops[id]; if (!v) return new Float32Array(1); const k = 2 ** (pitch / 12), x = make(v.length / R / k, (_, i) => { const u = i * k, j = floor(u); return (v[j] ?? 0) + ((v[j + 1] ?? 0) - (v[j] ?? 0)) * (u - j); }); return svf(x, 170, 0.7, 2).map((s) => tanh(3.2 * s)); });
  /** The same voice as an instrument: what the mouth does shapes a wide saw that holds the note of the hook. Under it the voice itself, so that the word is understood. */
  const sungOn = (id: string, m: number, len: number) => keep(`u${id}/${m}/${len.toFixed(3)}`, () => {
    const v = chops[id]; if (!v) return new Float32Array(1); const n = round(len * R), word = new Float32Array(n), k = min(1.35, max(1, v.length / n)); for (let i = 0; i < n; i++) { const u = i * k, j = floor(u); word[i] = (v[j] ?? 0) * min(1, (n - i) / 400); }
    const D = [-0.14, 0, 0.13], ph = [0, 2, 4], f = D.map((d) => hz(m + d)), car = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / R; D.forEach((_, q) => { ph[q] += (TAU * f[q] * 2 ** ((0.9 * exp(-t / 0.014)) / 12)) / R; const x = (ph[q] / TAU) % 1; car[i] += (x * 2 - 1) * 0.5; }); car[i] += noise() * 0.16; }
    const out = new Float32Array(n), B = 15; for (let b = 0; b < B; b++) { const c = 190 * (7600 / 190) ** (b / (B - 1)), a = svf(word, c, 5, 1), q = svf(car, c, 5, 1); let e = 0; for (let i = 0; i < n; i++) { const w = Math.abs(a[i]); e += (w - e) * (w > e ? 0.02 : 0.0022); out[i] += q[i] * e * (1 + b * 0.16); } }
    const hp = svf(word, 260, 0.7, 2); return out.map((o, i) => tanh(7 * o) * 0.8 + tanh(3.5 * hp[i]) * 0.34);
  });
  /** A short scream of a synthesizer, high up, that falls off a cliff. */
  const screech = keep('screech', () => { let p = 0, q = 0; const x = make(0.2, (t) => { const f = 2300 * exp(-t / 0.16) + 500; p += (TAU * f) / R; q += (TAU * f * 1.41) / R; return tanh(3 * sin(p + 2.8 * sin(q))) * min(1, t / 0.002) * exp(-t / 0.09); }); return svf(x, 900, 0.7, 2); });
  const SNARE = keep('snare', () => { const x = svf(make(0.16, (t) => noise() * exp(-t / 0.045)), 2600, 0.7, 1); return x.map((v, i) => tanh(3 * v + 1.6 * sin(TAU * 205 * (i / R)) * exp(-i / R / 0.03))); });
  const riser = (len: number) => { let p = 0; const n = svf(make(len, (t) => noise() * (t / len) ** 2), (t) => 500 + 7500 * (t / len) ** 2, 1.6, 1), s = make(len, (t) => { p += (TAU * hz(54 + 24 * (t / len) ** 1.6)) / R; let v = 0; for (let k = 1; k < 9; k++) v += sin(p * k) / k; return v * 0.35 * (t / len) ** 1.5; }); return n.map((v, i) => v * 1.5 + s[i] * 0.6); };
  const hit = (at: number, k = 1) => { put(low, BOOM, at, 0.9 * k); put(air, CRASH, at, 0.34 * k, 0, 0.3); };

  for (const s of plan) {
    if (s.at * beat >= seconds) continue;
    const t0 = s.at * beat, steps = round((min(s.to, seconds / beat) - s.at) * 4), g = s.gear, end = s.to * beat;
    for (const c of s.chops ?? []) { const x = voice(c.id, c.pitch ?? 0), at = t0 + c.at * beat, n = c.stutter ?? 1; if (n > 1) { const cut = x.slice(0, round(step * R * 0.94)); cut.forEach((_, i) => { const q = cut.length - i; if (q < 300) cut[i] *= q / 300; }); for (let i = 0; i < n - 1; i++) put(lead, cut, at + i * step, (c.gain ?? 0.55) * (0.75 + 0.25 * (i / n)), i % 2 ? 0.25 : -0.25, 0.12); put(lead, x, at + (n - 1) * step, c.gain ?? 0.55, 0, 0.25); } else put(lead, x, at, c.gain ?? 0.55, 0, 0.2); }
    if (['hook', 'drop', 'max', 'strut', 'ride'].includes(g)) hit(t0, g === 'ride' ? 0.5 : g === 'hook' ? 0.8 : 1);
    if (g === 'dark') hit(t0, 1.1);
    if (g === 'build') put(air, riser(end - t0 - 0.02), t0, 0.5, 0, 0.2);
    if (g === 'suck') { const c = CRASH.slice(0, round((end - t0) * R)).reverse(); put(air, c, t0, 0.6); put(air, riser(end - t0), t0, 0.35); }
    for (let i = 0; i < steps; i++) {
      const t = t0 + i * step, k = i % 16, bar = floor(i / 16) % 4, u = i / steps, root = ROOT[bar], kick = (v = 1) => { put(drum, KICK, t, 1.05 * v); kicks.push(t); }, clap = (v = 1) => put(drum, CLAP, t, 0.62 * v, 0, 0.1), full = g === 'drop' || g === 'max', next = (list: readonly number[]) => { const j = list.indexOf(k); return ((list[j + 1] ?? 16) - k) * step; };
      // Drums of a favela: tchu, tcha, tcha, tchu-tchu, tcha.
      if (g === 'hook' || g === 'groove' || full || g === 'ride') { if (KICKS.includes(k) || (full && k === 4 && !CLAPS.includes(4)) || (g === 'max' && k === 14 && !CLAPS.includes(14))) kick(KICKS.includes(k) ? 1 : 0.8); if (CLAPS.includes(k)) clap(k === 12 ? 1.1 : 0.95); if (CHORDS && k === 0) put(lead, chord(CHORDS[bar], step * 15.5), t, full ? 0.34 : 0.26, 0, 0.2); if (k === 15 && bar % 2) clap(0.45); if (k % 4 === 2) put(drum, OPEN, t, full ? 0.44 : 0.3, 0.15); put(drum, SHAKE, t, (k % 2 ? 0.17 : 0.28) * (full ? 1.3 : 1), -0.3); if (full && (k === 7 || k === 11 || k === 13)) put(drum, RIM, t, 0.22, 0.4); if (bar === 3 && k >= 12) { put(drum, TOM(k < 14 ? 150 : 108), t, 0.5, k % 2 ? 0.3 : -0.3); if (full) { put(drum, SNARE, t, 0.5 + 0.12 * (k - 12)); put(drum, SNARE, t + step / 2, 0.36 + 0.12 * (k - 12)); } } if (full && (k === 2 || k === 7 || k === 13) && bar % 2 === (k === 7 ? 0 : 1)) put(lead, screech, t, 0.2, k === 7 ? 0.5 : -0.5, 0.3); if (g === 'max' && k % 2 === 0) { put(drum, HAT, t, 0.3, 0.3); put(drum, HAT, t + step, 0.2, -0.3); } if (g === 'max' && (k === 0 || k === 10)) put(lead, growl(root + 12, step * 3.2), t, 0.34); }
      if (s.chant) for (const [at, id] of s.chant) if (at === i % 32) { const near = HOOK[bar].reduce((a, b) => (Math.abs(b[0] - k) < Math.abs(a[0] - k) ? b : a)), after = s.chant.map((c) => c[0]).filter((a) => a > at)[0] ?? 32; put(lead, sungOn(id, near[1], min(0.5, (after - at) * step * 0.96)), t, 1.5, 0, 0.16); }
      if (g === 'strut') { if (k % 4 === 0) kick(); if (k === 4 || k === 12) clap(1.1); if (k % 4 === 2) put(drum, HAT, t, 0.34, 0.2); }
      if (g === 'slam' && i % 8 === 0) { hit(t, 0.7 + 0.5 * u); kick(1.15); put(low, bass(30 + [0, 0, 1, 3][min(3, i >> 3)], beat * 1.1, 42), t, 0.8); } if (g === 'slam' && i >= 24) clap(0.25 + 0.7 * ((i - 24) / 8));
      if (g === 'hush') { if (k === 0 || k === 3) put(drum, TOM(62), t, k ? 0.45 : 0.7); if (k === 0) put(low, bass(30, beat * 3.2, 30, 0.55), t, 0.5); }
      if (g === 'joke') { if (k % 8 === 0) kick(0.7); if (k % 8 === 4) clap(0.7); if (k % 4 === 2) put(drum, HAT, t, 0.3); }
      if (g === 'dark') { if (k === 0 || k === 7 || k === 10) kick(1.1); if (k === 8) { clap(1.2); put(drum, TOM(84), t, 0.6); } if (k % 2 === 0) put(drum, HAT, t, 0.16, k % 4 ? 0.3 : -0.3); if (k === 0) { put(low, bass(30, beat * 2.6, 42), t, 0.72); put(lead, growl(42, beat * 2.4), t, 0.3, 0, 0.1); } if (k === 10) { put(low, bass(29, beat * 1.4, 30), t, 0.72); put(lead, growl(41, beat * 1.4), t, 0.3, 0, 0.1); } if (k === 14) put(lead, bell(78), t, 0.3, 0.3, 0.4); }
      if (g === 'build') { const every = u < 0.5 ? 4 : u < 0.75 ? 2 : 1; if (i % every === 0) clap(0.35 + 0.6 * u); if (u < 0.75 && k % 4 === 0) kick(0.8); if (k % 4 === 0) put(low, bass(30 + (u > 0.5 ? 1 : 0), beat * 0.7, 30, 0.8), t, 0.55 * (1 - 0.4 * u)); }
      // The bass walks with the hook.
      if (g === 'hook' || g === 'groove' || full || g === 'ride' || g === 'strut') { const at = g === 'strut' ? [0, 3, 6, 8, 11, 14] : CLAVE; if (at.includes(k)) { const j = at.indexOf(k), up = bar === 3 && j === at.length - 1 ? 12 : j === 3 ? 7 : 0, m = root + (root > 34 ? -up : up); put(low, bass(m, next(at) * (g === 'groove' ? 0.72 : 0.9), j === 0 ? m + 12 : m - (j === 4 ? 5 : 0), g === 'max' ? 1.7 : full ? 1.3 : 1), t, g === 'groove' ? 0.66 : 0.78); } }
      const n = HOOK[bar].find((q) => q[0] === k)?.[1];
      if (n !== undefined) {
        if (g === 'hook') put(lead, sing(n), t, 0.46, k % 4 ? 0.18 : -0.18, 0.22);
        if (full || g === 'strut') { const back = s.chant ? 0.6 : 1; put(lead, sing(n), t, 0.5 * back, k % 4 ? 0.3 : -0.3, 0.2); put(lead, stab(n), t, (g === 'strut' ? 0.2 : 0.42) * back * back, 0, 0.14); put(lead, stab(n - 12), t, 0.24 * back); }
        if (g === 'max') { put(lead, stab(n + 12, 0.11), t, 0.26, 0.3, 0.2); if (i >= steps / 2) put(lead, sing(n + 12), t, 0.16, -0.3, 0.3); }
        if (g === 'ride' && bar % 2) put(lead, sing(n), t, 0.3, 0.2, 0.3);
        if (g === 'joke') put(lead, sing(n), t, 0.5, 0, 0.25);
        if (g === 'veil') { put(lead, sing(n - (LEAD === 'bell' ? 12 : 0)), t, 0.34, 0, 0.55); if (k === 0) { put(low, bass(root, beat * 3, root, 0.5), t, 0.5); if (CHORDS) put(lead, chord(CHORDS[bar], step * 15.5), t, 0.34, 0, 0.35); } if (k === 12) put(drum, CLAP, t, 0.25, 0, 0.4); }
        if (g === 'build' && u < 0.9) put(lead, stab(n, 0.07), t, 0.12 + 0.25 * u, 0, 0.3);
      }
    }
    if (g === 'gap') { /* only what still rings */ }
  }
  // Everything that rings gives way to the kick, for a moment.
  const duck = new Float32Array(N).fill(1); for (const k of kicks) { const a = round(k * R), n = round(0.17 * R); for (let i = 0; i < n && a + i < N; i++) duck[a + i] = min(duck[a + i], 0.25 + 0.75 * (i / n) ** 0.8); }
  // A gap is a gap: the tails are cut too, or the next blow is no surprise.
  const open = new Float32Array(N).fill(1); for (const s of plan) if (s.gear === 'gap') { const a = round(s.at * beat * R), b = round(s.to * beat * R); for (let i = a; i < b && i < N; i++) open[i] = max(0, 1 - (i - a) / (0.05 * R)); }
  // The room.
  const rooms = [0, 1].map((c) => { const out = new Float32Array(N); for (const [d, g] of [[1557 + c * 23, 0.79], [1617 + c * 29, 0.77], [1491 + c * 19, 0.8], [1422 + c * 31, 0.81]] as const) { const q = new Float32Array(round(d * 1.9)); let p = 0, lp = 0; for (let i = 0; i < N; i++) { const y = q[p]; lp += (y - lp) * 0.42; q[p] = send[i] + lp * g; p = (p + 1) % q.length; out[i] += y * 0.25; } } for (const d of [225, 556]) { const q = new Float32Array(d + c * 11); let p = 0; for (let i = 0; i < N; i++) { const y = q[p], x = out[i]; q[p] = x + y * 0.5; p = (p + 1) % q.length; out[i] = y - x * 0.5; } } return svf(out, 320, 0.7, 2); });
  // First the low end is pressed against the wall together with the drums, then everything once more, gently.
  return [0, 1].map((c) => { const y = new Float32Array(N); for (let i = 0; i < N; i++) { const w = 1.7 * (drum[c][i] * 0.95 + low[c][i] * 0.62 * duck[i]), b = 0.62 * tanh(w) + 0.38 * max(-0.85, min(0.85, w)); y[i] = tanh(1.15 * (b * 0.66 + (lead[c][i] * 1.18 + air[c][i] * 0.8 + rooms[c][i] * 0.7) * (0.4 + 0.6 * duck[i]))) * open[i]; } return y; }) as unknown as Channels;
}

/** A plan for a film that has none. With cues the music turns where the story turns: a hush is silence, a drop hits with everything. Without them it grips at once, holds its breath halfway and comes back harder. */
export function arrange(seconds: number, cues?: readonly Cue[]): Section[] {
  const beats = (seconds * MONTAGEM_BPM) / 60, GEAR = { tense: 'dark', hush: 'gap', drop: 'max', tender: 'veil' } as const, told = (cues ?? []).filter((c) => c.at >= 0 && c.at < seconds).sort((a, b) => a.at - b.at);
  if (told.length) { const last = told.filter((c, i) => c.at !== told[i + 1]?.at), from = last[0].at > 0 ? [{ at: 0, gear: 'hook' as Gear }] : [], all = [...from, ...last.map((c) => ({ at: (c.at * MONTAGEM_BPM) / 60, gear: GEAR[c.mood] as Gear }))]; return all.map((c, i) => ({ ...c, to: all[i + 1]?.at ?? beats })); }
  const bars = floor(beats / 4); if (bars < 8) return [{ at: 0, to: beats, gear: 'hook' }];
  // Parts in bars: hook, build, drop, something darker, build, everything. What is left over goes to the two drops.
  const a = max(2, round(bars * 0.22)), b = max(2, round(bars * 0.26)), c = max(1, round(bars * 0.12)), at = [0, a, a + 1, a + 1 + b, a + 1 + b + c, a + 2 + b + c].map((v) => v * 4), gear: Gear[] = ['hook', 'build', 'drop', 'dark', 'build', 'max'], out: Section[] = [];
  gear.forEach((g, i) => { const to = at[i + 1] ?? beats; if (g === 'build') out.push({ at: at[i], to: to - 1, gear: g }, { at: to - 1, to, gear: 'gap' }); else out.push({ at: at[i], to, gear: g }); }); return out;
}
