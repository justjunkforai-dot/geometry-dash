import { useEffect, useState } from 'react';
import { api, refreshStatus, useLibrary } from '../state/library.ts';
import { openFilm, useFilm } from '../state/film.ts';
import { copyOf, deleteFilm, starter, useFilms } from '../state/films.ts';
import { newFilm, layout } from '../../engine/film.ts';
import { problem, toast, ui, useUi } from '../state/ui.ts';
import { sampleUrl } from '../state/samples.ts';
import { play } from '../play/player.ts';
import { Button, DialogBox, seconds } from './controls.tsx';
import { Thumb } from './Pictures.tsx';
import type { Film } from '../../engine/types.ts';

const close = () => ui({ dialog: null });

/** The three places of the app. On a phone they move from the top bar into the films sheet. */
export function Views({ className }: { className: string }) {
  const view = useUi((s) => s.view);
  return <nav className={className} aria-label="Main">{([['studio', 'Studio'], ['generate', 'Generate'], ['library', 'Library']] as const).map(([id, label]) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => ui({ view: id, dialog: null })}>{label}</button>)}</nav>;
}

export function FilmsDialog() {
  const { films } = useFilms(), current = useFilm((s) => s.film.id), assets = useLibrary((s) => s.assets);
  const open = (f: Film) => { openFilm(f); close(); ui({ view: 'studio', join: null }); };
  const cover = (f: Film) => { const s = f.shots[0]?.source ?? '', a = assets.find((x) => `asset:${x.id}` === s); return s.startsWith('sample:') ? <span className="thumb"><img src={sampleUrl(s.slice(7))} alt="" /></span> : a ? <Thumb asset={a} /> : <span className="thumb" />; };
  return (
    <DialogBox title="Films" wide onClose={close} footer={<Button kind="primary" icon="plus" onClick={() => { openFilm({ ...newFilm(), shots: [] }); close(); ui({ view: 'studio', panel: 'pictures' }); }}>New film</Button>}>
      <Views className="views places" />
      {films.length ? <ul className="films">{films.map((f) => (
        <li key={f.id} data-on={f.id === current || undefined}><button type="button" onClick={() => open(f)}>{cover(f)}<span><b>{f.name}</b><small>{f.shots.length === 1 ? '1 shot' : `${f.shots.length} shots`}, {seconds(layout(f).total)}, {new Date(f.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small></span></button>
          <Button kind="quiet" icon="copy" aria-label={`Duplicate ${f.name}`} title="Duplicate" onClick={() => open(copyOf(f))} />
          <Button kind="quiet" icon="trash" aria-label={`Delete ${f.name}`} title="Delete" onClick={() => void deleteFilm(f.id).then(() => { if (f.id === current) { const s = starter(); openFilm(s); play(); } toast(`Deleted "${f.name}".`, { action: { label: 'Undo', run: () => openFilm(f, false) } }); }, problem)} /></li>
      ))}</ul> : <div className="empty"><strong>No saved films yet</strong><p>A film saves itself as soon as you change something.</p></div>}
    </DialogBox>
  );
}

interface KeyState { set: boolean; source: 'env' | 'saved' | null; hint: string }
export function KeysDialog() {
  const [keys, setKeys] = useState<{ fal: KeyState; claude: KeyState } | null>(null);
  useEffect(() => { api<{ fal: KeyState; claude: KeyState }>('api/keys').then(setKeys, problem); }, []);
  const save = async (patch: { fal?: string | null; claude?: string | null }) => { try { setKeys(await api('api/keys', { method: 'PUT', json: patch })); await refreshStatus(); toast(Object.values(patch)[0] ? 'Key saved.' : 'Key removed.'); } catch (e) { problem(e); } };
  return (
    <DialogBox title="Keys" onClose={close}>
      <p>Filming your own photos needs no key. These add video models and the Director. They stay on your server and are never sent to the browser.</p>
      {keys && <><KeyField name="fal" title="fal.ai" hint="Hundreds of image and video models. You pay fal for each generation." href="https://fal.ai/dashboard/keys" state={keys.fal} onSave={(v) => void save({ fal: v })} /><KeyField name="claude" title="Claude" hint="Plans films and improves prompts." href="https://platform.claude.com/settings/keys" state={keys.claude} onSave={(v) => void save({ claude: v })} /></>}
    </DialogBox>
  );
}
function KeyField({ name, title, hint, href, state, onSave }: { name: string; title: string; hint: string; href: string; state: KeyState; onSave: (v: string | null) => void }) {
  const [v, set] = useState('');
  return (
    <form className="key" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onSave(v.trim()); set(''); } }}>
      <label htmlFor={`key-${name}`}><b>{title}</b><small>{hint}</small></label>
      {state.set ? <div className="row"><span className="key-set">{state.hint || 'Saved'}{state.source === 'env' ? ', from the environment' : ''}</span>{state.source === 'saved' && <Button onClick={() => onSave(null)}>Remove</Button>}</div>
        : <div className="row"><input id={`key-${name}`} type="password" autoComplete="off" spellCheck={false} value={v} placeholder="Paste the key" onChange={(e) => set(e.target.value)} /><button type="submit" className="btn btn-primary" disabled={!v.trim()}>Save</button></div>}
      {!state.set && <a href={href} target="_blank" rel="noreferrer">Get a key from {title}</a>}
    </form>
  );
}
