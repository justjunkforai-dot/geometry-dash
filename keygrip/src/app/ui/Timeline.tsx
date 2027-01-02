import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { JOINS, joinById, layout, type Placed } from '../../engine/film.ts';
import type { Shot } from '../../engine/types.ts';
import { moveShot, removeShot, select, setJoin, useFilm } from '../state/film.ts';
import { setLength } from '../state/script.ts';
import { cues, plainLine } from '../../engine/narration.ts';
import { stateOf, timingFor, useVoice } from '../play/voice.ts';
import { ui, useUi } from '../state/ui.ts';
import { now, onTime, pause, seekFilm, usePlayer } from '../play/player.ts';
import { useMusic } from '../play/music.ts';
import { TileCanvas } from './Tile.tsx';
import { Button, seconds, Slider } from './controls.tsx';
import { ClipStrip } from './ClipStrip.tsx';
import { TakeTag } from './Filming.tsx';
import { Icon } from './icons.tsx';
import { shotLabel } from './Inspector.tsx';
import { effectPatch, movePatch } from './patches.ts';

const LEAST = 26, MOST = 130, STRIP = 50;

export function Timeline() {
  const film = useFilm((s) => s.film), shotId = useFilm((s) => s.shotId), join = useUi((s) => s.join), music = useMusic(), scroller = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), [width, setWidth] = useState(800), [drop, setDrop] = useState<number | null>(null);
  const lay = useMemo(() => layout(film), [film]), scale = Math.min(MOST, Math.max(LEAST, (width - 76) / Math.max(1, lay.total)));
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); o.observe(scroller.current!); return () => o.disconnect(); }, []);
  useEffect(() => onTime((t) => {
    const x = t * scale, s = scroller.current; if (!head.current || !s) return;
    head.current.style.transform = `translateX(${x}px)`;
    if (usePlayer.getState().playing && s.scrollWidth > s.clientWidth + 2 && (x < s.scrollLeft || x > s.scrollLeft + s.clientWidth - 40)) s.scrollLeft = Math.max(0, x - 40);
  }), [scale]);
  const scrub = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); seekFilm((e.clientX - r.left) / scale); };
  const every = [0.5, 1, 2, 5, 10, 20].find((v) => v * scale >= 54) ?? 30, marks = Array.from({ length: Math.floor(lay.total / every) + 1 }, (_, i) => i * every), joined = join ? lay.placed.find((p) => p.shot.id === join) : undefined;
  return (
    <div className="timeline">
      {joined && film.shots[joined.index + 1] && <JoinBar p={joined} />}
      <div className="timeline-scroll" ref={scroller}>
        <div className="timeline-in" style={{ width: lay.total * scale + 76 }}>
          <div className="ruler" style={{ width: Math.max(40, lay.total * scale) }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pause(); scrub(e); }} onPointerMove={(e) => { if (e.buttons) scrub(e); }}>
            {marks.map((m) => <span key={m} style={{ left: m * scale }}>{every < 1 ? m.toFixed(1) : m}</span>)}
          </div>
          <div className="clips">
            {lay.placed.map((p) => <Clip key={p.shot.id} p={p} scale={scale} on={p.shot.id === shotId} onDrop={setDrop} all={lay.placed} beats={music?.beats} />)}
            {lay.placed.slice(0, -1).map((p) => <button key={p.shot.id} type="button" className="join" data-on={join === p.shot.id || undefined} data-kind={p.join.kind} style={{ left: (p.end - p.overlap / 2) * scale }} title={`${joinById.get(p.join.kind)?.label}. Change the transition.`} aria-label={`Transition after ${shotLabel(p.shot)}: ${joinById.get(p.join.kind)?.label}`} onClick={() => ui({ join: join === p.shot.id ? null : p.shot.id })}><Icon name={p.join.kind === 'cut' ? 'cut' : 'dissolve'} size={14} /></button>)}
            {drop !== null && <i className="drop-line" style={{ left: drop * scale }} />}
            <button type="button" className="clip-add" style={{ left: lay.total * scale + 8 }} aria-label="Add a shot" title="Add a shot" onClick={() => ui({ panel: 'pictures' })}><Icon name="plus" /></button>
          </div>
          {film.shots.some((s) => s.line) && <VoiceLane scale={scale} lay={lay} />}
          {film.music && <MusicLane width={lay.total * scale} scale={scale} total={lay.total} />}
          <div className="playhead" ref={head} style={{ transform: `translateX(${now() * scale}px)` }} />
        </div>
      </div>
    </div>
  );
}

function Clip({ p, scale, on, onDrop, all, beats }: { p: Placed; scale: number; on: boolean; onDrop: (at: number | null) => void; all: Placed[]; beats?: number[] }) {
  const { shot } = p, w = p.shot.duration * scale, drag = useRef<{ x: number; moved: boolean; to: number } | null>(null), [shift, setShift] = useState(0), offset = useFilm((s) => s.film.music?.offset ?? 0);
  const move = (e: PointerEvent) => {
    const d = drag.current; if (!d || e.pointerType === 'touch') return;
    const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 7) return;
    d.moved = true; setShift(dx);
    const centre = (p.start + p.shot.duration / 2) + dx / scale, others = all.filter((q) => q !== p); d.to = others.filter((q) => (q.start + q.end) / 2 < centre).length;
    onDrop(d.to < others.length ? others[d.to].start : all[all.length - 1].end);
  };
  const up = () => { const d = drag.current; drag.current = null; setShift(0); onDrop(null); if (d?.moved && d.to !== p.index) moveShot(shot.id, d.to); };
  const trim = (e: PointerEvent<HTMLElement>) => {
    if (!e.buttons) return; e.stopPropagation();
    const r = e.currentTarget.parentElement!.getBoundingClientRect(); let d = Math.round(((e.clientX - r.left) / scale) * 10) / 10;
    // With music under the film, the end of a shot snaps to the beat.
    const near = beats?.map((b) => b - offset - p.start).find((b) => Math.abs(b - (e.clientX - r.left) / scale) < 7 / scale); if (near !== undefined) d = Math.round(near * 1000) / 1000;
    setLength(shot.id, Math.min(shot.clip ? 30 : 60, Math.max(0.5, d)));
  };
  const n = Math.max(1, Math.min(8, Math.round(w / (STRIP * 1.5))));
  return (
    <div className="clip" data-on={on || undefined} data-dragging={shift !== 0 || undefined} style={{ left: p.start * scale, width: Math.max(18, w - 3), transform: shift ? `translateX(${shift}px)` : undefined }}>
      <button type="button" className="clip-body" aria-pressed={on} aria-label={`Shot ${p.index + 1}: ${shotLabel(shot)}, ${seconds(shot.duration)}`} onClick={() => select(shot.id)} onPointerDown={(e) => { drag.current = { x: e.clientX, moved: false, to: p.index }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); removeShot(shot.id); } if (e.altKey && e.key === 'ArrowLeft' && p.index > 0) { e.preventDefault(); e.stopPropagation(); moveShot(shot.id, p.index - 1); } if (e.altKey && e.key === 'ArrowRight' && p.index < all.length - 1) { e.preventDefault(); e.stopPropagation(); moveShot(shot.id, p.index + 1); } }}>
        <span className="clip-frames">{shot.clip ? <ClipStrip shot={shot} count={n} /> : Array.from({ length: n }, (_, i) => <TileCanvas key={i} spec={{ kind: 'frame', shot, t: (i + 0.5) / n }} />)}</span><TakeTag shot={shot.id} />
        <span className="clip-foot">{chips(shot).map((c, i) => <i key={i} style={{ background: c }} />)}<span>{shotLabel(shot)}</span></span>
      </button>
      <span className="clip-trim" role="slider" aria-label={`Length of ${shotLabel(shot)}`} aria-valuenow={shot.duration} aria-valuetext={seconds(shot.duration)} tabIndex={on ? 0 : -1} onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); select(shot.id); }} onPointerMove={trim} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0; if (d) { e.preventDefault(); e.stopPropagation(); setLength(shot.id, Math.max(0.5, Math.round((shot.duration + d) * 10) / 10)); } }} />
    </div>
  );
}
const chips = (s: Shot) => [...s.moves.map((m) => movePatch(m.id).fill), ...s.effects.map((e) => effectPatch(e.id).fill)];

function JoinBar({ p }: { p: Placed }) {
  const { join, shot } = p;
  return (
    <div className="join-bar" role="group" aria-label="Transition">
      <div className="join-kinds">{JOINS.map((j) => <button key={j.id} type="button" aria-pressed={join.kind === j.id} title={j.hint} onClick={() => setJoin(shot.id, { kind: j.id, duration: join.kind === 'cut' || j.id === 'cut' ? j.duration : join.duration })}>{j.label}</button>)}</div>
      {join.kind !== 'cut' && <Slider label="Length" value={join.duration} min={0.1} max={2} step={0.05} reset={joinById.get(join.kind)!.duration} show={(v) => `${v.toFixed(2)} s`} onChange={(duration) => setJoin(shot.id, { ...join, duration }, 'join')} />}
      <Button kind="quiet" icon="close" aria-label="Close transitions" onClick={() => ui({ join: null })} />
    </div>
  );
}

function MusicLane({ width, scale, total }: { width: number; scale: number; total: number }) {
  const ref = useRef<HTMLCanvasElement>(null), music = useMusic(), film = useFilm((s) => s.film.music)!;
  useEffect(() => {
    const c = ref.current!, dpr = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(Math.min(width, 8000) * dpr)), h = Math.round(c.clientHeight * dpr); c.width = w; c.height = h;
    const g = c.getContext('2d')!; if (!music) return;
    g.fillStyle = '#a0a0a0';
    const { peaks, rate } = music;
    for (let x = 0; x < w; x += 2) { const t0 = film.offset + (x / w) * total, a = Math.floor(t0 * rate), b = Math.max(a + 1, Math.floor((t0 + (2 / w) * total) * rate)); let v = 0; for (let i = a; i < b && i < peaks.length; i++) v = Math.max(v, peaks[i]); const y = Math.max(1, v * h * 0.92 * Math.min(1, film.volume + 0.15)); g.fillRect(x, (h - y) / 2, 1.3, y); }
    g.fillStyle = '#e7c71f';
    for (const b of music.beats) { const x = (b - film.offset) * scale * dpr; if (x >= 0 && x < w) g.fillRect(Math.round(x), 0, Math.max(1, dpr * 0.8), music.bars.has(b) ? h * 0.34 : h * 0.16); }
  }, [music, width, film.offset, film.volume, total, scale]);
  return <button type="button" className="music-lane" style={{ width }} onClick={() => ui({ panel: 'sound' })} aria-label={`Music: ${film.name}`}><canvas ref={ref} /><span>{film.name}</span></button>;
}

/** What is said, where it is said. A line that is still being read is shown hatched. */
function VoiceLane({ scale, lay }: { scale: number; lay: ReturnType<typeof layout> }) {
  const film = useFilm((s) => s.film), takes = useVoice((s) => s.takes), shotId = useFilm((s) => s.shotId), list = useMemo(() => cues(film, timingFor(film), lay), [film, takes, lay]);
  return (
    <div className="voice-lane" style={{ width: lay.total * scale }} aria-label="Voice">
      {list.map((c) => <button key={c.placed.shot.id} type="button" data-state={stateOf(film, c.placed.shot, takes)} data-on={c.placed.shot.id === shotId || undefined} style={{ left: c.at * scale, width: Math.max(6, c.timing.duration * scale) }} title={plainLine(c.placed.shot.line ?? '')} onClick={() => { select(c.placed.shot.id); ui({ panel: 'script', script: 'lines' }); }}><span>{plainLine(c.placed.shot.line ?? '')}</span></button>)}
    </div>
  );
}
