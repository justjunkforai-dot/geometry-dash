// Renders the picture shown for each format with the app's own engine: node scripts/posters.mjs [id ...]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

let chromium;
for (const from of [import.meta.url, '/opt/']) try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* the next place may have it */ }
const SCENES = {
  pov: { source: 'alley', card: '6:14 AM', line: 'The whole street is *empty*', effect: 'fog', amount: 0.5 },
  'what-if': { source: 'lake', card: '10 SECONDS', line: 'The sky turns *black*', effect: 'lightning', amount: 1 },
  fake: { source: 'highland', card: '#1', line: 'Nobody *believes* this one', effect: null },
  scary: { source: 'ridge', card: '3:07 AM', line: 'He was standing there *again*', effect: 'fog', amount: 0.6, focus: { x: 0.52, y: 0.5 } },
  mystery: { source: 'lighthouse', card: '1900', line: 'Three keepers *vanished*', effect: 'rain', amount: 0.6 },
  countdown: { source: 'taxis', card: '#5', line: 'You will never *guess* number one', effect: null, focus: { x: 0.53, y: 0.5 } },
  body: { source: 'pug', card: 'DAY 3', line: 'You start to forget *words*', effect: null, look: 'bleach' },
  'true-story': { source: 'camera', card: '1925', line: 'He sold the *Eiffel* Tower', effect: 'dust', amount: 0.35, focus: { x: 0.58, y: 0.5 }, move: 'creep' },
  scale: { source: 'rover', card: '140M MILES', line: 'And that is the *close* one', effect: null },
  mindset: { source: 'bust', card: '', line: 'Keep *going*', effect: 'rays', amount: 0.6 },
};
const want = process.argv.slice(2), server = await createServer({ logLevel: 'error', server: { port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on('pageerror', (e) => console.error(e.message));
await page.goto(`http://localhost:${server.httpServer.address().port}/`); await page.waitForTimeout(4000);
mkdirSync('public/formats', { recursive: true });
for (const [id, s] of Object.entries(SCENES).filter(([id]) => !want.length || want.includes(id))) {
  const url = await page.evaluate(async ([id, s]) => {
    const at = (p) => import(/* @vite-ignore */ p), { formatById, withFormat } = await at('/src/engine/formats.ts'), { buildStory, KIT } = await at('/src/app/story.ts'), { still } = await at('/src/app/play/export.ts'), { ensure, peek } = await at('/src/app/state/scenes.ts'), { aimed } = await at('/src/app/state/film.ts'), { SILENT } = await at('/src/app/play/voice.ts');
    const f = formatById.get(id), kit = withFormat(KIT, id), source = `sample:${s.source}`; kit.narration.voice = SILENT; kit.edit = { punch: 0, hits: 0 };
    if (kit.look === 'auto') kit.look = s.look ?? 'none';
    const story = { title: id, lines: [{ say: s.line, picture: '', search: '', move: s.move ?? f.moves[0], effect: s.effect, card: s.card || null }], look: 'none', music: 'drift', post: { titles: [], description: '', tags: [] } };
    await ensure(source); const cut = await buildStory(story, [source], kit); if (s.focus) cut.shots[0].focus = s.focus; const film = aimed(cut, peek, 9 / 16);
    if (s.effect) film.shots[0].effects[0].amount = s.amount;
    const star = s.line.split(' ').findIndex((w) => w.includes('*')), t = Math.min(film.shots[0].duration - 0.3, 0.5 + star * 0.36);
    const img = await createImageBitmap(await still(film, t, 720)), c = new OffscreenCanvas(360, 640), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 360, 640);
    const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.84 }), r = new FileReader(); return new Promise((ok) => { r.onload = () => ok(r.result); r.readAsDataURL(b); });
  }, [id, s]);
  writeFileSync(`public/formats/${id}.jpg`, Buffer.from(url.split(',')[1], 'base64')); console.log(id);
}
await browser.close(); await server.close(); process.exit(0);
