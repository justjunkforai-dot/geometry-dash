import { useEffect, useRef, type ReactNode } from 'react';
import { addTile, type TileSpec } from '../play/tiles.ts';
import { Icon } from './icons.tsx';

/** A canvas the tile painter keeps up to date. Hover reaches it as an event, without a React render per pointer move. */
export function TileCanvas({ spec, className }: { spec: TileSpec; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), handle = useRef<ReturnType<typeof addTile> | null>(null);
  useEffect(() => {
    const c = ref.current!, h = (handle.current = addTile(c, spec)), on = (e: Event) => h.hover((e as CustomEvent<boolean>).detail);
    c.addEventListener('tile-hover', on);
    return () => { c.removeEventListener('tile-hover', on); h.remove(); };
  }, []); // eslint-disable-line
  useEffect(() => { handle.current?.update(spec); });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** One square of the chart: click to use it on its own, plus to layer it. */
export function ChartTile({ spec, label, hint, on, canAdd, onPick, onAdd, badge }: { spec: TileSpec; label: string; hint: string; on: boolean; canAdd: boolean; onPick: () => void; onAdd?: () => void; badge?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const hover = (v: boolean) => () => { const c = box.current?.querySelector('canvas'); c?.dispatchEvent(new CustomEvent('tile-hover', { detail: v })); };
  return (
    <div className="tile" ref={box} data-on={on || undefined} onPointerEnter={(e) => { if (e.pointerType === 'mouse') hover(true)(); }} onPointerLeave={hover(false)} onFocus={hover(true)} onBlur={hover(false)}>
      <button type="button" className="tile-pick" aria-pressed={on} title={hint} onClick={onPick}><TileCanvas spec={spec} /><span className="tile-label">{label}</span>{badge}</button>
      {onAdd && canAdd && <button type="button" className="tile-add" aria-label={on ? `Remove ${label}` : `Add ${label} to the mix`} title={on ? 'Remove' : 'Add to the mix'} onClick={onAdd}><Icon name={on ? 'minus' : 'plus'} size={16} /></button>}
    </div>
  );
}
