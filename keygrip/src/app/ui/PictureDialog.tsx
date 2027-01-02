import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Asset, StockPicture } from '../../engine/types.ts';
import { ASPECTS } from '../../engine/types.ts';
import { shotAspect } from '../play/frame.ts';
import { useFilm, useShot } from '../state/film.ts';
import { useLibrary } from '../state/library.ts';
import { SAMPLES } from '../state/samples.ts';
import { putPicture } from '../state/script.ts';
import { problem, ui } from '../state/ui.ts';
import { keywords } from '../../engine/story.ts';
import { canSearch, searchStock, SOURCES as FROM, takeStock, type Kind } from '../state/stock.ts';
import { canPaint, paint, shapeWord } from '../story.ts';
import { swapSource, takeFiles, FileButton } from './Pictures.tsx';
import { SourceThumb } from './Script.tsx';
import { Button, DialogBox } from './controls.tsx';
import { Icon } from './icons.tsx';

/** A new picture for the current shot: found for free, made by a model, or one that is already here. */
export function PictureDialog() {
  const shot = useShot(), film = useFilm((s) => s.film), { status, assets } = useLibrary(), free = canSearch(), paints = canPaint(), [tab, setTab] = useState<'image' | 'video' | 'make' | 'mine'>(free ? 'image' : 'mine'), close = () => ui({ dialog: null });
  if (!shot) return null;
  const use = (source: string) => { const a = assets.find((x) => `asset:${x.id}` === source) ?? useLibrary.getState().assets.find((x) => `asset:${x.id}` === source); if (a?.kind === 'video' || shot.clip) void swapSource(source).catch(problem); else putPicture(shot.id, source); close(); };
  const tabs = [...(free ? [['image', 'Free photos'], ['video', 'Free footage']] : []), ...(paints ? [['make', 'Make one']] : []), ['mine', 'Library']] as [typeof tab, string][];
  return (
    <DialogBox title="Picture" wide onClose={close}>
      {shot.line && <p className="picture-line">{shot.line.replace(/\*/g, '')}</p>}
      {tabs.length > 1 && <div className="tabs" role="tablist">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>}
      {tab === 'image' || tab === 'video' ? <Find key={tab} kind={tab} shape={shapeWord(shotAspect(film))} first={shot.brief?.search || keywords(shot.line ?? '')} onUse={(a) => use(`asset:${a.id}`)} />
        : tab === 'make' ? <Make paid={!status?.local?.painter} first={shot.brief?.picture || shot.line || ''} onUse={(a) => use(`asset:${a.id}`)} />
        : <><div className="wall">{[...assets.map((a) => [`asset:${a.id}`, a.name]), ...SAMPLES.map((s) => [`sample:${s.id}`, s.label])].map(([source, name]) => <button key={source} type="button" aria-pressed={shot.source === source} onClick={() => use(source)}><SourceThumb source={source} /><span>{name}</span></button>)}</div><div><FileButton kind="plain" onFiles={(f) => void takeFiles(f, 'library').then((a) => { if (a[0]) use(`asset:${a[0].id}`); })}>Add a photo or video</FileButton></div></>}
    </DialogBox>
  );
}

function Find({ first, kind, shape, onUse }: { first: string; kind: Kind; shape: string; onUse: (a: Asset) => void }) {
  const [q, setQ] = useState(first), [found, setFound] = useState<{ pictures: StockPicture[]; notes: string[] } | null>(null), [busy, setBusy] = useState(false), [taking, setTaking] = useState<string | null>(null), run = useRef(0);
  const search = async (text: string) => { if (!text.trim()) return; const mine = ++run.current; setBusy(true); try { const r = await searchStock({ q: text, shape, kind }); if (mine === run.current) setFound(r); } catch (e) { problem(e); } finally { if (mine === run.current) setBusy(false); } };
  useEffect(() => { void search(first); }, []); // eslint-disable-line
  const take = async (p: StockPicture) => { setTaking(p.id); try { onUse(await takeStock(p)); } catch (e) { problem(e); setTaking(null); } };
  return (
    <div className="find">
      <form className="row" onSubmit={(e: FormEvent) => { e.preventDefault(); void search(q); }}><label className="search grow"><Icon name="search" size={17} /><input type="search" aria-label={kind === 'video' ? 'Search free footage' : 'Search free photos'} value={q} placeholder="Two or three plain words" onChange={(e) => setQ(e.target.value)} /></label><button type="submit" className="btn btn-plain" disabled={busy || !q.trim()}>{busy ? 'Searching' : 'Search'}</button></form>
      {found && (found.pictures.length ? <div className="stock">{found.pictures.map((p) => <button key={`${p.source}:${p.id}`} type="button" disabled={taking !== null} data-taking={taking === p.id || undefined} style={{ aspectRatio: `${p.width} / ${p.height}`, flexGrow: p.width / p.height, flexBasis: `${(p.width / p.height) * 150}px` }} title={`${p.title || (kind === 'video' ? 'Clip' : 'Photo')} by ${p.author || 'unknown'}, ${FROM[p.source]}, ${p.license}`} onClick={() => void take(p)}><img src={p.thumb} alt={p.title} loading="lazy" /><span>{taking === p.id ? 'Adding' : `${p.duration ? `${Math.round(p.duration)} s, ` : ''}${FROM[p.source]}${/\bSA\b/i.test(p.license) ? ', SA' : ''}`}</span></button>)}</div> : <p>Nothing found for these words. Fewer and plainer words find more.</p>)}
      {found?.notes.map((n) => <p key={n} className="fine">{n}</p>)}
      <p className="fine">These may be used in videos that earn money. When a licence asks for a credit, Keygrip adds it to the post text. Pictures marked SA also ask that the video is shared under the same licence, so Keygrip never picks those by itself.</p>
    </div>
  );
}

function Make({ first, paid, onUse }: { first: string; paid: boolean; onUse: (a: Asset) => void }) {
  const [prompt, setPrompt] = useState(first.replace(/\*/g, '')), [busy, setBusy] = useState<AbortController | null>(null), film = useFilm((s) => s.film);
  const go = async () => { const c = new AbortController(); setBusy(c); try { onUse(await paint(prompt, film.shape === 'source' || film.split ? nearest(shotAspect(film)) : film.shape, c.signal)); } catch (e) { problem(e); setBusy(null); } };
  useEffect(() => () => busy?.abort(), [busy]);
  return <div className="form"><label className="field"><span>What is in the picture?</span><textarea rows={4} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} /></label><div className="row"><Button kind="primary" disabled={!prompt.trim() || !!busy} onClick={() => void go()}>{busy ? 'Making it' : 'Make the picture'}</Button>{busy && <Button kind="quiet" onClick={() => setBusy(null)}>Stop waiting</Button>}</div><p className="fine">{paid ? 'Made by the image model chosen under Generate. fal charges for each one.' : 'Made on this computer, for free.'}</p></div>;
}
const nearest = (a: number) => (Object.entries(ASPECTS) as [keyof typeof ASPECTS, number][]).reduce((b, [k, v]) => (Math.abs(Math.log(v / a)) < Math.abs(Math.log(ASPECTS[b] / a)) ? k : b), '1:1' as keyof typeof ASPECTS);
