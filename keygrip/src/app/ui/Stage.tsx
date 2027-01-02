import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { attach, now, onTime, pause, resize, seek, setSound, toggle, usePlayer } from '../play/player.ts';
import { filmAspect } from '../play/frame.ts';
import { assetOf, useLibrary } from '../state/library.ts';
import { currentShot, patchShot, useFilm, useShot } from '../state/film.ts';
import { overall, retry, STAGE_TEXT, useScenes } from '../state/scenes.ts';
import { sampleUrl } from '../state/samples.ts';
import { ui, useUi } from '../state/ui.ts';
import { layout } from '../../engine/film.ts';
import { CAPTIONS } from '../../engine/captions.ts';
import { setCaptions } from '../state/script.ts';
import { splitAreas, type Area } from '../../engine/split.ts';
import { Button } from './controls.tsx';
import { Icon } from './icons.tsx';
import { FileButton, takeFiles, useAssetUrl } from './Pictures.tsx';

export function Stage() {
  const area = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [size, setSize] = useState({ w: 0, h: 0 });
  const film = useFilm((s) => s.film), shot = useShot(), state = useScenes((s) => (shot && !shot.clip ? s.scenes[shot.source] : undefined)), { shown, playing } = usePlayer(), aiming = useUi((s) => s.aiming), muted = useUi((s) => !s.sound), first = useFilm((s) => s.untouched) && muted && film.shots.some((s) => s.line);
  useLibrary((s) => s.assets.length);
  const aspect = filmAspect(film);
  useEffect(() => attach(canvas.current!), []);
  useLayoutEffect(() => {
    const fit = () => { const r = area.current!.getBoundingClientRect(); let w = r.width, h = w / aspect; if (h > r.height) { h = r.height; w = h * aspect; } w = Math.floor(w); h = Math.floor(h); setSize({ w, h }); resize(w, h); };
    fit(); const o = new ResizeObserver(fit); o.observe(area.current!); return () => o.disconnect();
  }, [aspect]);
  const empty = !shot, busy = state?.status === 'loading' ? state : null, failed = state?.status === 'failed' ? state.message : null;
  return (
    <div className="stage" ref={area}>
      <div className="stage-frame" style={{ width: size.w, height: size.h }} hidden={empty}>
        <canvas ref={canvas} className="stage-canvas" role="img" aria-label={shot ? `Preview of ${shot.name || 'this shot'}` : 'Preview'} onClick={() => { if (!aiming) toggle(); }} style={{ opacity: shown && !busy ? 1 : 0 }} />
        {busy && shot && <Developing source={shot.source} text={STAGE_TEXT[busy.stage]} value={overall(busy.stage, busy.value)} />}
        {failed && shot && <div className="stage-note" role="alert"><strong>This picture did not work</strong><p>{failed}</p><div className="row"><Button icon="retry" onClick={() => void retry(shot.source).catch(() => {})}>Try again</Button><Button onClick={() => ui({ panel: 'pictures' })}>Choose another</Button></div></div>}
        {shot && !failed && aspect < 0.8 && <SafeZone />}{shot && !busy && !failed && <><Aim /><TitleHandles w={size.w} h={size.h} area={splitAreas(film.split, aspect).film} /><CaptionHandle h={size.h} /></>}
        {first && shown && !busy && !aiming && <Button kind="primary" icon="sound" className="stage-sound" onClick={() => { seek(0); void setSound(true); }}>Play with sound</Button>}
        {!playing && shown && !busy && !aiming && <span className="stage-play" aria-hidden="true"><Icon name="play" size={34} /></span>}
      </div>
      {empty && <div className="stage-empty"><strong>Start with a photo</strong><p>Keygrip works out how deep it is, then lets a camera move through it.</p><FileButton onFiles={(f) => void takeFiles(f)}>Add photos or videos</FileButton></div>}
    </div>
  );
}

/** While a photo is being worked out, its colour returns from left to right as the work proceeds. */
function Developing({ source, text, value }: { source: string; text: string; value: number }) {
  const asset = assetOf(source), own = useAssetUrl(asset), url = source.startsWith('sample:') ? sampleUrl(source.slice(7)) : own;
  return (
    <div className="developing" role="progressbar" aria-label={text} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      {url && <><img src={url} alt="" className="developing-grey" /><img src={url} alt="" style={{ clipPath: `inset(0 ${(1 - value) * 100}% 0 0)` }} /></>}
      <p><span>{text}</span><span>{Math.round(value * 100)}%</span></p>
    </div>
  );
}

/** The point the camera looks at. In the photo's own coordinates, so it is set on the untouched picture. */
function Aim() {
  const aiming = useUi((s) => s.aiming), shot = useShot(), asset = shot ? assetOf(shot.source) : undefined, own = useAssetUrl(aiming ? asset : undefined), box = useRef<HTMLDivElement>(null);
  const scene = useScenes((s) => { const x = shot && s.scenes[shot.source]; return x?.status === 'ready' ? x.scene : null; });
  useEffect(() => { if (aiming) pause(); }, [aiming]);
  if (!aiming || !shot || shot.clip || !scene) return null;
  const url = shot.source.startsWith('sample:') ? sampleUrl(shot.source.slice(7)) : own;
  const put = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); patchShot({ focus: { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) } }, 'focus'); };
  return (
    <div className="aim">
      <div className="aim-photo" ref={box} style={{ aspectRatio: `${scene.width} / ${scene.height}` }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); put(e); }} onPointerMove={(e) => { if (e.buttons) put(e); }}>
        {url && <img src={url} alt="The whole photo" draggable={false} />}
        <button type="button" className="aim-point" style={{ left: `${shot.focus.x * 100}%`, top: `${shot.focus.y * 100}%` }} aria-label="Camera target. Use the arrow keys to move it." autoFocus
          onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); patchShot((s) => ({ focus: { x: Math.min(1, Math.max(0, s.focus.x + d[0] * 0.01)), y: Math.min(1, Math.max(0, s.focus.y + d[1] * 0.01)) } }), 'focus'); } if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); ui({ aiming: false }); } }} />
      </div>
      <div className="aim-bar"><span>Drag to what the camera should look at</span><Button kind="quiet" onClick={() => patchShot({ focus: { x: scene.subject.x, y: scene.subject.y } })}>Find it for me</Button><Button kind="primary" onClick={() => ui({ aiming: false })}>Done</Button></div>
    </div>
  );
}

/** Titles can be dragged where they stand. Shown while the Text panel is open. */
function TitleHandles({ w: wide, h: high, area }: { w: number; h: number; area: Area }) {
  const w = wide * area.w, h = high * area.h, open = useUi((s) => s.panel === 'text'), chosen = useUi((s) => s.title), shot = useShot(), drag = useRef<{ i: number; dx: number; dy: number } | null>(null), root = useRef<HTMLDivElement>(null);
  useEffect(() => onTime(() => {
    const s = currentShot(useFilm.getState()), p = s && layout(useFilm.getState().film).placed.find((x) => x.shot.id === s.id);
    root.current?.querySelectorAll<HTMLElement>('[data-i]').forEach((el) => { const t = s?.titles[Number(el.dataset.i)], at = now() - (p?.start ?? 0); el.hidden = !t || at < t.start - 0.01 || at > t.end + 0.01; });
  }), [open, shot?.titles.length]);
  if (!open || !shot?.titles.length) return null;
  return (
    <div className="title-handles" ref={root} style={{ left: wide * area.x, top: high * area.y, width: w, height: h }}>
      {shot.titles.map((t, i) => (
        <button key={i} type="button" data-i={i} data-on={chosen === i || undefined} aria-label={`Title: ${t.text || 'empty'}. Drag to move.`} style={{ left: t.x * w, top: t.y * h }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); ui({ title: i }); drag.current = { i, dx: e.clientX - t.x * w, dy: e.clientY - t.y * h }; }}
          onPointerMove={(e) => { const d = drag.current; if (!d || !e.buttons) return; let x = (e.clientX - d.dx) / w, y = (e.clientY - d.dy) / h; if (Math.abs(x - 0.5) < 0.012) x = 0.5; if (Math.abs(y - 0.5) < 0.012) y = 0.5; patchShot((s) => ({ titles: s.titles.map((q, n) => (n === d.i ? { ...q, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) } : q)) }), 'title-place'); }}
          onPointerUp={() => { drag.current = null; }}
          onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); patchShot((s) => ({ titles: s.titles.map((q, n) => (n === i ? { ...q, x: q.x + d[0] * 0.01, y: q.y + d[1] * 0.01 } : q)) }), 'title-place'); } }} />
      ))}
    </div>
  );
}

/** Roughly what TikTok, Reels and Shorts lay over a tall video: a bar on top, the post text below, buttons on the right. */
function SafeZone() {
  const on = useUi((s) => s.safe && s.panel === 'script' && s.script === 'captions');
  return on ? <div className="safe" aria-hidden="true"><i /><i /><i /></div> : null;
}

/** The captions can be dragged up and down on the picture while their settings are open. */
function CaptionHandle({ h }: { h: number }) {
  const on = useUi((s) => s.panel === 'script' && s.script === 'captions'), c = useFilm((s) => s.film.captions), from = useRef<{ y: number; at: number } | null>(null);
  if (!on || !c?.on) return null;
  const put = (y: number) => setCaptions({ y: Math.min(0.92, Math.max(0.08, y)) }, 'y');
  return (
    <button type="button" className="caption-handle" role="slider" aria-label="Caption height" aria-orientation="vertical" aria-valuemin={8} aria-valuemax={92} aria-valuenow={Math.round((1 - c.y) * 100)} style={{ top: (c.y ?? CAPTIONS.y) * h }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, at: c.y }; }} onPointerMove={(e) => { if (e.buttons && from.current) put(from.current.at + (e.clientY - from.current.y) / h); }} onPointerUp={() => { from.current = null; }}
      onKeyDown={(e) => { const d = e.key === 'ArrowUp' ? -0.01 : e.key === 'ArrowDown' ? 0.01 : 0; if (d) { e.preventDefault(); e.stopPropagation(); put(c.y + d); } }} />
  );
}
