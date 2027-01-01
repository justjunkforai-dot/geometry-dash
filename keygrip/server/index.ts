import { existsSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig, ROOT } from './config.ts';

const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(error: unknown): never {
  console.error(`Keygrip could not start. ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

let config, app: ReturnType<typeof createApp>;
try { config = loadConfig(); app = createApp({ config }); } catch (error) { fail(error); }

const { host, port, password } = config;
const local = ['127.0.0.1', 'localhost', '::1'].includes(host);

const server = serve({
  fetch: app.fetch, hostname: host, port,
  // Room for the recipe header of a render, and time for a large upload over a slow connection.
  serverOptions: { maxHeaderSize: 128 * 1024, requestTimeout: 3600_000 },
}, () => {
  app.start();
  console.log(`Keygrip ${config.version} is running at http://${local ? 'localhost' : host.includes(':') ? `[${host}]` : host}:${port}`);
  if (!local && !password) console.warn('\nWARNING: anyone who can reach this address can use this studio and spend your fal.ai and Claude credits.\nSet KEYGRIP_PASSWORD, or remove HOST to keep it on this computer.\n');
});
server.on('error', (error: NodeJS.ErrnoException) => fail(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Keygrip running in another window? Otherwise set PORT to another number.` : error));

let stopping = false;
async function stop() {
  if (stopping) process.exit(1);
  stopping = true;
  server.close();
  await app.stop();
  if ('closeAllConnections' in server) server.closeAllConnections();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
