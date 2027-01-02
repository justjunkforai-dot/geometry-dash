import type { Title } from '../../engine/types.ts';
import { layout } from '../../engine/film.ts';
import { patchShot, useFilm, useShot } from '../state/film.ts';
import { ui, useUi } from '../state/ui.ts';
import { seek } from '../play/player.ts';
import { IN, TITLE_STYLES } from '../play/titles.ts';
import { Button, Choice, Empty, seconds, Slider, Toggle } from './controls.tsx';

const INKS = [['#f3f3f2', 'White'], ['#141414', 'Black'], ['#e7c71f', 'Yellow'], ['#af363c', 'Red'], ['#383d96', 'Blue'], ['#67bdaa', 'Green']];
const START: Record<Title['style'], Partial<Title>> = { wide: { text: 'Opening title', y: 0.5, size: 1 }, plain: { text: 'A quiet line', y: 0.82, size: 1 }, stamp: { text: 'LOUD', y: 0.42, size: 1, behind: true }, stack: { text: '10\nSECONDS', y: 0.3, size: 1, behind: true }, caption: { text: 'What they say', y: 0.88, size: 1 } };

export const Inks = ({ value, onPick }: { value: string; onPick: (c: string, tag?: string) => void }) => <fieldset className="inks"><legend>Colour</legend>{INKS.map(([c, n]) => <button key={c} type="button" aria-label={n} title={n} aria-pressed={value === c} style={{ background: c }} onClick={() => onPick(c)} />)}<label title="Any colour" style={{ background: INKS.some(([c]) => c === value) ? undefined : value }}><span className="sr">Any colour</span><input type="color" value={value} onChange={(e) => onPick(e.target.value, 'ink')} /></label></fieldset>;

export function TextPanel() {
  const shot = useShot(), chosen = useUi((s) => s.title), i = shot && chosen !== null && shot.titles[chosen] ? chosen : null, t = i === null ? null : shot!.titles[i];
  if (!shot) return <Empty title="Add a picture first"><Button onClick={() => ui({ panel: 'pictures' })}>Open pictures</Button></Empty>;
  const show = (at: number) => { const p = layout(useFilm.getState().film).placed.find((x) => x.shot.id === shot.id); if (p) seek(p.start + Math.min(at + IN + 0.02, shot.duration - 0.02)); };
  const add = (style: Title['style']) => { const d = START[style], title: Title = { text: '', style, x: 0.5, y: 0.5, size: 1, color: '#f3f3f2', start: Math.min(0.4, shot.duration * 0.1), end: Math.max(0.6, shot.duration - 0.3), behind: false, ...d }; if (shot.clip) title.behind = false; patchShot((s) => ({ titles: [...s.titles, title] })); ui({ title: shot.titles.length }); show(title.start); };
  const set = (patch: Partial<Title>, tag = '') => patchShot((s) => ({ titles: s.titles.map((x, n) => (n === i ? { ...x, ...patch } : x)) }), tag);
  return (
    <div className="library">
      <div className="panel-scroll">
        <div className="styles">{TITLE_STYLES.map((s) => <button key={s.id} type="button" className={`style style-${s.id}`} onClick={() => add(s.id)} title={s.hint}><b>{s.label}</b><small>{s.hint}</small></button>)}</div>
        {shot.titles.length > 0 && <ul className="title-list">{shot.titles.map((x, n) => <li key={n}><button type="button" aria-pressed={n === i} onClick={() => { ui({ title: n === i ? null : n }); show(x.start); }}>{x.text.replace(/\n/g, ' ') || 'Empty title'}</button><Button kind="quiet" icon="trash" aria-label="Delete title" onClick={() => { patchShot((s) => ({ titles: s.titles.filter((_, k) => k !== n) })); ui({ title: null }); }} /></li>)}</ul>}
        {t && i !== null && (
          <div className="title-edit">
            <label className="field"><span>Text</span><textarea rows={2} value={t.text} maxLength={200} onChange={(e) => set({ text: e.target.value }, 'title-text')} /></label>
            <Choice label="Style" value={t.style} options={TITLE_STYLES.map((s) => ({ value: s.id, label: s.label }))} onChange={(style) => set({ style })} />
            {!shot.clip && <Toggle label="Behind the subject" hint="Stands in the scene, not on top of it" checked={t.behind} onChange={(behind) => set({ behind })} />}
            <Slider label="Size" value={t.size} min={0.4} max={2.5} reset={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(size) => set({ size }, 'title-size')} />
            <Slider label="Appears" value={Math.min(t.start, shot.duration)} min={0} max={shot.duration} step={0.05} show={seconds} onChange={(v) => set({ start: Math.min(v, t.end - 0.2) }, 'title-start')} />
            <Slider label="Leaves" value={Math.min(t.end, shot.duration)} min={0} max={shot.duration} step={0.05} show={seconds} onChange={(v) => set({ end: Math.max(v, t.start + 0.2) }, 'title-end')} />
            <Inks value={t.color} onPick={(color, tag) => set({ color }, tag && `title-${tag}`)} />
            <p className="fine">Drag the title on the picture to place it.</p>
          </div>
        )}
        <button type="button" className="to-cover" onClick={() => ui({ dialog: 'cover' })}><b>Cover</b><small>What people see before they press play</small></button>
      </div>
    </div>
  );
}
