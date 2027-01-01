/** API keys. They are used here and nowhere else: callers outside the provider clients only ever see whether one is set. */
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Problem } from './problem.ts';

export type Provider = 'fal' | 'claude' | 'elevenlabs' | 'pexels';
export interface KeyInfo { set: boolean; source: 'env' | 'saved' | null; hint: string }

const ENV: Record<Provider, string> = { fal: 'FAL_KEY', claude: 'ANTHROPIC_API_KEY', elevenlabs: 'ELEVENLABS_API_KEY', pexels: 'PEXELS_API_KEY' };
const PROVIDERS = Object.keys(ENV) as Provider[];
const LABEL: Record<Provider, string> = { fal: 'fal.ai', claude: 'Claude', elevenlabs: 'ElevenLabs', pexels: 'Pexels' };

export function createKeys(file: string, env: NodeJS.ProcessEnv = process.env) {
  let saved: Partial<Record<Provider, string>> = {};
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`The saved keys in ${file} could not be read. Enter them again in Settings.`);
  }

  const fromEnv = (provider: Provider) => env[ENV[provider]]?.trim() || null;
  const get = (provider: Provider): string | null => fromEnv(provider) ?? saved[provider] ?? null;

  const info = (provider: Provider): KeyInfo => {
    const key = get(provider);
    // Four characters of a long key identify it. Of a very short one they would give too much away.
    return { set: key !== null, source: fromEnv(provider) ? 'env' : key ? 'saved' : null, hint: key && key.length >= 12 ? key.slice(-4) : '' };
  };

  return {
    get,
    describe: (): Record<Provider, KeyInfo> => ({ fal: info('fal'), claude: info('claude'), elevenlabs: info('elevenlabs'), pexels: info('pexels') }),
    save(changes: Partial<Record<Provider, string | null>>): void {
      const next = { ...saved };
      for (const provider of PROVIDERS) {
        const value = changes[provider];
        if (value === undefined) continue;
        const key = value?.trim();
        if (!key) { delete next[provider]; continue; }
        if (key.length > 400 || !/^[\x21-\x7e]+$/.test(key)) throw new Problem(400, `That does not look like a ${LABEL[provider]} key. Copy it again, without spaces or line breaks.`);
        next[provider] = key;
      }
      const temp = `${file}.tmp`;
      writeFileSync(temp, JSON.stringify(next), { mode: 0o600 });
      chmodSync(temp, 0o600);
      renameSync(temp, file);
      saved = next;
    },
    /** Providers sometimes quote the key back in an error. */
    redact(text: string): string {
      return PROVIDERS.reduce((all, provider) => {
        const key = get(provider);
        return key && key.length >= 8 ? all.replaceAll(key, '[key]') : all;
      }, text);
    },
  };
}
export type Keys = ReturnType<typeof createKeys>;
