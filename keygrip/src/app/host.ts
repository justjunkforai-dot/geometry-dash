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
export const fileName = (name: string, ext: string) => `${(name || 'keygrip').normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'keygrip'}.${ext}`;
