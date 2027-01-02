import { useMemo, useRef, useState } from 'react';
import { FAMILIES, LOCAL_MOVES } from '../../engine/moves/catalog.ts';
import { EFFECTS } from '../../engine/effects/catalog.ts';
import { EFFECT_FAMILIES } from '../../engine/effects/types.ts';
import { LOOKS } from '../../engine/looks/catalog.ts';
import { MOST_LAYERS, patchShot, toggleLayer, useShot, withMove } from '../state/film.ts';
import { canFilm } from '../filming.ts';
import { play, usePlayer } from '../play/player.ts';
import { toast, ui } from '../state/ui.ts';
import { ChartTile } from './Tile.tsx';
import { Icon } from './icons.tsx';
import { PATCH } from './patches.ts';
import { Button, Empty, Slider } from './controls.tsx';

const start = () => { if (!usePlayer.getState().playing) play(); };

interface Entry { id: string; family: string; label: string; hint: string }
/** The library as a colour chart: every family opens with its patch, and the rest of its squares are your own picture. */
function Library({ kind, families, entries, active, pick, add, what }: { kind: 'move' | 'effect'; families: { id: string; label: string; hint: string }[]; entries: Entry[]; active: string[]; pick: (id: string) => void; add: (id: string) => void; what: string }) {
  const [q, setQ] = useState(''), scroller = useRef<HTMLDivElement>(null), query = q.trim().toLowerCase();
  const shown = useMemo(() => entries.filter((e) => !query || `${e.label} ${e.hint} ${families.find((f) => f.id === e.family)?.label}`.toLowerCase().includes(query)), [entries, query, families]);
  const present = families.filter((f) => shown.some((e) => e.family === f.id));
  return (
    <div className="library">
      <div className="library-top">
        <label className="search"><Icon name="search" size={18} /><span className="sr">Search {what}</span><input type="search" placeholder={`Search ${entries.length} ${what}`} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <nav className="patches" aria-label="Jump to a family">{families.map((f) => <button key={f.id} type="button" title={f.label} aria-label={f.label} disabled={!present.includes(f)} style={{ background: PATCH[f.id as keyof typeof PATCH].fill }} onClick={() => scroller.current?.querySelector(`[data-family="${f.id}"]`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })} />)}</nav>
      </div>
      <div className="chart" ref={scroller}>
        {present.map((f) => {
          const p = PATCH[f.id as keyof typeof PATCH];
          return (
            <section key={f.id} data-family={f.id} className="family" aria-label={f.label}>
              <div className="patch" style={{ background: p.fill, color: p.ink }}><h3>{f.label}</h3><p>{f.hint}</p></div>
              {shown.filter((e) => e.family === f.id).map((e) => <ChartTile key={e.id} spec={{ kind, id: e.id }} label={e.label} hint={e.hint} on={active.includes(e.id)} canAdd={active.length > 0 && (active.includes(e.id) ? active.length > 1 || kind === 'effect' : true)} onPick={() => pick(e.id)} onAdd={() => add(e.id)} />)}
            </section>
          );
        })}
        {!shown.length && <Empty title={`No ${what} called "${q.trim()}"`}><Button kind="quiet" onClick={() => setQ('')}>Show all</Button></Empty>}
      </div>
    </div>
  );
}

export function MovesPanel() {
  const shot = useShot();
  if (!shot) return <Empty title="Add a picture first"><Button onClick={() => ui({ panel: 'pictures' })}>Open pictures</Button></Empty>;
  if (shot.clip) return <ClipNote what="Camera moves" />;
  const active = shot.moves.map((m) => m.id);
  const add = (id: string) => {
    if (active.includes(id)) { if (active.length > 1) patchShot({ moves: shot.moves.filter((m) => m.id !== id) }); return; }
    if (active.length >= MOST_LAYERS) toast(`A shot can mix ${MOST_LAYERS} moves. The oldest one made room.`);
    patchShot((s) => withMove(s, id, 'add')); start();
  };
  return <Library kind="move" what="moves" families={FAMILIES} entries={LOCAL_MOVES} active={active} pick={(id) => { patchShot((s) => withMove(s, id, 'replace')); start(); }} add={add} />;
}

export function EffectsPanel() {
  const shot = useShot();
  if (!shot) return <Empty title="Add a picture first"><Button onClick={() => ui({ panel: 'pictures' })}>Open pictures</Button></Empty>;
  if (shot.clip) return <ClipNote what="Effects" />;
  const active = shot.effects.map((m) => m.id);
  const set = (id: string, mode: 'replace' | 'add') => {
    if (mode === 'add' && !active.includes(id) && active.length >= MOST_LAYERS) toast(`A shot can mix ${MOST_LAYERS} effects. The oldest one made room.`);
    patchShot((s) => ({ effects: toggleLayer(s.effects, id, mode) })); start();
  };
  return <Library kind="effect" what="effects" families={EFFECT_FAMILIES} entries={EFFECTS} active={active} pick={(id) => set(id, 'replace')} add={(id) => set(id, 'add')} />;
}

export function LooksPanel() {
  const shot = useShot();
  if (!shot) return <Empty title="Add a picture first"><Button onClick={() => ui({ panel: 'pictures' })}>Open pictures</Button></Empty>;
  return (
    <div className="library">
      <div className="library-top looks-top"><Slider label="Strength" value={shot.look.amount} min={0} max={1} reset={1} show={(v) => `${Math.round(v * 100)}%`} disabled={shot.look.id === 'none'} onChange={(amount) => patchShot((s) => ({ look: { ...s.look, amount } }), 'look')} /></div>
      <div className="chart"><section className="family" aria-label="Looks">{LOOKS.map((l) => <ChartTile key={l.id} spec={{ kind: 'look', id: l.id }} label={l.label} hint={l.hint} on={shot.look.id === l.id} canAdd={false} onPick={() => patchShot((s) => ({ look: { id: l.id, amount: s.look.id === l.id ? s.look.amount : 1 } }))} />)}</section></div>
    </div>
  );
}

const ClipNote = ({ what }: { what: string }) => <Empty title={`${what} need a still picture`}><p>This shot is a video clip, so its camera work is already in it. You can still change its speed, look, text and sound.</p>{canFilm() && <Button icon="film" onClick={() => ui({ dialog: 'take' })}>Film it again</Button>}</Empty>;
