import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './icons.tsx';

export function Button({ kind = 'plain', icon, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: string }) {
  return <button type="button" className={`btn btn-${kind} ${children ? '' : 'btn-icon'} ${className}`} {...rest}>{icon && <Icon name={icon} />}{children && <span>{children}</span>}</button>;
}

interface SliderProps { label: string; value: number; min: number; max: number; step?: number; reset?: number; show?: (v: number) => string; onChange: (v: number) => void; disabled?: boolean; /** Draws the filled part from this value instead of the left end. */ from?: number }
export function Slider({ label, value, min, max, step = 0.01, reset, show = (v) => v.toFixed(2), onChange, disabled, from = min }: SliderProps) {
  const id = useId(), at = (v: number) => ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 100, a = at(from), b = at(value), moved = reset !== undefined && Math.abs(value - reset) > step / 2;
  return (
    <div className="slider" data-disabled={disabled || undefined}>
      <label htmlFor={id}>{label}</label>
      {moved ? <button type="button" className="slider-value" title="Reset" aria-label={`Reset ${label} to ${show(reset!)}`} onClick={() => onChange(reset!)}>{show(value)}</button> : <output htmlFor={id} className="slider-value">{show(value)}</output>}
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={show(value)} style={{ '--a': `${Math.min(a, b)}%`, '--b': `${Math.max(a, b)}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => reset !== undefined && onChange(reset)} />
    </div>
  );
}

export function Choice<T extends string | number>({ label, value, options, onChange, hideLabel = false }: { label: string; value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const name = useId();
  return (
    <fieldset className="choice"><legend className={hideLabel ? 'sr' : ''}>{label}</legend>
      <div className="choice-row">{options.map((o) => <label key={String(o.value)} title={o.title}><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} /><span>{o.label}</span></label>)}</div>
    </fieldset>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>;
}

export function Group({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="group"><header><h3>{title}</h3>{action}</header>{children}</section>;
}

export function DialogBox({ title, onClose, children, wide = false, footer, busy = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; /** Blocks closing by accident. */ busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={`dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} onPointerDown={(e) => { if (e.target === ref.current && !busy) onClose(); }}>
      <div className="dialog-in"><header><h2 id={id}>{title}</h2><Button kind="quiet" icon="close" aria-label="Close" onClick={onClose} disabled={busy} /></header><div className="dialog-body">{children}</div>{footer && <footer>{footer}</footer>}</div>
    </dialog>
  );
}

/** A name that turns into a text field when clicked. */
export function EditableName({ value, placeholder, onCommit, label, className = '' }: { value: string; placeholder: string; onCommit: (v: string) => void; label: string; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => { if (draft !== null && draft.trim() !== value) onCommit(draft.trim()); setDraft(null); };
  const key = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); requestAnimationFrame(() => (e.target as HTMLElement).blur()); } e.stopPropagation(); };
  return <input className={`name ${className}`} aria-label={label} value={draft ?? value} placeholder={placeholder} spellCheck={false} maxLength={80} onFocus={(e) => { setDraft(value); e.target.select(); }} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={key} />;
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><strong>{title}</strong>{children}</div>;
export const seconds = (v: number) => `${v.toFixed(1)} s`;
export const clock = (t: number, fps = 24) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${String(Math.floor((t % 1) * fps + 1e-6)).padStart(2, '0')}`;
