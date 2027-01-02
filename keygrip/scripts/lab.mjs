// Drives lab/ in headless Chromium: node scripts/lab.mjs job.json  (see lab/README in comments below)
// Scenes are prepared once and kept in job.cache (default: test-output/scenes), so later runs only render.
// job: { images: {name: path}, maps?: [names], strips?: [{out, name, patch, times, w, tier, extra}], pack?: dir }
import { createRequire } from 'node:module';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let chromium;
for (const from of [import.meta.url, '/opt/']) try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* the next place may have it */ }
const job = JSON.parse(await readFile(process.argv[2], 'utf8')), out = resolve(job.out ?? join(root, 'test-output'));
await mkdir(out, { recursive: true });
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', server: { port: 0, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const port = server.httpServer.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|ReadPixels/.test(m.text())) console.log(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://localhost:${port}/lab/index.html`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
  const save = (name, url) => writeFile(join(out, name), Buffer.from(url.split(',')[1], 'base64'));
  const used = new Set([...(job.maps ?? []), ...(job.strips ?? []).map((s) => s.name), ...(job.pack ? Object.keys(job.images) : [])]);
  const cache = resolve(job.cache ?? join(root, 'test-output/scenes')); await mkdir(cache, { recursive: true });
  const store = async (dir, n) => { const r = await page.evaluate((x) => window.lab.pack(x), n); await writeFile(join(dir, `${n}.back.jpg`), Buffer.from(r.back, 'base64')); await writeFile(join(dir, `${n}.maps`), Buffer.from(r.maps, 'base64')); return r; };
  for (const [name, path] of Object.entries(job.images)) if (used.has(name)) {
    const hit = !job.fresh && await access(join(cache, `${name}.maps`)).then(() => true, () => false);
    console.log(name, await page.evaluate(([n, u, c]) => window.lab.load(n, u, c), [name, `/@fs${resolve(path)}`, hit ? `/@fs${join(cache, name)}` : undefined]));
    if (!hit) await store(cache, name);
  }
  for (const n of job.maps ?? []) await save(`maps-${n}.jpg`, await page.evaluate((x) => window.lab.maps(x), n));
  for (const s of job.strips ?? []) { const t = Date.now(), r = await page.evaluate((x) => window.lab.strip(x.name, x.patch ?? {}, x.times ?? [0, 0.5, 1], x.w ?? 480, x.tier ?? 'live', x.extra ?? {}), s); await save(`${s.out}.jpg`, r.image); console.log(s.out, `${Date.now() - t} ms`, JSON.stringify(r.guard)); }
  if (job.pack) { await mkdir(job.pack, { recursive: true }); for (const n of Object.keys(job.images)) { const r = await store(job.pack, n); console.log('packed', n, r.w, r.h, 'max error', r.err.toFixed(5)); } }
} finally { await browser.close(); await server.close(); }
