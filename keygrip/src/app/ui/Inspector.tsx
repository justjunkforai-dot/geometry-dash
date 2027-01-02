import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { SPEEDS, speedAt } from '../../engine/moves/speed.ts';
import { moveById } from '../../engine/moves/catalog.ts';
import { effectById } from '../../engine/effects/catalog.ts';
import { lookById } from '../../engine/looks/catalog.ts';
import { layout } from '../../engine/film.ts';
import { LENS } from '../../engine/shot.ts';
import type { Adjust, Aspect, Film, Layer, Shot, SpeedId } from '../../engine/types.ts';
import { duplicateShot, edit, patchShot, removeShot, useFilm, useShot } from '../state/film.ts';
import { setLength } from '../state/script.ts';
import { onTime } from '../play/player.ts';
import { toast, ui } from '../state/ui.ts';
import { Button, Choice, EditableName, Empty, Group, seconds, Slider, Toggle } from './controls.tsx';
import { TakeGroup } from './Filming.tsx';
import { Icon } from './icons.tsx';
import { effectPatch, movePatch } from './patches.ts';

const percent = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;

export function Inspector() {
  const shot = useShot();
  if (!shot) return <div className="inspector"><Empty title="No shot selected"><p>Add a picture, and its camera settings appear here.</p></Empty></div>;
  return <div className="inspector" key={shot.id}><ShotHead shot={shot} /><TakeGroup shot={shot} />{!shot.clip && <Camera shot={shot} />}<Pace shot={shot} />{!shot.clip && <Effects shot={shot} />}{!shot.clip && <LensGroup shot={shot} />}<Picture shot={shot} /><SoundGroup shot={shot} /></div>;
}

function ShotHead({ shot }: { shot: Shot }) {
  return (
    <header className="shot-head">
      <EditableName value={shot.name} placeholder={shotLabel(shot)} label="Shot name" onCommit={(name) => patchShot({ name })} />
      <Button kind="quiet" icon="copy" aria-label="Duplicate shot" title="Duplicate shot" onClick={() => duplicateShot(shot.id)} />
      <Button kind="quiet" icon="trash" aria-label="Delete shot" title="Delete shot" onClick={() => removeShot(shot.id)} />
    </header>
  );
}
export const shotLabel = (s: Shot) => s.name || (s.clip ? 'Video clip' : s.moves.map((m) => moveById.get(m.id)?.label).filter(Boolean).join(' + ') || 'Still');

function Stack({ layers, name, patch, onChange, empty, onOpen }: { layers: Layer[]; name: (id: string) => string; patch: (id: string) => { fill: string }; onChange: (next: Layer[], tag?: string) => void; empty: string; onOpen: () => void }) {
  if (!layers.length) return <button type="button" className="stack-empty" onClick={onOpen}><Icon name="plus" size={16} />{empty}</button>;
  return (
    <ul className="stack">{layers.map((l) => (
      <li key={l.id}><i style={{ background: patch(l.id).fill }} /><Slider label={name(l.id)} value={l.amount} min={0} max={1.5} reset={1} show={percent} onChange={(amount) => onChange(layers.map((x) => (x.id === l.id ? { ...x, amount } : x)), `amount.${l.id}`)} />
        <Button kind="quiet" icon="close" aria-label={`Remove ${name(l.id)}`} onClick={() => onChange(layers.filter((x) => x.id !== l.id))} /></li>
    ))}</ul>
  );
}

function Camera({ shot }: { shot: Shot }) {
  return (
    <Group title="Camera" action={<Button kind="quiet" icon="target" onClick={() => ui({ aiming: true })}>Aim</Button>}>
      <Stack layers={shot.moves} name={(id) => moveById.get(id)?.label ?? id} patch={movePatch} empty="Choose a move" onOpen={() => ui({ panel: 'moves' })} onChange={(moves, tag) => patchShot({ moves }, tag)} />
      <Slider label="Depth" value={shot.relief} min={0} max={1.6} reset={1} show={percent} onChange={(relief) => patchShot({ relief }, 'relief')} />
    </Group>
  );
}

const curvePath = (id: SpeedId, curve: [number, number][], w: number, h: number, pad: number) => Array.from({ length: 33 }, (_, i) => { const t = i / 32; return `${i ? 'L' : 'M'}${(pad + t * (w - pad * 2)).toFixed(1)} ${(h - pad - speedAt(id, t, curve) * (h - pad * 2)).toFixed(1)}`; }).join('');

function Pace({ shot }: { shot: Shot }) {
  return (
    <Group title="Speed">
      <Slider label="Length" value={shot.duration} min={0.5} max={Math.max(12, Math.ceil(shot.duration))} step={0.1} show={seconds} onChange={(duration) => setLength(shot.id, duration)} />
      <div className="speeds" role="radiogroup" aria-label="Speed curve">{SPEEDS.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={shot.speed === s.id} title={`${s.label}. ${s.hint}`} onClick={() => patchShot((x) => ({ speed: s.id, ...(s.id === 'custom' && x.speed !== 'custom' ? { curve: [0, 0.25, 0.5, 0.75, 1].map((t) => [t, Math.min(1, Math.max(0, speedAt(x.speed, t, x.curve)))] as [number, number]) } : null) }))}>
          <svg viewBox="0 0 44 28" aria-hidden="true"><path d={curvePath(s.id, shot.curve, 44, 28, 4)} /></svg><span>{s.label}</span>
        </button>
      ))}</div>
      <Curve shot={shot} />
    </Group>
  );
}

const W = 260, H = 110, PAD = 10;
/** The pace of the move over time. A dot runs along it while the shot plays; with "Custom" the points can be dragged. */
function Curve({ shot }: { shot: Shot }) {
  const dot = useRef<SVGCircleElement>(null), svg = useRef<SVGSVGElement>(null), custom = shot.speed === 'custom', x = (t: number) => PAD + t * (W - PAD * 2), y = (v: number) => H - PAD - v * (H - PAD * 2);
  const path = useMemo(() => curvePath(shot.speed, shot.curve, W, H, PAD), [shot.speed, shot.curve]);
  useEffect(() => onTime((time) => { const p = layout(useFilm.getState().film).placed.find((q) => q.shot.id === shot.id); if (!p || !dot.current) return; const t = Math.min(1, Math.max(0, (time - p.start) / p.shot.duration)); dot.current.setAttribute('cx', String(x(t))); dot.current.setAttribute('cy', String(y(speedAt(p.shot.speed, t, p.shot.curve)))); }), [shot.id]);
  const set = (i: number, nx: number, ny: number) => patchShot((s) => ({ curve: s.curve.map((q, n) => (n !== i ? q : [i === 0 ? 0 : i === s.curve.length - 1 ? 1 : Math.min(s.curve[i + 1][0] - 0.03, Math.max(s.curve[i - 1][0] + 0.03, nx)), Math.min(1, Math.max(0, ny))] as [number, number])) }), 'curve');
  const drag = (i: number) => (e: PointerEvent) => { if (!e.buttons) return; const r = svg.current!.getBoundingClientRect(); set(i, (((e.clientX - r.left) / r.width) * W - PAD) / (W - PAD * 2), 1 - (((e.clientY - r.top) / r.height) * H - PAD) / (H - PAD * 2)); };
  const addPoint = (e: React.MouseEvent) => { if (!custom || shot.curve.length > 8) return; const r = svg.current!.getBoundingClientRect(), nx = Math.min(0.97, Math.max(0.03, (((e.clientX - r.left) / r.width) * W - PAD) / (W - PAD * 2))); patchShot((s) => ({ curve: [...s.curve, [nx, speedAt('custom', nx, s.curve)] as [number, number]].sort((a, b) => a[0] - b[0]) })); };
  return (
    <svg ref={svg} className="curve" data-custom={custom || undefined} viewBox={`0 0 ${W} ${H}`} role={custom ? 'group' : 'img'} aria-label={custom ? 'Speed curve. Drag the points, double-click to add one.' : 'Speed curve'} onDoubleClick={addPoint}>
      <path className="curve-grid" d={`M${PAD} ${H - PAD}H${W - PAD}M${PAD} ${PAD}H${W - PAD}`} /><path className="curve-line" d={path} />
      {custom && shot.curve.map((p, i) => <circle key={i} className="curve-point" cx={x(p[0])} cy={y(p[1])} r="6" tabIndex={0} role="slider" aria-label={`Point ${i + 1}`} aria-valuenow={Math.round(p[1] * 100)} aria-valuetext={`${Math.round(p[1] * 100)}% of the way at ${Math.round(p[0] * 100)}% of the time`}
        onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={drag(i)} onDoubleClick={(e) => { e.stopPropagation(); if (i > 0 && i < shot.curve.length - 1) patchShot((s) => ({ curve: s.curve.filter((_, n) => n !== i) })); }}
        onKeyDown={(e) => { const d = ({ ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(i, p[0] + d[0], p[1] + d[1]); } if (e.key === 'Delete' && i > 0 && i < shot.curve.length - 1) { e.stopPropagation(); patchShot((s) => ({ curve: s.curve.filter((_, n) => n !== i) })); } }} />)}
      <circle ref={dot} className="curve-dot" r="4" />
    </svg>
  );
}

function Effects({ shot }: { shot: Shot }) {
  return <Group title="Effects" action={shot.effects.length ? <Button kind="quiet" icon="retry" title="Roll the dice: same effect, different snowflakes" onClick={() => patchShot({ seed: 1 + Math.floor(Math.random() * 998) })}>Vary</Button> : undefined}><Stack layers={shot.effects} name={(id) => effectById.get(id)?.label ?? id} patch={effectPatch} empty="Choose an effect" onOpen={() => ui({ panel: 'effects' })} onChange={(effects, tag) => patchShot({ effects }, tag)} /></Group>;
}

const STOPS = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
function LensGroup({ shot }: { shot: Shot }) {
  const { lens } = shot, set = (patch: Partial<Shot['lens']>, tag = '') => patchShot((s) => ({ lens: { ...s.lens, ...patch } }), tag), stop = STOPS.reduce((b, v, i) => (Math.abs(v - lens.aperture) < Math.abs(STOPS[b] - lens.aperture) ? i : b), 0);
  return (
    <Group title="Lens">
      <Slider label="Focal length" value={lens.mm} min={18} max={135} step={1} reset={LENS.mm} from={LENS.mm} show={(v) => `${Math.round(v)} mm`} onChange={(mm) => set({ mm }, 'mm')} />
      <Slider label="Aperture" value={STOPS.length - 1 - stop} min={0} max={STOPS.length - 1} step={1} reset={0} show={(v) => { const f = STOPS[STOPS.length - 1 - Math.round(v)]; return f >= 22 ? 'All sharp' : `f/${f}`; }} onChange={(v) => set({ aperture: STOPS[STOPS.length - 1 - v] }, 'aperture')} />
      <Slider label="Motion blur" value={lens.shutter} min={0} max={360} step={15} reset={LENS.shutter} show={(v) => (v ? `${v}°` : 'Off')} onChange={(shutter) => set({ shutter }, 'shutter')} />
      <Toggle label="Anamorphic" hint="Oval blur and long flares" checked={lens.anamorphic} onChange={(anamorphic) => set({ anamorphic })} />
    </Group>
  );
}

const DIALS: { key: keyof Adjust; label: string; min: number; max: number }[] = [
  { key: 'exposure', label: 'Exposure', min: -1.5, max: 1.5 }, { key: 'contrast', label: 'Contrast', min: -1, max: 1 }, { key: 'saturation', label: 'Saturation', min: -1, max: 1 }, { key: 'warmth', label: 'Warmth', min: -1, max: 1 },
  { key: 'glow', label: 'Glow', min: 0, max: 1 }, { key: 'grain', label: 'Grain', min: 0, max: 1 }, { key: 'vignette', label: 'Vignette', min: 0, max: 1 }, { key: 'fringe', label: 'Fringe', min: 0, max: 1 },
];
function Picture({ shot }: { shot: Shot }) {
  const many = useFilm((s) => s.film.shots.length > 1), set = (key: keyof Adjust, v: number) => patchShot((s) => ({ adjust: { ...s.adjust, [key]: v } }), `adjust.${key}`);
  const share = () => { edit((f) => ({ ...f, shots: f.shots.map((s) => ({ ...s, look: { ...shot.look }, adjust: { ...shot.adjust } })) })); toast('Every shot now has this look.'); };
  return (
    <Group title="Colour" action={<Button kind="quiet" icon="look" onClick={() => ui({ panel: 'looks' })}>{lookById.get(shot.look.id)?.label ?? 'Looks'}</Button>}>
      {DIALS.map((d) => <Slider key={d.key} label={d.label} value={shot.adjust[d.key]} min={d.min} max={d.max} reset={0} from={0} show={d.min < 0 ? signed : percent} onChange={(v) => set(d.key, v)} />)}
      <Choice label="Black bars" value={shot.adjust.letterbox} options={[{ value: 0, label: 'Off' }, { value: 1.85, label: '1.85' }, { value: 2.39, label: '2.39' }]} onChange={(v) => set('letterbox', v)} />
      {many && <Button onClick={share}>Use this look on every shot</Button>}
    </Group>
  );
}

function SoundGroup({ shot }: { shot: Shot }) {
  return (
    <Group title="Sound of this shot">
      <Toggle label={shot.clip ? 'Clip sound' : 'Camera and effects'} hint={shot.clip ? 'Heard at normal speed only' : 'Made to fit the move'} checked={shot.sound.on} onChange={(on) => patchShot((s) => ({ sound: { ...s.sound, on } }))} />
      {shot.sound.on && <Slider label="Volume" value={shot.sound.volume} min={0} max={1.2} reset={0.8} show={percent} onChange={(volume) => patchShot((s) => ({ sound: { ...s.sound, volume } }), 'volume')} />}
    </Group>
  );
}

export const SHAPES: { value: Aspect; label: string; w: number; h: number }[] = [{ value: 'source', label: 'Original', w: 15, h: 11 }, { value: '16:9', label: '16:9', w: 18, h: 10 }, { value: '9:16', label: '9:16', w: 9, h: 16 }, { value: '1:1', label: '1:1', w: 13, h: 13 }, { value: '4:5', label: '4:5', w: 12, h: 15 }, { value: '21:9', label: '21:9', w: 20, h: 8.6 }];
export function FilmFrame() {
  const shape = useFilm((s) => s.film.shape), fps = useFilm((s) => s.film.fps);
  return (
    <div className="film-frame">
      <Choice label="Frame" hideLabel value={shape} options={SHAPES.map((s) => ({ value: s.value, title: s.value === 'source' ? 'Same shape as the picture' : s.label, label: <><svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true"><rect x={(20 - s.w) / 2 + 0.7} y={(18 - s.h) / 2 + 0.7} width={s.w - 1.4} height={s.h - 1.4} rx="1" /></svg><span className={s.value === 'source' ? 'sr' : ''}>{s.label}</span></> }))} onChange={(v) => edit((f) => ({ ...f, shape: v }))} />
      <label className="select"><span className="sr">Frames per second</span><select value={fps} onChange={(e) => edit((f) => ({ ...f, fps: Number(e.target.value) as Film['fps'] }))}><option value={24}>24 fps</option><option value={30}>30 fps</option><option value={60}>60 fps</option></select></label>
    </div>
  );
}
