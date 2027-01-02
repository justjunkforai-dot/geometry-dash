import { useEffect, useState, type FormEvent } from 'react';
import { edit, duplicateShot, redo, removeShot, undo, useFilm, select } from './state/film.ts';
import { useFilms } from './state/films.ts';
import { login, useLibrary } from './state/library.ts';
import { dismiss, problem, ui, useUi, type Panel } from './state/ui.ts';
import { step, toggle } from './play/player.ts';
import { inClaude } from './host.ts';
import { Button, EditableName } from './ui/controls.tsx';
import { Icon, Mark } from './ui/icons.tsx';
import { EffectsPanel, LooksPanel, MovesPanel } from './ui/Chart.tsx';
import { PicturesPanel, takeFiles } from './ui/Pictures.tsx';
import { TextPanel } from './ui/Words.tsx';
import { SoundPanel } from './ui/Music.tsx';
import { Inspector } from './ui/Inspector.tsx';
import { Stage } from './ui/Stage.tsx';
import { Transport } from './ui/Transport.tsx';
import { Timeline } from './ui/Timeline.tsx';
import { ExportDialog } from './ui/Export.tsx';
import { DirectorDialog } from './ui/Director.tsx';
import { FilmsDialog, KeysDialog, Views } from './ui/Dialogs.tsx';
import { GenerateView } from './views/Generate.tsx';
import { LibraryView } from './views/Library.tsx';
import { ChannelsView } from './views/Channels.tsx';
import { ScriptPanel } from './ui/Script.tsx';
import { PictureDialog } from './ui/PictureDialog.tsx';
import { CoverDialog } from './ui/Cover.tsx';
import { FilmerDialog, TakeDialog } from './ui/Filming.tsx';
import { OpeningsDialog } from './ui/Openings.tsx';
import { PostDialog } from './ui/Post.tsx';
import { RecordDialog } from './ui/OwnVoice.tsx';

const PANELS: { id: Panel; label: string; icon: string }[] = [{ id: 'script', label: 'Script', icon: 'script' }, { id: 'pictures', label: 'Pictures', icon: 'picture' }, { id: 'moves', label: 'Moves', icon: 'camera' }, { id: 'effects', label: 'Effects', icon: 'burst' }, { id: 'looks', label: 'Looks', icon: 'look' }, { id: 'text', label: 'Text', icon: 'text' }, { id: 'sound', label: 'Sound', icon: 'music' }, { id: 'adjust', label: 'Adjust', icon: 'dial' }];

export function App() {
  const view = useUi((s) => s.view), dialog = useUi((s) => s.dialog), locked = useLibrary((s) => s.status?.locked);
  useShortcuts();
  if (locked) return <><Login /><Toasts /></>;
  return (
    <div className="app" data-view={view}>
      <TopBar />
      <div className="studio" hidden={view !== 'studio'}><Panels /><section className="middle" aria-label="Preview"><Stage /><Transport /><Timeline /></section><aside className="side" aria-label="Shot settings"><Inspector /></aside></div>
      {view === 'channels' && <ChannelsView />}
      {view === 'generate' && <GenerateView />}
      {view === 'library' && <LibraryView />}
      {dialog === 'export' && <ExportDialog />}{dialog === 'director' && <DirectorDialog />}{dialog === 'films' && <FilmsDialog />}{dialog === 'picture' && <PictureDialog />}{dialog === 'post' && <PostDialog />}{dialog === 'record' && <RecordDialog />}{dialog === 'openings' && <OpeningsDialog />}{dialog === 'cover' && <CoverDialog />}{dialog === 'keys' && <KeysDialog />}{dialog === 'take' && <TakeDialog />}{dialog === 'filmer' && <FilmerDialog />}
      <DropTarget /><Toasts />
    </div>
  );
}

function TopBar() {
  const film = useFilm((s) => s.film), canUndo = useFilm((s) => s.past.length > 0), canRedo = useFilm((s) => s.future.length > 0), saved = useFilms((s) => s.saved), mode = useLibrary((s) => s.mode), fresh = useFilm((s) => s.untouched);
  return (
    <header className="top">
      <div className="top-left"><button type="button" className="brand" aria-label="Films" title="Your films" onClick={() => ui({ dialog: 'films' })}><Mark /><b>Keygrip</b></button><EditableName className="film-name" value={film.name} placeholder="Untitled film" label="Film name" onCommit={(name) => edit((f) => ({ ...f, name: name || 'Untitled film' }))} />{saved === 'no' && <span className="warn">Not saved</span>}</div>
      <Views className="views" />
      <div className="top-right">
        <Button kind="quiet" icon="undo" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo} /><Button kind="quiet" icon="redo" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={redo} />
        {mode && !inClaude() && <Button kind="quiet" icon="key" aria-label="Connections" title="Connections" onClick={() => ui({ dialog: 'keys' })} />}
        {inClaude() && <claude-share hidden />}
        <Button kind={fresh ? 'primary' : 'plain'} icon="slate" aria-label="Make a film" title="Make a film" onClick={() => ui({ dialog: 'director' })}>Make a film</Button><Button kind={fresh ? 'plain' : 'primary'} disabled={!film.shots.length} icon="save" aria-label="Export" title="Export" onClick={() => ui({ dialog: 'export' })}>Export</Button>
      </div>
    </header>
  );
}
declare module 'react' { namespace JSX { interface IntrinsicElements { 'claude-share': { hidden?: boolean } } } }

function Panels() {
  const panel = useUi((s) => s.panel), [wide, setWide] = useState(() => matchMedia('(min-width: 1180px)').matches);
  useEffect(() => { const m = matchMedia('(min-width: 1180px)'), f = () => { setWide(m.matches); if (m.matches && useUi.getState().panel === 'adjust') ui({ panel: 'moves' }); }; f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return (
    <>
      <nav className="rail" role="tablist" aria-label="Tools">{PANELS.filter((p) => !wide || p.id !== 'adjust').map((p) => <button key={p.id} type="button" role="tab" id={`tab-${p.id}`} aria-selected={panel === p.id} aria-controls="panel" onClick={() => ui({ panel: p.id })}><Icon name={p.icon} size={22} /><span>{p.label}</span></button>)}</nav>
      <section className="panel" id="panel" role="tabpanel" aria-labelledby={`tab-${panel}`}>{panel === 'script' ? <ScriptPanel /> : panel === 'pictures' ? <PicturesPanel /> : panel === 'moves' ? <MovesPanel /> : panel === 'effects' ? <EffectsPanel /> : panel === 'looks' ? <LooksPanel /> : panel === 'text' ? <TextPanel /> : panel === 'sound' ? <SoundPanel /> : <Inspector />}</section>
    </>
  );
}

function useShortcuts() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.matches?.('input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select'), { view, dialog } = useUi.getState(), { film, shotId } = useFilm.getState(), mod = e.metaKey || e.ctrlKey;
      if (typing || dialog || document.querySelector('dialog[open]')) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod || e.altKey || view !== 'studio') return;
      const i = film.shots.findIndex((s) => s.id === shotId), run: Record<string, () => void> = {
        ' ': toggle, ArrowLeft: () => step(e.shiftKey ? -10 : -1), ArrowRight: () => step(e.shiftKey ? 10 : 1), '[': () => select(film.shots[Math.max(0, i - 1)]?.id ?? null), ']': () => select(film.shots[Math.min(film.shots.length - 1, i + 1)]?.id ?? null),
        d: () => { if (shotId) duplicateShot(shotId); }, e: () => { if (film.shots.length) ui({ dialog: 'export' }); }, Escape: () => ui({ join: null, aiming: false, title: null }), Delete: () => { if (shotId && el === document.body) removeShot(shotId); },
      };
      const f = run[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!f || (e.key === ' ' && el.matches('button, [role=radio], a, summary')) || (e.key.startsWith('Arrow') && el.matches('input, [role=slider], [role=radio]'))) return;
      e.preventDefault(); f();
    };
    const paste = (e: ClipboardEvent) => { const files = [...(e.clipboardData?.files ?? [])]; if (files.length) { e.preventDefault(); void takeFiles(files); } };
    addEventListener('keydown', key); addEventListener('paste', paste);
    return () => { removeEventListener('keydown', key); removeEventListener('paste', paste); };
  }, []);
}

function DropTarget() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0; const has = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (has(e)) { depth++; setOver(true); } }, leave = (e: DragEvent) => { if (has(e) && --depth <= 0) { depth = 0; setOver(false); } }, hover = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); depth = 0; setOver(false); void takeFiles(e.dataTransfer!.files, useUi.getState().view === 'studio' ? 'auto' : 'library'); };
    addEventListener('dragenter', enter); addEventListener('dragleave', leave); addEventListener('dragover', hover); addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', hover); removeEventListener('drop', drop); };
  }, []);
  return over ? <div className="drop"><strong>Drop to add</strong></div> : null;
}

const Toasts = () => { const list = useUi((s) => s.toasts); return <div className="toasts" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'problem' ? 'alert' : undefined}><span>{t.text}</span>{t.action && <Button kind="quiet" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</Button>}<Button kind="quiet" icon="close" aria-label="Dismiss" onClick={() => dismiss(t.id)} /></div>)}</div>; };

function Login() {
  const [v, set] = useState(''), [busy, setBusy] = useState(false);
  const go = (e: FormEvent) => { e.preventDefault(); setBusy(true); login(v).then(() => location.reload(), (x: unknown) => { problem(x); setBusy(false); }); };
  return <main className="login"><form onSubmit={go}><Mark size={44} /><h1>Keygrip</h1><label className="field"><span>Studio password</span><input type="password" autoFocus autoComplete="current-password" value={v} onChange={(e) => set(e.target.value)} /></label><button type="submit" className="btn btn-primary" disabled={!v || busy}>Open the studio</button></form></main>;
}
