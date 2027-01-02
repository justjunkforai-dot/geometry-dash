import { useEffect, useState } from 'react';
import { api, refreshStatus, useLibrary } from '../state/library.ts';
import { openFilm, useFilm } from '../state/film.ts';
import { copyOf, deleteFilm, starter, useFilms } from '../state/films.ts';
import { newFilm, layout } from '../../engine/film.ts';
import { prefs } from '../state/db.ts';
import { problem, toast, ui, useUi } from '../state/ui.ts';
import { sampleUrl } from '../state/samples.ts';
import { play, playWhenSpoken } from '../play/player.ts';
import { EXAMPLES } from '../examples.ts';
import { makeExample } from '../story.ts';
import { Button, DialogBox, seconds } from './controls.tsx';
import { Thumb } from './Pictures.tsx';
import type { Film } from '../../engine/types.ts';

const close = () => ui({ dialog: null });

/** The three places of the app. On a phone they move from the top bar into the films sheet. */
export function Views({ className }: { className: string }) {
  const view = useUi((s) => s.view), makes = useLibrary((s) => s.mode === 'server');
  return <nav className={className} aria-label="Main">{([['studio', 'Studio'], ['channels', 'Channels'], ['generate', 'Generate'], ['library', 'Library']] as const).filter(([id]) => id !== 'generate' || makes || view === id).map(([id, label]) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => ui({ view: id, dialog: null })}>{label}</button>)}</nav>;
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
          <Button kind="quiet" icon="trash" aria-label={`Delete ${f.name}`} title="Delete" onClick={() => void deleteFilm(f.id).then(() => { if (f.id === current) void starter().then((s) => { openFilm(s); play(); }); toast(`Deleted "${f.name}".`, { action: { label: 'Undo', run: () => openFilm(f, false) } }); }, problem)} /></li>
      ))}</ul> : <div className="empty"><strong>No saved films yet</strong><p>A film saves itself as soon as you change something.</p></div>}
      <section className="examples"><h3>Examples</h3><ul className="films">{EXAMPLES.map((e) => <li key={e.id}><button type="button" onClick={() => void makeExample(e.id).then((f) => { openFilm(f); close(); ui({ view: 'studio', panel: 'script', script: 'lines', loop: 'film', join: null }); playWhenSpoken(); }, problem)}><span className="thumb"><img src={sampleUrl(e.shots[0].source.slice(7))} alt="" /></span><span><b>{e.label}</b><small>{e.story.lines.length} shots with voice, captions and music. Open it and change anything.</small></span></button></li>)}</ul></section>
    </DialogBox>
  );
}

interface KeyState { set: boolean; source: 'env' | 'saved' | null; hint: string }
type Keys = Record<'claude' | 'fal' | 'pexels' | 'elevenlabs', KeyState>;
interface KeyInfo { id: keyof Keys; title: string; hint: string; href: string }
const FREE: KeyInfo[] = [{ id: 'pexels', title: 'Pexels', hint: 'Millions of free photos and video clips. The key is free and takes a minute to get.', href: 'https://www.pexels.com/api/' }];
const PAID: KeyInfo[] = [
  { id: 'claude', title: 'Claude', hint: 'Writes without copying and pasting. Anthropic bills your key.', href: 'https://platform.claude.com/settings/keys' },
  { id: 'fal', title: 'fal.ai', hint: 'Hundreds of image and video models. You pay fal for each generation.', href: 'https://fal.ai/dashboard/keys' },
  { id: 'elevenlabs', title: 'ElevenLabs', hint: 'More voices, including a copy of your own. Billed by ElevenLabs.', href: 'https://elevenlabs.io/app/settings/api-keys' },
];
/** What is connected, free things first. Without a server there is only the free library key, kept in this browser. */
export function KeysDialog() {
  const { mode, status } = useLibrary(), server = mode === 'server', [keys, setKeys] = useState<Keys | null>(null), [own, setOwn] = useState(() => prefs.get<string>('pexelsKey', ''));
  useEffect(() => { if (server) api<Keys>('api/keys').then(setKeys, problem); }, [server]);
  const save = async (patch: Partial<Record<keyof Keys, string | null>>) => { try { setKeys(await api('api/keys', { method: 'PUT', json: patch })); await refreshStatus(); toast(Object.values(patch)[0] ? 'Key saved.' : 'Key removed.'); } catch (e) { problem(e); } };
  const field = (k: KeyInfo) => keys && <KeyField key={k.id} name={k.id} title={k.title} hint={k.hint} href={k.href} state={keys[k.id]} onSave={(v) => void save({ [k.id]: v })} />;
  return (
    <DialogBox title="Connections" onClose={close}>
      <p>Everything in Keygrip works for free as it is: voices, captions, camera moves, effects, music, free photos and footage.</p>
      {server ? <>
        {FREE.map(field)}
        <Local name="A writer on this computer" on={status?.local?.writer} hint="Install Ollama or LM Studio and start a model. Keygrip finds it by itself and writes your scripts with it, for free." href="https://ollama.com/download" />
        <Local name="A painter on this computer" on={status?.local?.painter} hint="Start Stable Diffusion WebUI with its API switched on, and Keygrip makes pictures with it, for free. It needs a good graphics card." href="https://github.com/AUTOMATIC1111/stable-diffusion-webui" />
        <div className="key"><div><b>AI video on this computer</b><small>{status?.local?.filmer ? 'Found, and used from now on.' : 'Real AI clips, made by your graphics card with ComfyUI, for free.'}</small></div><Button onClick={() => ui({ dialog: 'filmer' })}>{status?.local?.filmer ? 'Models' : 'Set it up'}</Button></div>
        <div className="row"><Button icon="retry" onClick={() => void refreshStatus().catch(problem)}>Look again</Button></div>
        <details className="paid"><summary>Paid services, only if you want them</summary><p className="fine">Keys stay on your server and are never sent to the browser.</p>{PAID.map(field)}</details>
      </> : FREE.map((k) => <KeyField key={k.id} name={k.id} title={k.title} hint={`${k.hint} It is kept in this browser only.`} href={k.href} state={{ set: !!own, source: own ? 'saved' : null, hint: own ? `Ends in ${own.slice(-4)}` : '' }} onSave={(v) => { prefs.set('pexelsKey', v ?? ''); setOwn(v ?? ''); toast(v ? 'Key saved.' : 'Key removed.'); }} />)}
    </DialogBox>
  );
}
const Local = ({ name, on, hint, href }: { name: string; on: string | null | undefined; hint: string; href: string }) => <div className="key"><div><b>{name}</b><small>{on ? 'Found, and used from now on.' : hint}</small></div>{on ? <span className="key-set">{on}</span> : <a href={href} target="_blank" rel="noreferrer">How to get it</a>}</div>;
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
