import { useEffect, useRef } from 'react';
import type { Asset, Shot } from '../../engine/types.ts';
import { assetOf, useLibrary } from '../state/library.ts';
import { Icon } from './icons.tsx';
import { useAssetUrl } from './Pictures.tsx';

const COUNT = 8, strips = new Map<string, Promise<HTMLCanvasElement[]>>();
/** Small still frames of a video, spread over its length. Read once and kept. */
function stripOf(asset: Asset, url: string): Promise<HTMLCanvasElement[]> {
  let p = strips.get(asset.id);
  if (!p) {
    p = (async () => {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
      const on = (name: string) => new Promise<void>((ok, no) => { const timer = setTimeout(() => no(new Error('The video did not answer.')), 15_000); v.addEventListener(name, () => { clearTimeout(timer); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(timer); no(new Error('The video could not be read.')); }, { once: true }); });
      const ready = on('loadeddata'); v.src = url; await ready;
      const out: HTMLCanvasElement[] = [], h = 96, w = Math.max(1, Math.round((h * v.videoWidth) / v.videoHeight)), all = Number.isFinite(v.duration) ? v.duration : asset.duration || 1;
      for (let i = 0; i < COUNT; i++) {
        const there = on('seeked'); v.currentTime = Math.min(all - 0.02, ((i + 0.5) / COUNT) * all); await there;
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(v, 0, 0, w, h); out.push(c);
      }
      v.removeAttribute('src'); v.load(); return out;
    })();
    strips.set(asset.id, p); p.catch(() => strips.delete(asset.id));
  }
  return p;
}
/** What a clip shows over its length, for the timeline. */
export function ClipStrip({ shot, count }: { shot: Shot; count: number }) {
  useLibrary((s) => s.assets.length); const asset = assetOf(shot.source); return asset?.kind === 'video' ? <Strip key={asset.id} asset={asset} shot={shot} count={count} /> : <span className="clip-video"><Icon name="film" size={18} /></span>;
}
function Strip({ asset, shot, count }: { asset: Asset; shot: Shot; count: number }) {
  const ref = useRef<HTMLCanvasElement>(null), url = useAssetUrl(asset), { start, length } = shot.clip!;
  useEffect(() => {
    const c = ref.current; if (!c || !url) return; let live = true;
    void stripOf(asset, url).then((frames) => {
      if (!live) return; const scale = Math.min(2, devicePixelRatio), w = (c.width = Math.max(1, Math.round(c.clientWidth * scale))), h = (c.height = Math.max(1, Math.round(c.clientHeight * scale))), g = c.getContext('2d')!, cell = w / count;
      for (let i = 0; i < count; i++) {
        const at = (start + ((i + 0.5) / count) * length) / (asset.duration || length || 1), f = frames[Math.max(0, Math.min(COUNT - 1, Math.floor(at * COUNT)))], k = Math.max(cell / f.width, h / f.height), sw = cell / k, sh = h / k;
        g.drawImage(f, (f.width - sw) / 2, (f.height - sh) / 2, sw, sh, i * cell + (i ? 1 : 0), 0, cell, h);
      }
    }, () => {});
    return () => { live = false; };
  }, [asset, url, start, length, count]);
  return <canvas ref={ref} aria-hidden="true" />;
}
