import { toast } from '../state/ui.ts';

export async function copyText(text: string, what: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); return true; } catch {
    // Some frames block the clipboard but still allow the older way.
    const t = document.createElement('textarea'), host = document.querySelector('dialog[open]') ?? document.body; t.value = text; t.style.cssText = 'position:fixed;opacity:0'; host.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove();
    toast(ok ? `${what} copied.` : 'The browser did not allow copying. Select the text and copy it by hand.', ok ? undefined : { kind: 'problem' }); return ok;
  }
}
