// node scripts/render-page.mjs <out.html> <film id>=<voices.json>,<sound.m4a> …
// Without films it takes what is in lab/films, and what is missing there from the page that <out.html> is now.
// Packs lab/render.html, its code, its type, the voices and the sound into one file that opens with a double click.
import { build } from 'vite'; import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const [out, ...films] = process.argv.slice(2), root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = mkdtempSync(join(tmpdir(), 'page-'));
if (!films.length) {
  const store = join(root, 'lab/films'), old = existsSync(out) ? readFileSync(out, 'utf8') : '', part = (id) => old.match(new RegExp(`id="${id}">([^<]*)<`))?.[1]; mkdirSync(store, { recursive: true });
  for (const id of ['empty', 'rain']) { const voices = join(store, `${id}.json`), sound = join(store, `${id}.m4a`), a = part(`said-${id}`), b = part(`sound-${id}`); if (!existsSync(voices) && a) writeFileSync(voices, a); if (!existsSync(sound) && b) writeFileSync(sound, Buffer.from(b, 'base64')); if (existsSync(voices) && existsSync(sound)) films.push(`${id}=${voices},${sound}`); }
  if (!films.length) { console.error(`No voices and no sound. Put the finished "${out}" here first: they are inside it.`); process.exit(1); }
}
await build({ root, configFile: false, base: './', logLevel: 'error', publicDir: false, build: { outDir: dir, target: 'es2023', assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false, rollupOptions: { input: join(root, 'lab/render.html'), output: { inlineDynamicImports: true } } } });
const files = readdirSync(dir, { recursive: true }).map(String), read = (end) => files.filter((f) => f.endsWith(end)).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n'), script = read('.js').replaceAll('</script', '<\\/script'), style = read('.css');
let html = read('.html').replace(/<script type="module"[^>]*><\/script>/g, '').replace(/<link rel="stylesheet"[^>]*>/g, ''), data = '';
for (const f of films) { const [, id, voices, sound] = f.match(/^(\w+)=(.+?\.json),(.+)$/); data += `<script type="application/json" id="said-${id}">${JSON.stringify(JSON.parse(readFileSync(voices, 'utf8'))).replaceAll('<', '\\u003c')}</script>\n<script type="text/plain" id="sound-${id}">${readFileSync(sound).toString('base64')}</script>\n`; }
html = html.replace('</head>', () => `<style>${style}</style></head>`).replace('</body>', () => `${data}<script type="module">${script}</script></body>`); writeFileSync(out, html); rmSync(dir, { recursive: true }); console.log(out, (html.length / 1e6).toFixed(1), 'MB');
