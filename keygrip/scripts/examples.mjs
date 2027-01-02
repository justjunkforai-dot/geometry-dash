// Speaks the finished stories that ship with the app and keeps the voice as one small file each: node scripts/examples.mjs [id ...]
// Needs the voice model (npm run setup) and ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

let chromium;
for (const from of [import.meta.url, '/opt/']) try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* the next place may have it */ }
const server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch(), page = await browser.newPage(); page.on('pageerror', (e) => console.error(e.message));
await page.goto(`http://localhost:${server.httpServer.address().port}/lab/voice.html`); await page.waitForFunction(() => document.title === 'ready');
const list = await page.evaluate(async () => {
  const at = (p) => import(/* @vite-ignore */ p), { EXAMPLES } = await at('/src/app/examples.ts'), { formatById } = await at('/src/engine/formats.ts'), { plainLine } = await at('/src/engine/narration.ts');
  return EXAMPLES.map((e) => ({ id: e.id, voice: formatById.get(e.format).kit.voice, speed: formatById.get(e.format).kit.speed, lines: e.story.lines.map((l) => plainLine(l.say)) }));
});
mkdirSync('public/stories', { recursive: true });
for (const { id, voice, speed, lines } of list.filter((e) => process.argv.length < 3 || process.argv.includes(e.id))) {
  const takes = {}, parts = []; let at = 0, rate = 24000;
  for (const text of lines) {
    const r = await page.evaluate(([t, v, s]) => window.say(t, v, s), [text, voice.split(':')[1], speed]), pcm = Buffer.from(r.pcm, 'base64'), gap = Buffer.alloc(Math.round(r.rate * 0.1) * 2);
    rate = r.rate; takes[text] = { from: at, length: pcm.length / 2, words: r.words }; parts.push(pcm, gap); at += (pcm.length + gap.length) / 2; console.log((pcm.length / 2 / rate).toFixed(2), text);
  }
  const raw = `public/stories/${id}.pcm`; writeFileSync(raw, Buffer.concat(parts));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', raw, '-c:a', 'libmp3lame', '-b:a', '80k', `public/stories/${id}.mp3`]); rmSync(raw);
  writeFileSync(`public/stories/${id}.json`, JSON.stringify({ voice, speed, rate, total: at, takes })); console.log(id, (at / rate).toFixed(1), 'seconds');
}
await browser.close(); await server.close(); process.exit(0);
