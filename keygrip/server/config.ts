import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StockSource } from '../src/engine/types.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface Config {
  version: string;
  host: string; port: number;
  /** Where the library, settings and caches live. */
  data: string;
  /** The built web app. */
  dist: string;
  password: string | null;
  /** Extra names this server may be reached by when it has no password. */
  allowedHosts: string[];
  maxUpload: number;
  concurrency: number;
  fal: { queue: string; rest: string; api: string; schema: string };
  stock: Record<StockSource, string>;
  elevenlabs: string;
  /** Milliseconds between checks on a running generation, and when to give up on it. */
  poll: { first: number; max: number; deadline: number };
}

/** Keys are sent to these addresses, so a typo must not send it over plain HTTP. */
function origin(name: string, value: string | undefined, fallback: string): string {
  const url = new URL(value || fallback);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error(`${name} must start with https://`);
  return url.origin;
}

function positive(name: string, value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${name} must be a number above 0, not "${value}".`);
  return number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
  return {
    version,
    host: env.HOST || '127.0.0.1',
    port: Math.round(positive('PORT', env.PORT, 8787)),
    data: path.resolve(env.KEYGRIP_DATA || path.join(ROOT, 'data')),
    dist: path.join(ROOT, 'dist'),
    password: env.KEYGRIP_PASSWORD || null,
    allowedHosts: (env.KEYGRIP_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
    maxUpload: positive('KEYGRIP_MAX_UPLOAD_MB', env.KEYGRIP_MAX_UPLOAD_MB, 1024) * 1024 * 1024,
    concurrency: Math.max(1, Math.round(positive('KEYGRIP_CONCURRENCY', env.KEYGRIP_CONCURRENCY, 4))),
    fal: {
      queue: origin('FAL_QUEUE_URL', env.FAL_QUEUE_URL, 'https://queue.fal.run'),
      rest: origin('FAL_REST_URL', env.FAL_REST_URL, 'https://rest.fal.ai'),
      api: origin('FAL_API_URL', env.FAL_API_URL, 'https://api.fal.ai'),
      schema: origin('FAL_SCHEMA_URL', env.FAL_SCHEMA_URL, 'https://fal.ai'),
    },
    stock: {
      pexels: origin('PEXELS_URL', env.PEXELS_URL, 'https://api.pexels.com'),
      openverse: origin('OPENVERSE_URL', env.OPENVERSE_URL, 'https://api.openverse.org'),
      commons: origin('COMMONS_URL', env.COMMONS_URL, 'https://commons.wikimedia.org'),
      nasa: origin('NASA_URL', env.NASA_URL, 'https://images-api.nasa.gov'),
    },
    elevenlabs: origin('ELEVENLABS_URL', env.ELEVENLABS_URL, 'https://api.elevenlabs.io'),
    poll: { first: 1000, max: 5000, deadline: 2 * 3600_000 },
  };
}
