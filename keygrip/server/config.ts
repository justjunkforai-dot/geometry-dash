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
  /** Free models on this computer. Without an address of their own, the usual ones are tried. */
  writer: { urls: string[]; model: string | null; key: string | null };
  painter: string;
  /** ComfyUI, and where the models for it come from. */
  filmer: { urls: string[]; models: string };
  /** How long a browser may hear nothing before it is told that the work goes on, in milliseconds. */
  silence: number;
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

/** Another computer at home is fine when the person names it, so plain HTTP is too. A "/v1" at the end is how many apps print it. */
function local(name: string, value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${name} must be an address such as http://127.0.0.1:11434, not "${value}".`); }
  if (!/^https?:$/.test(url.protocol)) throw new Error(`${name} must start with http:// or https://`);
  return `${url.protocol}//${url.username ? `${url.username}:${url.password}@` : ''}${url.host}${url.pathname}`.replace(/\/+$/, '').replace(/\/v1$/, '');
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
    writer: {
      // Ollama and LM Studio, where they listen unless told otherwise.
      urls: env.KEYGRIP_WRITER_URL ? [local('KEYGRIP_WRITER_URL', env.KEYGRIP_WRITER_URL)] : ['http://127.0.0.1:11434', 'http://127.0.0.1:1234'],
      model: env.KEYGRIP_WRITER_MODEL?.trim() || null, key: env.KEYGRIP_WRITER_KEY?.trim() || null,
    },
    silence: 20_000,
    painter: local('KEYGRIP_PAINTER_URL', env.KEYGRIP_PAINTER_URL || 'http://127.0.0.1:7860'),
    // ComfyUI listens on the first and moves to the next free one when it is taken. Older desktop versions used 8000.
    filmer: { urls: env.KEYGRIP_COMFY_URL ? [local('KEYGRIP_COMFY_URL', env.KEYGRIP_COMFY_URL)] : [8188, 8189, 8190, 8000, 8001].map((port) => `http://127.0.0.1:${port}`), models: origin('HF_URL', env.HF_URL, 'https://huggingface.co') },
    poll: { first: 1000, max: 5000, deadline: 2 * 3600_000 },
  };
}
