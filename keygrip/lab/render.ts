import '@fontsource-variable/archivo/standard.css';
import { BufferSource, BufferTarget, canEncodeVideo, CanvasSource, EncodedAudioPacketSource, EncodedPacketSink, Input, MP4, Mp4OutputFormat, Output } from 'mediabunny';
import { type Film, filmPasses, lengthOf, type Said, starts } from '../src/engine/stage/film.ts';
import { EMPTY } from '../src/engine/stage/films/empty.ts';
import { RAIN } from '../src/engine/stage/films/rook.ts';
import { Lull } from '../src/engine/stage/lull.ts';
import { drawTitles } from '../src/engine/stage/titles.ts';
import { World } from '../src/engine/stage/world.ts';

/**
 * A page that makes a whole film on the graphics card of whoever opens it. It is packed into one file together with the voices and the
 * sound (scripts/render-page.mjs), so that it can be opened with a double click and needs neither a server nor the internet.
 */
const ask = new URLSearchParams(location.search), W = Number(ask.get('width') ?? 1080), H = Math.round((W * 16) / 9), FPS = 24, FILMS: { film: Film; name: string }[] = [{ film: EMPTY, name: 'Empty' }, { film: RAIN, name: 'It only rains on Rook' }];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, show = $<HTMLCanvasElement>('show'), pen = show.getContext('2d')!, pack = (id: string) => document.getElementById(id)?.textContent?.trim() ?? '';
const bytes = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const clock = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : `${Math.round(s / 60)} minutes`), wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const fail = (text: string) => { $('bad').textContent = text; $('bad').hidden = false; };

const films = FILMS.filter(({ film }) => pack(`said-${film.id}`));
films.forEach(({ film, name }, i) => { const l = document.createElement('label'), r = document.createElement('input'), s = document.createElement('span'), d = document.createElement('small'), sec = Math.round(lengthOf(film)); r.type = 'radio'; r.name = 'film'; r.value = film.id; r.checked = i === 0; s.textContent = name; d.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; l.append(r, s, d); $('films').append(l); });

const stage = document.createElement('canvas'); let world: World | undefined, lull: Lull | undefined, stop = false;
/** What draws the pictures. Laptops and some PCs choose the slow chip for browsers, and then nobody knows why it takes hours. */
function cardName(): string { const g = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }); if (!g) return ''; const e = g.getExtension('WEBGL_debug_renderer_info'), n = e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'a graphics card'; g.getExtension('WEBGL_lose_context')?.loseContext(); return (n.match(/ANGLE \([^,]*, ([^,(]*)/)?.[1] ?? n).replace(/ Direct3D.*/, '').trim(); }
const card = cardName(), slow = /swiftshader|basic render|llvmpipe|software/i.test(card) || !card, small = /intel/i.test(card) && !/arc/i.test(card);
$('card').textContent = slow ? 'This browser does not use a graphics card.' : `This will run on: ${card}`;
if (!('VideoEncoder' in window)) { fail('This browser cannot save video. Open the file in Chrome or Edge on your PC.'); $<HTMLButtonElement>('go').disabled = true; }
else if (slow) fail('Turn on graphics acceleration: in Chrome open Settings, System, "Use graphics acceleration when available", then restart Chrome. Without it this would take days.');
else if (small) fail('Your browser picked the small built-in graphics. In Windows open Settings, System, Display, Graphics, add Chrome, choose "High performance", then restart Chrome.');

/** A clock that keeps its pace when the tab is in the background, where the ordinary one is slowed down to once a second. */
const ticker = (() => { try { const w = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)'], { type: 'text/javascript' }))); return (ms: number) => new Promise<void>((ok) => { w.onmessage = () => ok(); w.postMessage(ms); }); } catch { return (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms); }); } })();
/** The part of the time in which the card may work. After every small piece of work it rests, so that the load stays low. */
let share = 0.3, worked = 0, rested = 0;
/** One dot of its own to read back. The card works in order, so the answer only comes once everything before it is finished. */
let dot: WebGLFramebuffer | null = null; const seen = new Uint8Array(4);
function settle() {
  const g = world!.r.getContext() as WebGL2RenderingContext, was = g.getParameter(g.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  if (!dot) { const paint = g.createRenderbuffer(), old = g.getParameter(g.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null; dot = g.createFramebuffer(); g.bindRenderbuffer(g.RENDERBUFFER, paint); g.renderbufferStorage(g.RENDERBUFFER, g.RGBA8, 1, 1); g.bindRenderbuffer(g.RENDERBUFFER, old); g.bindFramebuffer(g.READ_FRAMEBUFFER, dot); g.framebufferRenderbuffer(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.RENDERBUFFER, paint); }
  g.bindFramebuffer(g.READ_FRAMEBUFFER, dot); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, seen); g.bindFramebuffer(g.READ_FRAMEBUFFER, was);
}
/** Lets the card rest in proportion to what it has just done. */
async function rest(since: number) {
  settle(); const busy = performance.now() - since, from = performance.now(); if (share < 1) await ticker(Math.max(1, (busy * (1 - share)) / share)); worked += busy; rested += performance.now() - from;
}
/** One finished picture with its words. */
async function picture(film: Film, said: Record<string, Said>, T: number, samples: number) { let t = performance.now(); for (const _ of filmPasses(lull!, film, T, said, { w: W, h: H, samples, fps: FPS })) { await rest(t); t = performance.now(); } await rest(t); pen.drawImage(stage, 0, 0, W, H); drawTitles(pen, film, said, T, W, H); }
show.width = W; show.height = H;

async function make(film: Film, name: string, trial: boolean) {
  const say = (t: string) => { $('state').textContent = t; }, bar = $<HTMLProgressElement>('bar'); say('Building the town. The first picture takes up to a minute.'); await wait(60);
  if (!world) { world = new World(stage); lull = new Lull(world); stage.addEventListener('webglcontextlost', () => { stop = true; fail('The graphics card was needed by something else. Close games and other heavy programs, reload this page and try again.'); }); }
  await Promise.all(['900', '800', '640'].map((w) => document.fonts.load(`${w} 90px "Archivo Variable"`, 'Aa’…')));
  const said = JSON.parse(pack(`said-${film.id}`)) as Record<string, Said>, whole = lengthOf(film), from = Number(ask.get('from') ?? (trial ? whole * 0.72 : 0)), until = Math.min(whole, Number(ask.get('until') ?? (trial ? from + 5 : whole))), first = Math.round(from * FPS), N = Math.round(until * FPS) - first;
  // Every shot once, so that nothing has to be prepared in the middle, and to see how much this card can do.
  let samples = Number(ask.get('samples') ?? 0); const all = starts(film).filter((s) => s.from >= from - 4 && s.from < until);
  for (const [i, s] of all.entries()) { if (stop) return; say(`Getting ready, shot ${i + 1} of ${all.length}`); bar.value = i / all.length; await picture(film, said, Math.max(from, s.from + s.shot.d * 0.5), 2); await wait(0); }
  if (!samples) { const a = performance.now(); for (const i of [0.2, 0.5, 0.8]) await picture(film, said, from + (until - from) * i, 12); const each = (performance.now() - a) / 36; samples = Math.max(12, Math.min(share < 1 ? 32 : 64, Math.floor(700 / each / 4) * 4)); }
  const codec = ask.get('codec') === 'vp9' ? 'vp9' : (await canEncodeVideo('avc', { width: W, height: H, bitrate: 20e6 })) ? 'avc' : (await canEncodeVideo('hevc', { width: W, height: H, bitrate: 16e6 })) ? 'hevc' : undefined; if (!codec) throw new Error('This browser has no video encoder for MP4. Use Chrome or Edge.');
  const target = new BufferTarget(), out = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }), video = new CanvasSource(show, { codec, bitrate: 20e6, keyFrameInterval: 1, latencyMode: 'quality' }); out.addVideoTrack(video, { frameRate: FPS });
  // The sound was made before. It goes into the file as it is.
  const snd = new Input({ formats: [MP4], source: new BufferSource(bytes(pack(`sound-${film.id}`)).buffer as ArrayBuffer) }), track = (await snd.getPrimaryAudioTrack())!, sound = new EncodedAudioPacketSource((await track.getCodec())!), config = (await track.getDecoderConfig())!; out.addAudioTrack(sound); await out.start();
  let told = false; for await (const p of new EncodedPacketSink(track).packets()) { if (p.timestamp < from) continue; if (p.timestamp >= until) break; await sound.add(from ? p.clone({ timestamp: p.timestamp - from }) : p, told ? undefined : { decoderConfig: config }); told = true; } sound.close();
  const t0 = performance.now(); worked = rested = 0; for (let i = 0; i < N; i++) { if (stop) { await out.cancel(); return; } await picture(film, said, (first + i) / FPS, samples); await video.add(i / FPS, 1 / FPS); if (i % 6 === 0) { const q = (performance.now() - t0) / 1000 / (i + 1); bar.value = i / N; say(i < 24 ? 'Rendering' : `${Math.round((i / N) * 100)}% done, about ${clock(q * (N - i))} left`); document.title = `${Math.round((i / N) * 100)}% ${name}`; await wait(0); } }
  say('Saving'); await out.finalize(); const blob = new Blob([target.buffer!], { type: 'video/mp4' }), a = $<HTMLAnchorElement>('save'); if (a.href) URL.revokeObjectURL(a.href); a.href = URL.createObjectURL(blob); a.download = `${name}${trial ? ' test' : ''}.mp4`; (window as unknown as { made: unknown }).made = { size: blob.size, samples, codec, share: worked / (worked + rested), seconds: (performance.now() - t0) / 1000, blob }; a.click();
  $('done').hidden = false; document.title = `Done: ${name}`; say('');
}
$('form').addEventListener('submit', async (e) => {
  e.preventDefault(); const id = new FormData($<HTMLFormElement>('form')).get('film'), f = films.find((q) => q.film.id === id); if (!f) return; const trial = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'try'; share = Number(new FormData($<HTMLFormElement>('form')).get('share') ?? 0.3); stop = false; $('bad').hidden = true; $('done').hidden = true; $('form').hidden = true; $('work').hidden = false; const lock = await navigator.wakeLock?.request('screen').catch(() => undefined);
  try { await make(f.film, f.name, trial); } catch (x) { fail(`It stopped: ${x instanceof Error ? x.message : String(x)}`); } finally { await lock?.release(); $('form').hidden = false; $('work').hidden = true; }
});
$('stop').addEventListener('click', () => { stop = true; }); (window as unknown as { ready: boolean }).ready = true;
