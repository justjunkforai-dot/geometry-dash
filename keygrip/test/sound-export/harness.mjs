import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
export const OUT = join(root, 'test-output', 'sound-export');
mkdirSync(OUT, { recursive: true });

/** Serves test/sound-export/index.html with the real modules and opens it in headless Chromium. */
export async function open() {
  const server = await createServer({
    root, configFile: false, logLevel: 'error', cacheDir: join(OUT, '.vite'), appType: 'spa',
    server: { port: 0, host: '127.0.0.1', hmr: false, watch: null }, optimizeDeps: { entries: ['test/sound-export/index.html'] },
    plugins: [{
      name: 'save', configureServer: (s) => void s.middlewares.use('/save/', (req, res) => {
        const parts = [];
        req.on('data', (d) => parts.push(d)).on('end', () => { writeFileSync(join(OUT, req.url.replace(/[^\w.-]/g, '')), Buffer.concat(parts)); res.end(); });
      }),
    }],
  });
  await server.listen();
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const close = async () => { await browser.close(); await server.close(); };
  try {
    const page = await browser.newPage(), problems = [];
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/test/sound-export/index.html`);
    await page.waitForFunction(() => 'api' in window);
    const call = (name, ...args) => page.evaluate(([n, a]) => window.api[n](...a), [name, args]);
    return { call, page, problems, close, version: browser.version() };
  } catch (error) { await close(); throw error; }
}

/** Interleaved stereo float32 written by the page. */
export const readSound = (name) => { const b = readFileSync(join(OUT, name)); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
