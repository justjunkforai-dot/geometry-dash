import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cardTitle } from '../../engine/cards.ts';
import type { Aspect, Cover, Title } from '../../engine/types.ts';
import { fileName, saveFile } from '../host.ts';
import { COVER_SHAPES, coverWords, CROP, startCover } from '../../engine/cover.ts';
import { coverFile, drawCover } from '../play/cover.ts';
import { TITLE_STYLES } from '../play/titles.ts';
import { edit, useFilm } from '../state/film.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { Button, Choice, DialogBox, seconds, Slider, Toggle } from './controls.tsx';
import { SourceThumb } from './Script.tsx';
import { Inks } from './Words.tsx';

const limit = (v: number) => Math.min(1, Math.max(0, v));
/** The picture people see before they press play. */
export function CoverDialog() {
  const film = useFilm((s) => s.film), [first] = useState(() => startCover(film)), cover = film.cover ?? first, t = cover.title, shot = film.shots.find((s) => s.id === cover.shot) ?? film.shots[0], words = useMemo(() => coverWords(film), [film]);
  const [shape, setShape] = useState<Aspect>(film.shape === '16:9' || film.shape === '1:1' ? film.shape : '9:16'), [crop, setCrop] = useState(true), [busy, setBusy] = useState(false), canvas = useRef<HTMLCanvasElement>(null), placed = useRef<Title | null>(null), drag = useRef<{ x: number; y: number; t: Title } | null>(null);
  const dims = COVER_SHAPES.find((s) => s.value === shape)!, set = (p: Partial<Cover>, tag = '') => edit((f) => ({ ...f, cover: { ...(f.cover ?? first), ...p } }), tag && `cover.${tag}`), title = (p: Partial<Title>, tag = '') => set({ title: { ...(useFilm.getState().film.cover ?? first).title, ...p } }, tag);
  /** From here on the words stay where the person put them. */
  const hold = (): Title => { const { auto: _, placed: __, ...rest } = placed.current ?? t; return { ...rest, start: t.start, end: t.end }; };
  useEffect(() => { let old = false; const wait = setTimeout(() => void drawCover(canvas.current!, film, cover, shape, () => old).then((at) => { if (!old && at) placed.current = at; }, problem), 30); return () => { old = true; clearTimeout(wait); }; }, [cover, shape, shot?.source]); // eslint-disable-line
  const move = (x: number, y: number, base: Title) => set({ title: { ...base, x: Math.abs(x - 0.5) < 0.015 ? 0.5 : limit(x), y: limit(y) } }, 'place');
  const point = (e: PointerEvent<HTMLDivElement>) => { const d = drag.current, r = e.currentTarget.getBoundingClientRect(); if (d && e.buttons) move(d.t.x + (e.clientX - d.x) / r.width, d.t.y + (e.clientY - d.y) / r.height, d.t); };
  const key = (e: KeyboardEvent) => { const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]; if (!by || !t.text.trim()) return; e.preventDefault(); const h = hold(), step = e.shiftKey ? 0.05 : 0.01; set({ title: { ...h, x: limit(h.x + by[0] * step), y: limit(h.y + by[1] * step) } }, 'place'); };
  const save = async (shapes: typeof COVER_SHAPES) => { setBusy(true); try { let n = 0; for (const s of shapes) if (await saveFile(await coverFile(film, cover, s.value), fileName(`${film.name} cover ${s.file}`, 'jpg'))) n++; if (n) toast(n > 1 ? `Saved ${n} covers.` : 'Saved.'); } catch (e) { problem(e); } finally { setBusy(false); } };
  if (!shot) return null;
  return (
    <DialogBox title="Cover" wide onClose={() => ui({ dialog: null })} footer={<><Button disabled={busy} onClick={() => void save(COVER_SHAPES)}>Save all three</Button><Button kind="primary" icon="save" disabled={busy} onClick={() => void save([dims])}>Save cover</Button></>}>
      <div className="cover">
        <div className="cover-view">
          <div className="cover-stage" style={{ aspectRatio: `${dims.width} / ${dims.height}`, '--a': dims.width / dims.height } as React.CSSProperties} tabIndex={0} role="group" aria-label="Cover. Drag the words, or move them with the arrow keys." onKeyDown={key}
            onPointerDown={(e) => { if (!t.text.trim()) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, t: hold() }; }} onPointerMove={point} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <canvas ref={canvas} width={Math.round(dims.width / 2)} height={Math.round(dims.height / 2)} />
            {shape === '9:16' && crop && <><i style={{ top: `${CROP * 100}%` }} /><i style={{ bottom: `${CROP * 100}%` }} /></>}
          </div>
          <Choice label="Shape" hideLabel value={shape} options={COVER_SHAPES} onChange={setShape} />
        </div>
        <div className="form">
          <div className="field"><span>Picture</span><div className="cover-shots" role="group" aria-label="Picture">{film.shots.map((s, i) => <button key={s.id} type="button" aria-pressed={s.id === shot.id} aria-label={`Shot ${i + 1}`} onClick={() => set({ shot: s.id })}><SourceThumb source={s.source} /></button>)}</div></div>
          <Slider label="Moment" value={cover.t} min={0} max={1} step={0.01} show={(v) => seconds(v * shot.duration)} onChange={(v) => set({ t: v }, 't')} />
          <label className="field"><span>Words</span><textarea rows={2} value={t.text} maxLength={80} placeholder="Two to four words" onChange={(e) => title({ text: e.target.value }, 'text')} /></label>
          {words.length > 0 && <div className="cover-words" role="group" aria-label="Words from this video">{words.map((w) => <button key={w} type="button" onClick={() => title(t.style === 'stack' ? { text: cardTitle(w).text } : { text: w })}>{w}</button>)}</div>}
          <Choice label="Style" value={t.style} options={TITLE_STYLES.filter((s) => s.id !== 'caption').map((s) => ({ value: s.id, label: s.label }))} onChange={(style) => title(style === 'stack' ? { style, auto: true, x: 0.5, size: 1 } : { style, auto: undefined, placed: undefined, y: 0.3, size: 1.3 })} />
          <Slider label="Size" value={t.size} min={0.4} max={2.5} reset={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(size) => title({ size }, 'size')} />
          <Inks value={t.color} onPick={(color, tag) => set({ title: { ...hold(), color } }, tag)} />
          {!shot.clip && <Toggle label="Behind the subject" hint="Stands in the scene, not on top of it" checked={placed.current?.behind ?? t.behind} onChange={(behind) => set({ title: { ...hold(), behind } })} />}
          {t.auto ? null : <div><Button kind="quiet" icon="retry" onClick={() => title({ auto: true, style: 'stack', x: 0.5, size: 1, color: '#f3f3f2', placed: undefined })}>Place the words for me</Button></div>}
          {shape === '9:16' && <Toggle label="Show what profile pages cut off" hint="They show the part between the lines" checked={crop} onChange={setCrop} />}
          <Toggle label="End the video on it" hint="For apps that only let you pick a frame. It stays for a tenth of a second." checked={!!cover.last} onChange={(last) => set({ last })} />
        </div>
      </div>
    </DialogBox>
  );
}
