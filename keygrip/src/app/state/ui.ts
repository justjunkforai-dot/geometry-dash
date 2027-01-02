import { create } from 'zustand';
import { prefs } from './db.ts';

export type View = 'studio' | 'channels' | 'generate' | 'library';
export type Panel = 'script' | 'pictures' | 'moves' | 'effects' | 'looks' | 'text' | 'sound' | 'adjust';
export type Dialog = 'export' | 'director' | 'setup' | 'keys' | 'films' | 'picture' | 'post' | 'record' | 'openings' | 'cover' | 'take' | 'filmer' | null;
export interface Toast { id: number; text: string; kind: 'note' | 'problem'; action?: { label: string; run: () => void } }

interface Ui {
  view: View; panel: Panel; dialog: Dialog;
  /** The shot whose transition is being edited. */
  join: string | null;
  sound: boolean;
  loop: 'shot' | 'film';
  toasts: Toast[];
  /** Selected title in the current shot. */
  title: number | null;
  /** The focus point can be dragged on the picture. */
  aiming: boolean;
  /** Part of the Script panel that is open. */
  script: 'lines' | 'voice' | 'captions' | 'energy';
  /** The one line that is being recorded again, or null for the whole script. */
  reading: string | null;
  /** Shows which parts of a tall video the apps cover with their own buttons. */
  safe: boolean;
}
export const useUi = create<Ui>(() => ({ view: 'studio', panel: 'moves', dialog: null, join: null, sound: prefs.get('sound', false), loop: 'shot', toasts: [], title: null, aiming: false, script: 'lines', reading: null, safe: false }));
export const ui = (patch: Partial<Ui>) => useUi.setState(patch);

let n = 0;
export function toast(text: string, o: { kind?: Toast['kind']; action?: Toast['action']; for?: number } = {}) {
  const id = ++n;
  useUi.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text), { id, text, kind: o.kind ?? 'note', action: o.action }].slice(-3) }));
  setTimeout(() => dismiss(id), o.for ?? (o.kind === 'problem' ? 9000 : 5000));
}
export const dismiss = (id: number) => useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
export const problem = (e: unknown) => { if (e instanceof DOMException && e.name === 'AbortError') return; toast(e instanceof Error ? e.message : 'Something went wrong.', { kind: 'problem' }); };
