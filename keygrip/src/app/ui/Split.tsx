import { useEffect, useRef } from 'react';
import { drawLoop, LOOPS } from '../../engine/loops/index.ts';
import { stacked } from '../../engine/split.ts';
import { filmAspect } from '../play/frame.ts';
import { useFilm } from '../state/film.ts';
import { assetOf, useLibrary } from '../state/library.ts';
import { setSplit } from '../state/script.ts';
import { Button, Choice, clock, Slider } from './controls.tsx';
import { FileButton, takeFiles, Thumb } from './Pictures.tsx';
import { problem } from '../state/ui.ts';

/** A loop on a small tile. It stands still until someone points at it. */
function LoopTile({ id, label, hint, look, accent, on, onPick }: (typeof LOOPS)[number] & { accent: string; on: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null), run = useRef(0), paint = useRef<(t: number) => void>(() => {});
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, dpr = Math.min(2, devicePixelRatio || 1);
    paint.current = (t) => { const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (!w) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } drawLoop(g, id, t, w, h, accent); };
    paint.current(look); const o = new ResizeObserver(() => paint.current(look)); o.observe(c); return () => { o.disconnect(); cancelAnimationFrame(run.current); };
  }, [id, accent, look]);
  const start = () => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const from = performance.now(), step = (now: number) => { paint.current(look + Math.max(0, now - from) / 1000); run.current = requestAnimationFrame(step); }; cancelAnimationFrame(run.current); run.current = requestAnimationFrame(step); }, stop = () => cancelAnimationFrame(run.current);
  return <button type="button" className="caption-tile" aria-pressed={on} onClick={onPick} title={hint} onPointerEnter={start} onPointerLeave={stop}><canvas ref={ref} aria-hidden="true" /><span>{label}</span></button>;
}

/** What runs beside the film: one of the loops, or a video of the person's own. */
export function SplitFields() {
  const film = useFilm((s) => s.film), split = film.split, accent = film.captions?.accent ?? '#ffd60a', clips = useLibrary((s) => s.assets).filter((a) => a.kind === 'video' && a.duration), down = stacked(filmAspect(film)), own = split && assetOf(split.with);
  const pick = (what: string) => setSplit(split?.with === what ? null : { with: what, from: 0 });
  const add = (files: File[]) => { takeFiles(files, 'library').then((got) => { const v = got.find((a) => a.kind === 'video'); if (v) setSplit({ with: `asset:${v.id}`, from: 0 }); }).catch(problem); };
  return (
    <section className="split">
      <h3>Split screen</h3>
      <p className="fine">Something that keeps moving {down ? 'under' : 'next to'} your pictures. The loops are drawn by Keygrip, so they are yours to use.</p>
      <div className="caption-styles">
        {LOOPS.map((l) => <LoopTile key={l.id} {...l} accent={accent} on={split?.with === `loop:${l.id}`} onPick={() => pick(`loop:${l.id}`)} />)}
        {clips.map((a) => <button key={a.id} type="button" className="caption-tile" aria-pressed={split?.with === `asset:${a.id}`} title={a.name} onClick={() => pick(`asset:${a.id}`)}><Thumb asset={a} /><span>{a.name}</span></button>)}
      </div>
      <div className="row"><FileButton kind="plain" accept="video/*" multiple={false} onFiles={add}>Use a video of yours</FileButton>{split && <Button kind="quiet" onClick={() => setSplit(null)}>No split</Button>}</div>
      {split && <>
        <Choice label="Your pictures" value={split.side} options={[{ value: 'after', label: down ? 'On top' : 'On the left' }, { value: 'before', label: down ? 'At the bottom' : 'On the right' }]} onChange={(side) => setSplit({ side })} />
        <Slider label="Their share" value={split.share} min={0.3} max={0.75} reset={0.5} show={(v) => `${Math.round(v * 100)}%`} onChange={(share) => setSplit({ share }, 'share')} />
        {own ? <Slider label="Start the video at" value={Math.min(split.from, own.duration ?? 0)} min={0} max={Math.max(1, Math.floor(own.duration ?? 1))} step={0.5} show={(v) => clock(v).slice(0, -3)} onChange={(from) => setSplit({ from }, 'from')} /> : <Button icon="retry" onClick={() => setSplit({ from: Math.round(Math.random() * 400) / 10 })}>Start somewhere else</Button>}
      </>}
    </section>
  );
}
