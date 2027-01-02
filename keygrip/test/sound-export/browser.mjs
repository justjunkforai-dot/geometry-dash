/**
 * Renders every sound and encodes real files in headless Chromium, then checks the results from the outside with
 * ffprobe and ffmpeg. Run with: node test/sound-export/browser.mjs [sound|export]. Files stay in test-output/sound-export.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { truePeakOf } from '../../src/engine/sound/limiter.ts';
import { OUT, open, readSound } from './harness.mjs';

const run = promisify(execFile), RATE = 48000, only = process.argv[2];
let failed = 0;
const check = (ok, text) => { if (!ok) failed++; console.log(`${ok ? '  ok  ' : ' FAIL '} ${text}`); };
const decibels = (v) => 20 * Math.log10(Math.max(v, 1e-9));
const split = (x) => [0, 1].map((c) => Float32Array.from({ length: x.length / 2 }, (_, i) => x[i * 2 + c]));
const level = (x, from, to) => { let sum = 0; const a = Math.max(0, Math.round(from * RATE)) * 2, b = Math.min(x.length, Math.round(to * RATE) * 2); for (let i = a; i < b; i++) sum += x[i] * x[i]; return Math.sqrt(sum / Math.max(1, b - a)); };

async function loudness(name) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', join(OUT, name), '-af', 'ebur128', '-f', 'null', '-']);
  return Number(stderr.slice(stderr.lastIndexOf('Integrated')).match(/I:\s+(-?[\d.]+)/)[1]);
}

/** The moment with the steepest rise in level. */
function onset(x, from, to) {
  let best = 0, at = 0;
  for (let t = from; t < to; t += 0.002) {
    const rise = level(x, t, t + 0.012) - level(x, t - 0.012, t);
    if (rise > best) { best = rise; at = t; }
  }
  return at;
}

async function sounds({ call, page, problems }) {
  const ids = await call('ids'), D = 6, start = Date.now();
  await call('library', ids, D, '');
  const once = Date.now() - start;
  await call('library', ids, D, '-again');
  console.log(`\nSound: ${ids.length} effects, ${D} s each, ${(once / ids.length).toFixed(0)} ms per render (4 at a time)`);

  const all = await Promise.all(ids.map(async (id) => {
    const x = readSound(`${id}.f32`), y = readSound(`${id}-again.f32`);
    let difference = 0, apart = -1, finite = x.length === y.length;
    for (let i = 0; i < x.length; i++) { if (!Number.isFinite(x[i])) finite = false; const d = Math.abs(x[i] - y[i]); if (d && apart < 0) apart = i; difference = Math.max(difference, d); }
    return { id, finite, difference, apart, peak: decibels(truePeakOf(split(x))), lufs: await loudness(`${id}.f32`), edge: Math.max(level(x, 0, 0.002), level(x, D + 1.598, D + 1.6)) };
  }));
  for (const r of all) console.log(`        ${r.id.padEnd(13)} ${r.lufs.toFixed(1).padStart(6)} LUFS  ${r.peak.toFixed(1).padStart(6)} dBTP`);
  const worst = (pick, f = Math.max) => f(...all.map(pick)), name = (test) => all.filter(test).map((r) => r.id).join(', ') || 'none';
  check(all.every((r) => r.finite), 'every sample is a finite number');
  check(worst((r) => r.peak) <= -0.5, `loudest true peak is ${worst((r) => r.peak).toFixed(2)} dBTP`);
  check(all.every((r) => r.lufs > -36 && r.lufs < -13), `loudness runs from ${worst((r) => r.lufs, Math.min)} to ${worst((r) => r.lufs)} LUFS, outside the range: ${name((r) => !(r.lufs > -36 && r.lufs < -13))}`);
  check(worst((r) => r.difference) === 0, `two runs are identical to the last bit, except: ${all.filter((r) => r.difference).map((r) => `${r.id} (up to ${r.difference.toExponential(1)} from ${(r.apart / 2 / RATE).toFixed(4)} s)`).join(', ') || 'none'}`);
  check(all.every((r) => r.edge < 0.003), `first and last 2 ms are silent, except: ${name((r) => r.edge >= 0.003)}`);

  for (const [id, times] of Object.entries({ confetti: [0.08], explosion: [0.28], shatter: [0.3], shockwave: [0.3], reveal: [0.5], lightning: [0.22, 0.55, 0.62] })) {
    const x = readSound(`${id}.f32`);
    // A single hit must be the steepest rise of the whole shot; lightning strikes are looked up one by one.
    const off = times.map((p) => (onset(x, times.length > 1 ? p * D - 0.18 : 0.03, times.length > 1 ? p * D + 0.18 : D) - p * D) * 1000);
    check(off.every((ms) => Math.abs(ms) <= 60), `${id} hits ${off.map((ms) => `${ms.toFixed(0)} ms`).join(', ')} from the picture`);
  }
  const frozen = readSound('freeze.f32');
  check(level(frozen, 0.68 * D, 0.72 * D) > 2.5 * level(frozen, 0.3 * D, 0.5 * D) && level(frozen, 0.9 * D, 0.95 * D) < 0.5 * level(frozen, 0.68 * D, 0.72 * D), 'freeze swells to 0.7 and lets go');

  await Promise.all(['still', 'slow', 'ease', 'snap', 'whip'].map((k) => call('sound', `camera-${k}.f32`, k, 5, [])));
  const camera = Object.fromEntries(['still', 'slow', 'ease', 'snap', 'whip'].map((k) => [k, readSound(`camera-${k}.f32`)]));
  check(decibels(level(camera.slow, 1, 4)) < -38, `a slow move is barely audible (${decibels(level(camera.slow, 1, 4)).toFixed(0)} dB)`);
  check(level(camera.ease, 2, 3) > 4 * level(camera.ease, 0.1, 0.5), 'an eased move swells in the middle');
  check(Math.abs(onset(camera.snap, 2.7, 3.4) - 3) < 0.06, `a hard stop thumps at ${onset(camera.snap, 2.7, 3.4).toFixed(2)} s (stop at 3.00 s)`);
  const [left, right] = split(camera.ease).map((c) => { let a = 0, b = 0; for (let i = 0; i < c.length; i++) if (i < 2.4 * RATE) a += c[i] ** 2; else if (i > 2.6 * RATE) b += c[i] ** 2; return [a, b]; });
  check(left[0] > 1.3 * right[0] && right[1] > 1.3 * left[1], `the sound crosses from left to right (${(10 * Math.log10(left[0] / right[0])).toFixed(1)} dB, then ${(10 * Math.log10(left[1] / right[1])).toFixed(1)} dB)`);

  for (const d of [0.5, 1, 15]) {
    await call('sound', `short-${d}.f32`, 'ease', d, [{ id: 'explosion', amount: 1 }, { id: 'storm', amount: 1 }, { id: 'lightning', amount: 1.5 }, { id: 'nonsense', amount: 1 }]);
    const x = readSound(`short-${d}.f32`), peak = decibels(truePeakOf(split(x)));
    check(x.every(Number.isFinite) && peak <= -0.9, `three loud effects at once in a ${d} s shot peak at ${peak.toFixed(2)} dBTP`);
  }

  await call('offset', 'from-middle.f32', 'ease', 6, [{ id: 'disintegrate', amount: 1 }], 3);
  await call('sound', 'whole.f32', 'ease', 6, [{ id: 'disintegrate', amount: 1 }]);
  const whole = readSound('whole.f32').subarray(3.3 * RATE * 2), middle = readSound('from-middle.f32').subarray(0.3 * RATE * 2);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < RATE * 4; i++) { ab += whole[i] * middle[i]; aa += whole[i] ** 2; bb += middle[i] ** 2; }
  check(ab / Math.sqrt(aa * bb) > 0.9, `playing from the middle matches the whole shot (correlation ${(ab / Math.sqrt(aa * bb)).toFixed(3)})`);

  await call('sound', 'ducked.f32', 'still', 6, [{ id: 'explosion', amount: 1 }], { length: 6, music: {} });
  await call('sound', 'plain.f32', 'still', 6, [{ id: 'explosion', amount: 1 }], { length: 6, music: { duck: 0 } });
  const tone = (x, at) => { let re = 0, im = 0; const n = RATE / 4; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * 330 * i / RATE, v = x[(at * RATE + i) * 2 + 1]; re += v * Math.cos(a); im += v * Math.sin(a); } return Math.hypot(re, im) / n; };
  const ducked = readSound('ducked.f32'), plain = readSound('plain.f32'), dip = decibels(tone(ducked, 1.75) / tone(plain, 1.75));
  check(dip < -4 && Math.abs(decibels(tone(ducked, 0.25) / tone(plain, 0.25))) < 1, `music steps back ${(-dip).toFixed(1)} dB under the explosion and not before`);
  check(level(ducked, 5.995, 6) < 0.01 && decibels(truePeakOf(split(ducked))) <= -0.9, 'music fades out at the end and the mix stays below -1 dBTP');

  for (const { id, bpm } of await call('scores')) {
    const r = await call('score', id, 24, 3, `score-${id}.f32`), x = readSound(`score-${id}.f32`), lufs = await loudness(`score-${id}.f32`), ratio = r.bpm / bpm;
    check(x.every(Number.isFinite) && decibels(truePeakOf(split(x))) <= -1 && lufs > -18 && lufs < -14, `score ${id}: ${lufs} LUFS, peak ${decibels(truePeakOf(split(x))).toFixed(1)} dBTP, rendered in ${r.ms.toFixed(0)} ms`);
    check([0.5, 1, 2].some((m) => Math.abs(ratio - m) < 0.01), `its beat is heard at ${r.bpm.toFixed(2)} BPM (written at ${bpm})`);
    check(level(x, 0, 0.02) > 0.01 && level(x, 23.98, 24) < 0.001 && level(x, 21.5, 22.5) > 0.002, 'it starts on the first sample, rings out and ends in silence');
    await call('score', id, 24, 3, 'again.f32'); await call('score', id, 24, 4, 'other.f32');
    const again = readSound('again.f32'), other = readSound('other.f32');
    check(x.every((v, i) => v === again[i]) && x.some((v, i) => v !== other[i]), 'the same seed repeats it, another seed varies it');
  }
  // A story for pieces that were not written for one, held against the same seconds without it, and for one that plays it.
  const story = [{ at: 4, mood: 'hush' }, { at: 7, mood: 'drop' }], share = (x, y, from, to) => decibels(level(x, from, to) / level(y, from, to));
  for (const id of ['pulse', 'drift', 'swagger', 'lift']) {
    await call('score', id, 12, 3, 'again.f32'); await call('score', id, 12, 3, 'empty.f32', []); await call('score', id, 12, 3, 'told.f32', story);
    const plain = readSound('again.f32'), empty = readSound('empty.f32'), told = readSound('told.f32'), held = share(told, plain, 1, 3.9), hush = decibels(level(told, 4.35, 6)), back = share(told, plain, 7.1, 9);
    check(plain.every((v, i) => v === empty[i]), `score ${id}: an empty story changes nothing`);
    check(held < -2 && hush < -45 && Math.abs(back) < 0.5, `score ${id}: holds back (${held.toFixed(1)} dB), falls silent (${hush.toFixed(0)} dB) and returns in full (${back.toFixed(1)} dB)`);
  }
  for (const id of ['phonk', 'funk']) {
    await call('score', id, 12, 3, 'told.f32', story);
    const told = readSound('told.f32'), hush = decibels(level(told, 4.35, 6)), rise = decibels(level(told, 7, 9) / level(told, 1, 3.9)), first = told.findIndex((v, i) => i >= 6.99 * RATE * 2 && Math.abs(v) > 0.05) / 2 / RATE;
    check(hush < -45 && rise > 2 && Math.abs(first - 7) < 0.005, `score ${id}: falls silent (${hush.toFixed(0)} dB) and drops ${((first - 7) * 1000).toFixed(1)} ms from the cue, ${rise.toFixed(1)} dB louder than before`);
  }
  for (const d of [1, 5, 8.3]) { await call('score', 'drift', d, 1, 'again.f32'); const x = readSound('again.f32'); check(x.length === Math.round(d * RATE) * 2 && x.every(Number.isFinite) && level(x, 0, d) > 0.01 && level(x, d - 0.01, d) < 0.002, `a ${d} s score is complete`); }

  await page.mouse.click(5, 5);
  const live = await call('live', [{ id: 'fire', amount: 1 }, { id: 'rain', amount: 1 }]);
  check(live.during > 0.02 && live.after < 0.001, `live preview plays and stops (scheduling took ${live.took.toFixed(0)} ms)`);
  const bpm = await call('beats', 128);
  check(Math.abs(bpm - 128) < 1, `beat detection on a real AudioBuffer: ${bpm.toFixed(2)} BPM`);
  check(problems.length === 0, `no page errors ${problems.join(' | ')}`);
}

const probe = async (file, ...args) => JSON.parse((await run('ffprobe', ['-v', 'error', '-of', 'json', ...args, join(OUT, file)])).stdout);

/** Top-level boxes of an MP4, in order. */
function boxes(file) {
  const b = readFileSync(join(OUT, file)), names = [];
  for (let at = 0; at + 8 <= b.length;) { const size = b.readUInt32BE(at); names.push(b.toString('latin1', at + 4, at + 8)); at += size === 1 ? Number(b.readBigUInt64BE(at + 8)) : size || b.length; }
  return names;
}

/** Decodes the file and reads back what pattern() in page.ts painted. */
async function pictures(file, width, height, frames) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', join(OUT, file), '-map', '0:v', '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1 << 30 });
  const size = width * height * 3, count = stdout.length / size, cell = width / 8;
  const at = (f, k, row) => { const i = f * size + (Math.floor(height * row) * width + Math.floor((k + 0.5) * cell)) * 3; return [stdout[i], stdout[i + 1], stdout[i + 2]]; };
  let order = count === frames, grey = 0, color = 0;
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [200, 100, 50], [50, 100, 200]];
  for (let f = 0; f < count; f++) {
    let number = 0;
    for (let k = 0; k < 8; k++) if (at(f, k, 7 / 8)[0] > 128) number |= 1 << k;
    if (number !== f % 256) order = false;
    [0, 32, 64, 96, 128, 160, 192, 255].forEach((v, k) => { for (const c of at(f, k, 1 / 8)) grey = Math.max(grey, Math.abs(c - v)); });
    colors.forEach((v, k) => at(f, k, 3 / 8).forEach((c, i) => { color = Math.max(color, Math.abs(c - v[i])); }));
  }
  return { count, order, grey, color };
}

async function exports({ call, problems }) {
  console.log(`\nExport: encoders for 1920x1080 at 30 fps: ${JSON.stringify(await call('formats', 1920, 1080, 30))}`);
  const cases = [
    { file: 'main.mp4', options: { width: 1280, height: 720, fps: 30, frames: 150 }, codec: 'h264', sound: true },
    { file: 'sixty.mp4', options: { width: 1920, height: 1080, fps: 60, frames: 90 }, codec: 'h264', sound: false },
    { file: 'tall.mp4', options: { width: 1079, height: 1921, fps: 24, frames: 24, quality: 'draft' }, codec: 'h264', sound: true },
    { file: 'web.webm', options: { width: 640, height: 360, fps: 30, frames: 75, prefer: 'webm' }, codec: 'vp9', sound: true },
    { file: 'without.mp4', without: 'support', options: { width: 640, height: 360, fps: 25, frames: 50 }, codec: 'av1', sound: true },
    { file: 'broken.mp4', without: 'luck', options: { width: 640, height: 360, fps: 25, frames: 50 }, codec: 'av1', sound: true },
  ];
  for (const c of cases) {
    const r = c.without ? await call('without', c.without, c.file) : await call('video', c.file, c.options, c.sound);
    const { streams, format } = await probe(c.file, '-count_frames', '-show_streams', '-show_format'), video = streams.find((s) => s.codec_type === 'video'), audio = streams.find((s) => s.codec_type === 'audio');
    const { width, height, fps, frames } = c.options, seconds = frames / fps, even = [Math.floor(width / 2) * 2, Math.floor(height / 2) * 2];
    console.log(`\n  ${c.file}: ${video.codec_name} ${video.profile} level ${video.level}, ${video.width}x${video.height}, ${(format.bit_rate / 1e6).toFixed(1)} Mbps, ${(frames / r.ms * 1000).toFixed(0)} frames/s`);
    check(r.videoCodec === c.codec && video.codec_name === c.codec && video.width === even[0] && video.height === even[1], `codec and size (${r.videoCodec}, ${even.join('x')})`);
    check(Number(video.nb_read_frames) === frames && Math.abs(format.duration - seconds) < 0.05 && video.avg_frame_rate.split('/').reduce((a, b) => a / b) === fps, `${video.nb_read_frames} frames, ${Number(format.duration).toFixed(3)} s, ${video.avg_frame_rate} fps`);
    check(!!audio === c.sound && (!audio || (audio.codec_name === r.audioCodec && audio.channels === 2)), `sound: ${audio ? `${audio.codec_name} ${audio.sample_rate} Hz` : 'none'}`);
    check(video.color_space === 'bt709' && video.color_transfer === 'bt709' && video.color_primaries === 'bt709' && video.color_range === 'tv', `colour tags ${video.color_primaries}/${video.color_transfer}/${video.color_space}/${video.color_range}`);
    const { packets } = await probe(c.file, '-select_streams', 'v', '-show_entries', 'packet=pts_time,flags'), keys = packets.filter((p) => p.flags.includes('K')).map((p) => Number(p.pts_time));
    const late = Math.max(...packets.map((p) => Number(p.pts_time)).sort((a, b) => a - b).map((t, i) => Math.abs(t - i / fps)));
    check(late < 0.0011 && keys.length >= Math.ceil(seconds / 2), `timestamps within ${(late * 1000).toFixed(2)} ms, keyframes at ${keys.map((k) => k.toFixed(2)).join(', ')} s`);
    if (c.file.endsWith('mp4')) { const order = boxes(c.file); check(order.indexOf('moov') < order.indexOf('mdat'), `fast start (${order.join(' ')})`); }
    const p = await pictures(c.file, video.width, video.height, frames);
    check(p.order && p.grey <= 6 && p.color <= 14, `${p.count} decoded pictures in order, greys within ${p.grey}, colours within ${p.color} of 255`);
    check(r.progress.at(-1) === frames && r.progress.every((v, i) => !i || v > r.progress[i - 1]), `progress climbs to ${r.progress.at(-1)}`);
    check(r.ticks > frames / 4, `the page stayed responsive (${r.ticks} timer ticks in ${r.ms.toFixed(0)} ms)`);
    if (c.sound && seconds > 4) {
      await run('ffmpeg', ['-v', 'error', '-y', '-i', join(OUT, c.file), '-map', '0:a', '-f', 'f32le', '-ar', '48000', '-ac', '2', join(OUT, 'from-file.f32')]);
      const at = onset(readSound('from-file.f32'), 0.7, 1.5);
      check(Math.abs(at - 0.22 * seconds) < 0.05, `the lightning in the file strikes at ${at.toFixed(3)} s (picture ${(0.22 * seconds).toFixed(3)} s)`);
    }
  }
  console.log('');
  const stop = await call('cancel');
  check(stop.name === 'AbortError' && stop.drawn <= 21 && stop.ms < 3000, `cancel throws ${stop.name} after ${stop.drawn} frames`);
  check(await call('drawError') === 'boom', 'an error while drawing comes through unchanged');
  const none = await call('unsupported');
  check(none.startsWith('ExportUnsupportedError'), none);
  check(problems.length === 0, `no page errors ${problems.join(' | ')}`);
}

const browser = await open();
try {
  console.log(`Chromium ${browser.version}`);
  if (only !== 'export') await sounds(browser);
  if (only !== 'sound') await exports(browser);
} finally { await browser.close(); }
console.log(failed ? `\n${failed} checks failed` : '\nAll checks passed');
process.exitCode = failed ? 1 : 0;
