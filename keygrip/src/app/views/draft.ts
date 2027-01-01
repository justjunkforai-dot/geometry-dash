import { create } from 'zustand';
import type { Asset, GenerateRequest, Task } from '../../engine/types.ts';
import { prefs } from '../state/db.ts';
import { ui } from '../state/ui.ts';

/** The request being written. Kept while moving between views, and refilled from any earlier result. */
export interface Draft { kind: 'image' | 'video'; prompt: string; negative: string; image: string | null; endImage: string | null; references: string[]; models: Partial<Record<Task, string>>; duration?: string; aspect?: string; resolution?: string; audio?: boolean; seed?: number; count: number; params: Record<string, string | number | boolean>; move: string }
export const useDraft = create<Draft>(() => ({ kind: 'video', prompt: '', negative: '', image: null, endImage: null, references: [], models: prefs.get('models', {}), count: 1, params: {}, move: '' }));
export const draft = (patch: Partial<Draft>) => { useDraft.setState(patch); if (patch.models) prefs.set('models', patch.models); };
export const taskOf = (d: Pick<Draft, 'kind' | 'image' | 'references'>): Task => (d.kind === 'image' ? (d.image || d.references.length ? 'image-to-image' : 'text-to-image') : d.image || d.references.length ? 'image-to-video' : 'text-to-video');

export function draftFrom(asset: Asset) {
  const r = asset.recipe as GenerateRequest;
  draft({ kind: r.task.endsWith('video') ? 'video' : 'image', prompt: r.prompt, negative: r.negative ?? '', image: r.image ?? null, endImage: r.endImage ?? null, references: r.references ?? [], models: { ...useDraft.getState().models, [r.task]: r.model }, duration: r.duration, aspect: r.aspect, resolution: r.resolution, audio: r.audio, seed: r.seed, params: r.params ?? {}, move: '' });
  ui({ view: 'generate' });
}
