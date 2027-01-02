/** What the page around the app offers. On claude.ai that is a save dialog and the viewer's own Claude; elsewhere, plain browser features. */
interface Downloads { save(o: { filename: string; data: Blob }): Promise<unknown> }
interface Sample { json(input: string, o?: { signal?: AbortSignal; modelTier?: string }): Promise<unknown> }
declare global { interface Window { claude?: { use(name: string): Promise<unknown> } } }

const use = <T>(name: string): Promise<T | null> => (window.claude?.use ? (window.claude.use(name) as Promise<T | null>).catch(() => null) : Promise.resolve(null));
let downloads: Promise<Downloads | null> | null = null, sample: Promise<Sample | null> | null = null;
export const inClaude = () => !!window.claude?.use;
export const claudeHere = () => (sample ??= use<Sample>('sample'));
export function warmHost() { if (inClaude()) { downloads ??= use<Downloads>('downloads'); void claudeHere(); } }

/** Saves a file to the person's device. Resolves false when they decline. */
export async function saveFile(blob: Blob, filename: string): Promise<boolean> {
  if (inClaude()) {
    const d = await (downloads ??= use<Downloads>('downloads'));
    if (!d) throw new Error('This view cannot save files. Open the page in Claude, signed in, and try again.');
    try { await d.save({ filename, data: blob }); return true; } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      if (/denied|declin|cancel|abort/i.test(code)) return false;
      throw new Error((e as Error)?.message || 'The file could not be saved.');
    }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
export const fileName = (name: string, ext: string) => `${(name || 'keygrip').normalize('NFKD').replace(/[\u0300-\u036f]+/g, '').replace(/[^\p{L}\p{M}\p{N}_\- ]+/gu, '').normalize('NFC').trim().replace(/\s+/g, '-').toLowerCase() || 'keygrip'}.${ext}`;

/* ---- The small language model that ships inside desktop Chrome: free, private, nothing to install. ---- */

interface ChromeSession { prompt(text: string, o?: { signal?: AbortSignal; responseConstraint?: object }): Promise<string>; destroy(): void }
interface ChromeModel { availability(o: object): Promise<string>; create(o: object): Promise<ChromeSession> }
const chrome = () => (globalThis as { LanguageModel?: ChromeModel }).LanguageModel;
const ENGLISH = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
/** 'ready', 'download' when Chrome has to fetch it first, or null when this browser has none. */
export async function chromeWriter(): Promise<'ready' | 'download' | null> {
  try { const a = await chrome()?.availability(ENGLISH); return a === 'available' ? 'ready' : a && a !== 'unavailable' ? 'download' : null; } catch { return null; }
}
export async function askChrome(system: string, prompt: string, schema: object, signal?: AbortSignal, onDownload?: (share: number) => void): Promise<string> {
  const model = chrome(); if (!model) throw new Error('This browser has no built-in model. Use a current desktop Chrome, or another way to write.');
  const say = (e: unknown): never => {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new Error((e as Error)?.name === 'QuotaExceededError' ? 'That is too long for the model in Chrome. Ask for a shorter video, or use another way to write.' : 'The model in Chrome did not answer. Use another way to write, such as any chat.');
  };
  const session = await model.create({ ...ENGLISH, initialPrompts: [{ role: 'system', content: system }], signal, monitor: (m: EventTarget) => m.addEventListener('downloadprogress', (e) => onDownload?.((e as Event & { loaded: number }).loaded)) }).catch(say);
  try { return await session.prompt(prompt, { signal, responseConstraint: schema }).catch(say); } finally { session.destroy(); }
}
