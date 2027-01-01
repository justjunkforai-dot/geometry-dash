// Runs the API server and Vite side by side. Ctrl-C, or either one stopping, ends both.
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
// Renders carry their recipe in a header, which can outgrow Node's 16 KB default on the way through Vite's proxy.
const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-http-header-size=131072`.trim() };
const run = (...args) => spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });

const children = [run('--watch', '--watch-preserve-output', 'server/index.ts'), run('node_modules/vite/bin/vite.js')];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
}
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));
