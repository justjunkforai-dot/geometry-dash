// Starts Keygrip with everything it needs: installs what is missing, builds when something changed, and opens the browser.
// "Start Keygrip.bat" runs this on Windows. It can also be run by hand: node scripts/start.mjs
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), port = Number(process.env.PORT || 8787), home = `http://localhost:${port}`, memory = join(root, 'node_modules', '.keygrip.json');
process.chdir(root);
const say = (text) => console.log(`\n${text}`);
const stop = (text) => { console.error(`\n${text}\n`); process.exit(1); };
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) stop(`Keygrip needs Node.js 22.18 or newer, and this is ${process.versions.node}. Get the current version at https://nodejs.org`);

/** Changes when any of these files changes, without reading all of them. */
const mark = (...paths) => {
  const hash = createHash('sha256'), walk = (path) => { const s = statSync(path); if (s.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name)); else hash.update(`${path}|${s.size}|${Math.round(s.mtimeMs)}\n`); };
  for (const path of paths) if (existsSync(path)) walk(path); return hash.digest('hex');
};
const read = () => { try { return JSON.parse(readFileSync(memory, 'utf8')); } catch { return {}; } }, remember = (part) => writeFileSync(memory, JSON.stringify({ ...read(), ...part }));
const run = (what, command, args, shell = false) => { const { status, error } = shell ? spawnSync([command, ...args].join(' '), { stdio: 'inherit', shell: true }) : spawnSync(command, args, { stdio: 'inherit' }); if (error || status !== 0) stop(`${what} did not work. The reason is in the lines above. Check the internet connection, then start again.`); };
const answers = async () => { try { const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(4000) }); return 'version' in await r.json(); } catch { return false; } };
const open = (url) => {
  if (process.env.KEYGRIP_NO_BROWSER) return;
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).on('error', () => {}).unref();
};

if (await answers()) { say('Keygrip is running already, so this only opens it.'); open(home); } else {
  const lock = createHash('sha256').update(readFileSync('package-lock.json')).digest('hex');
  if (read().lock !== lock) { say('Installing the parts Keygrip is made of. This happens once, and again after an update.'); run('Installing', 'npm', ['ci', '--no-audit', '--no-fund'], true); remember({ lock }); }
  say('Checking the voice and the depth model. The first time they are downloaded, about 150 MB.');
  run('Downloading the models', process.execPath, ['scripts/fetch-models.mjs']);
  const source = mark('src', 'public', 'index.html', 'vite.config.ts', 'package-lock.json');
  if (read().built !== source || !existsSync('dist/index.html')) { say('Putting the app together. This happens once, and again after an update.'); run('Building', process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']); remember({ built: source }); }
  say('Starting. Keep this window open while you work, and close it when you are done.\n');
  const server = spawn(process.execPath, ['server/index.ts'], { stdio: 'inherit' });
  server.on('exit', (code) => process.exit(code ?? 0));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
  for (let i = 0; i < 120 && !(await answers()); i++) await new Promise((next) => setTimeout(next, 500));
  open(home);
}
