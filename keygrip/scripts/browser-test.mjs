// Runs Keygrip in a real browser: node scripts/browser-test.mjs [render|app]
//   render  every effect, move and look through the GPU code, alone and stacked
//   app     the production build of the studio: pick, play, undo, save, reload, and export a film that is then checked
// Needs Playwright with Chromium. Uses a software GPU when there is no real one, so it also runs on a server.
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer, preview } from 'vite';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), only = process.argv[2];
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.VITE_STATIC = '1';
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', server: { port: 0, hmr: false, watch: null } });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); return ok; };

async function open(url, context) {
  const page = await context.newPage();
  page.on('pageerror', (e) => failures.push(`page error: ${e.message.slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`console: ${m.text().slice(0, 300)}`); });
  await page.goto(url);
  return page;
}

async function render() {
  const started = Date.now(), lists = await import('../src/engine/effects/catalog.ts'), { LOCAL_MOVES } = await import('../src/engine/moves/catalog.ts'), { LOOKS } = await import('../src/engine/looks/catalog.ts');
  const ids = lists.EFFECTS.map((e) => e.id), fx = (...l) => ({ effects: l.map((id) => ({ id, amount: 1 })) });
  const jobs = [
    ...ids.map((id) => ({ name: `effect ${id}`, patch: fx(id), title: false })),
    ...ids.map((id, i) => ({ name: `stack ${id}`, patch: fx(id, ids[(i + 7) % ids.length], ids[(i + 19) % ids.length]), title: true })),
    ...LOCAL_MOVES.map((m) => ({ name: `move ${m.id}`, patch: { moves: [{ id: m.id, amount: 1 }] }, title: false })),
    ...LOOKS.map((l) => ({ name: `look ${l.id}`, patch: { look: { id: l.id, amount: 1 } }, title: false })),
  ];
  const lanes = 3, scenes = ['highland', 'alley', 'bust'];
  await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
    const page = await open(`${base}/lab/index.html`, await browser.newContext());
    await page.waitForFunction(() => document.title === 'ready');
    const scene = scenes[lane];
    await page.evaluate(([n, b]) => window.lab.load(n, `${b}/samples/${n}.jpg`, `${b}/samples/${n}`), [scene, base]);
    for (const job of jobs.filter((_, i) => i % lanes === lane)) {
      const r = await page.evaluate(([n, j]) => { try { return window.lab.probe(n, j.patch, [0.4, 0.85], j.title); } catch (e) { return { error: String(e.message).slice(0, 400) }; } }, [scene, job]);
      if (!check(!r.error, `${job.name} on ${scene}: ${r.error}`)) continue;
      r.frames.forEach((f, i) => check(f.mean > 1.5 && f.spread > 2, `${job.name} on ${scene} is blank at frame ${i} (mean ${f.mean.toFixed(1)}, spread ${f.spread.toFixed(1)})`));
      check(r.steady, `${job.name} on ${scene} does not repeat: the same moment rendered twice gives two pictures`);
    }
  }));
  console.log(`render: ${jobs.length} setups in ${Math.round((Date.now() - started) / 1000)} s`);
}

async function app() {
  const started = Date.now(), folder = await mkdtemp(join(tmpdir(), 'keygrip-')), say = (what) => process.env.KEYGRIP_STEPS && console.log(`  ${((Date.now() - started) / 1000).toFixed(1)} s ${what}`);
  await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', build: { outDir: join(folder, 'dist'), emptyOutDir: true } });
  const site = await preview({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', build: { outDir: join(folder, 'dist') }, preview: { port: 0, open: false } });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  try {
    const page = await open(`http://localhost:${site.httpServer.address().port}/`, context); page.setDefaultTimeout(15_000); const tab = (name) => page.getByRole('tab', { name }).click();
    await page.waitForSelector('.stage-canvas'); await page.waitForSelector('.tile canvas[data-ready]');
    say('open'); await page.keyboard.press('Space');
    const shot = () => page.locator('.side').innerText();
    await page.getByRole('button', { name: 'Dolly in', exact: true }).click();
    check((await shot()).includes('Dolly in'), 'picking a move does not change the shot');
    await page.keyboard.press('ControlOrMeta+z'); check(!(await shot()).includes('Dolly in'), 'undo does not bring the old move back');
    await page.keyboard.press('ControlOrMeta+Shift+z'); check((await shot()).includes('Dolly in'), 'redo does nothing');
    await tab('Effects'); await page.getByRole('button', { name: 'Glitch', exact: true }).click(); check((await shot()).includes('Glitch'), 'picking an effect does not change the shot');
    await page.locator('.side').getByRole('slider', { name: 'Length', exact: true }).fill('0.5');
    await tab('Sound'); await page.locator('.scores button').first().click();
    await page.waitForTimeout(1500); say('reload');
    await page.reload(); await page.waitForSelector('.stage-canvas'); await page.waitForTimeout(800);
    check((await shot()).includes('Glitch'), 'the film is gone after a reload');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('radio', { name: '720p' }).check(); await page.getByRole('radio', { name: 'Draft' }).check();
    await page.getByRole('button', { name: 'Export video' }).click(); say('exporting');
    const save = page.getByRole('button', { name: 'Save video' }); await save.waitFor({ timeout: 100_000 }).catch(async () => { throw new Error(`the export did not finish in 100 s; it says: ${(await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`); });
    if (process.env.KEYGRIP_SHOT) await page.screenshot({ path: process.env.KEYGRIP_SHOT });
    say('saving'); const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    const file = join(folder, download.suggestedFilename()); await download.saveAs(file);
    const input = new Input({ source: new BufferSource(await readFile(file)), formats: ALL_FORMATS }), video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack(), seconds = await input.computeDuration();
    check(video, 'the exported file has no picture'); check(audio, 'the exported file has no sound');
    check(audio?.codec === 'aac' || !file.endsWith('.mp4'), `the sound in the MP4 is ${audio?.codec}, not AAC`);
    const width = video?.codedWidth ?? await video?.getCodedWidth?.(), height = video?.codedHeight ?? await video?.getCodedHeight?.();
    check(Math.min(width, height) === 720, `asked for 720p, got ${width} by ${height}`);
    check(Math.abs(seconds - 0.5) < 0.15, `a half second film came out ${seconds.toFixed(2)} seconds long`);
    console.log(`app: exported ${download.suggestedFilename()}, ${width} by ${height}, ${seconds.toFixed(2)} s, ${video?.codec} and ${audio?.codec}, in ${Math.round((Date.now() - started) / 1000)} s`);
  } finally { site.httpServer.closeAllConnections?.(); await rm(folder, { recursive: true, force: true }); }
}

try { await Promise.all([only !== 'app' && render(), only !== 'render' && app()]); } catch (e) { failures.push(String(e.stack ?? e)); }
finally { await browser.close(); await server.close(); }
if (failures.length) { const seen = [...new Set(failures)]; console.error(`\n${seen.length} problems\n- ${seen.slice(0, 40).join('\n- ')}`); process.exit(1); }
console.log('All good.');
process.exit(0);
