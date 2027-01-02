import { useEffect, useRef, useState } from 'react';
import type { Asset, Shot } from '../../engine/types.ts';
import { addAsset, assetUrl, useLibrary } from '../state/library.ts';
import { addShots, blankShot, currentShot, openFilm, patchShot, UNAIMED, useFilm, useShot } from '../state/film.ts';
import { useScenes } from '../state/scenes.ts';
import { SAMPLES, sampleUrl } from '../state/samples.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { newFilm } from '../../engine/film.ts';
import { play, usePlayer } from '../play/player.ts';
import { Button } from './controls.tsx';
import { Icon } from './icons.tsx';

export function useAssetUrl(asset: Asset | undefined): string | null {
  const [url, set] = useState<string | null>(null);
  useEffect(() => { let live = true; set(null); if (asset) assetUrl(asset).then((u) => { if (live) set(u); }, () => {}); return () => { live = false; }; }, [asset?.id]); // eslint-disable-line
  return url;
}

/** Builds a shot around a library item. Videos play as they are; photos get a camera. */
export async function shotFrom(source: string): Promise<Shot> {
  const asset = source.startsWith('asset:') ? useLibrary.getState().assets.find((a) => a.id === source.slice(6)) : undefined;
  if (asset?.kind === 'video') return { ...blankShot(source), moves: [], speed: 'linear', duration: Math.max(0.5, Math.min(asset.duration || 5, 30)), clip: { start: 0, length: Math.max(0.5, Math.min(asset.duration || 5, 30)), width: asset.width, height: asset.height } };
  const shot = blankShot(source);
  return shot;
}
/** Puts another picture into the current shot and keeps its camera work. */
export async function swapSource(source: string) {
  const shot = currentShot(useFilm.getState());
  if (!shot) return addShots([await shotFrom(source)]);
  const next = await shotFrom(source);
  if (next.clip || shot.clip) { patchShot({ ...next, id: shot.id, look: shot.look, adjust: shot.adjust, titles: shot.titles, line: shot.line, pause: shot.pause, brief: shot.brief, standIn: undefined }); return; }
  patchShot({ source, standIn: undefined, focus: { ...UNAIMED } });
}

const OPENERS = ['dolly-in', 'arc-left', 'truck-right', 'crane-up', 'arc-right', 'dolly-out'];
export async function takeFiles(files: Iterable<File>, place: 'auto' | 'library' = 'auto'): Promise<Asset[]> {
  const list = [...files].filter((f) => /^(image|video)\//.test(f.type)), added: Asset[] = [];
  if (!list.length) { toast('Keygrip opens photos and videos. Try a JPEG, PNG, WebP or MP4.', { kind: 'problem' }); return []; }
  for (const f of list) { try { added.push(await addAsset(f, { name: f.name })); } catch (e) { problem(e); } }
  if (!added.length || place === 'library') return added;
  const { untouched, film } = useFilm.getState(), shots: Shot[] = [];
  for (const [i, a] of added.entries()) { const s = await shotFrom(`asset:${a.id}`); if (!s.clip && (i > 0 || (!untouched && film.shots.length))) s.moves = [{ id: OPENERS[(i + (untouched ? 0 : film.shots.length)) % OPENERS.length], amount: 1 }]; shots.push(s); }
  // The opening sample is only there to show what happens; the first picture of one's own takes its place.
  if (untouched) openFilm({ ...newFilm(), shots }, false); else addShots(shots);
  ui({ view: 'studio', panel: 'moves' });
  if (!usePlayer.getState().playing) play();
  return added;
}

export function FileButton({ children, onFiles, accept = 'image/*,video/*', multiple = true, kind = 'primary', icon = 'upload' }: { children: string; onFiles: (f: File[]) => void; accept?: string; multiple?: boolean; kind?: 'primary' | 'plain' | 'quiet'; icon?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return <><Button kind={kind} icon={icon} onClick={() => ref.current!.click()}>{children}</Button><input ref={ref} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f); }} /></>;
}

export function Thumb({ asset }: { asset: Asset }) {
  const url = useAssetUrl(asset), state = useScenes((s) => s.scenes[`asset:${asset.id}`]);
  return (
    <span className="thumb">
      {url && (asset.kind === 'video' ? <video src={`${url}#t=0.1`} muted playsInline preload="metadata" onPointerEnter={(e) => void e.currentTarget.play().catch(() => {})} onPointerLeave={(e) => e.currentTarget.pause()} /> : <img src={url} alt="" loading="lazy" decoding="async" />)}
      {asset.kind === 'video' && <span className="thumb-tag"><Icon name="film" size={14} />{asset.duration ? `${asset.duration.toFixed(1)} s` : 'Video'}</span>}
      {state?.status === 'loading' && <span className="thumb-tag">Working</span>}
    </span>
  );
}

export function PicturesPanel() {
  const assets = useLibrary((s) => s.assets), shot = useShot(), many = useFilm((s) => s.film.shots.length > 0);
  const item = (source: string, label: string, picture: React.ReactNode) => (
    <div className="tile" key={source} data-on={shot?.source === source || undefined}>
      <button type="button" className="tile-pick" aria-pressed={shot?.source === source} onClick={() => void swapSource(source).catch(problem)} title={`Use ${label} in this shot`}>{picture}<span className="tile-label">{label}</span></button>
      {many && <button type="button" className="tile-add" aria-label={`Add ${label} as a new shot`} title="Add as a new shot" onClick={() => void shotFrom(source).then((s) => addShots([s]), problem)}><Icon name="plus" size={16} /></button>}
    </div>
  );
  return (
    <div className="library">
      <div className="library-top"><FileButton onFiles={(f) => void takeFiles(f)}>Add photos or videos</FileButton><p className="fine">Or drop them anywhere, or paste. Everything is worked out on this device.</p></div>
      <div className="chart">
        {assets.length > 0 && <section aria-label="Your pictures"><h3 className="chart-title">Yours</h3><div className="family">{assets.map((a) => item(`asset:${a.id}`, a.name, <Thumb asset={a} />))}</div></section>}
        <section aria-label="Samples"><h3 className="chart-title">Samples</h3><div className="family">{SAMPLES.map((s) => item(`sample:${s.id}`, s.label, <span className="thumb"><img src={sampleUrl(s.id)} alt="" loading="lazy" decoding="async" title={`Photo: ${s.by}`} /></span>))}</div></section>
      </div>
    </div>
  );
}
