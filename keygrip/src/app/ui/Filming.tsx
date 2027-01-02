import { useEffect, useState } from 'react';
import { clipLength, gigabytes, remaining } from '../../engine/filming.ts';
import { HAPPENINGS } from '../../engine/happenings.ts';
import { FAMILIES, MOVES } from '../../engine/moves/catalog.ts';
import type { FilmModel, Kit, Shot } from '../../engine/types.ts';
import { bestStart, cameraOf, canFilm, filmAll, filmModels, filmShot, isLive, progressOf, sceneOf, stillOf, stopTakes, takeOfShot, takesOf, type From } from '../filming.ts';
import { prefs } from '../state/db.ts';
import { useFilm, useShot } from '../state/film.ts';
import { api, assetOf, downloadFilm, lookForFilm, stopFilmDownload, useLibrary } from '../state/library.ts';
import { putPicture } from '../state/script.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { Button, Choice, DialogBox, Group, Toggle } from './controls.tsx';
import { movePatch } from './patches.ts';
import { SourceThumb } from './Script.tsx';

const close = () => ui({ dialog: null });

/* ---- Getting it ready ---- */

/** From nothing to a working video model: what runs, on which card, and what still has to be downloaded. */
export function FilmSetup() {
  const mode = useLibrary((s) => s.mode), film = useLibrary((s) => s.film);
  useEffect(() => { if (mode !== 'server') return; const c = new AbortController(), look = () => void lookForFilm(c.signal).catch(() => {}); look(); const timer = setInterval(look, 4000); return () => { clearInterval(timer); c.abort(); }; }, [mode]);
  if (mode !== 'server') return <div className="setup"><p>AI video is made on your own graphics card, for free, so it needs Keygrip on your computer. This page is the studio on its own.</p><p>Get the project onto your PC and double-click <b>Start Keygrip</b>. It sets itself up, opens in your browser, and this button films there. A card with 16 GB of video memory, such as an RTX 5070 Ti, is a good fit.</p></div>;
  if (!film) return <p className="fine" role="status">Looking for ComfyUI on this computer</p>;
  if (!film.running) return (
    <div className="setup">
      <p>AI video runs on your graphics card. ComfyUI does the computing and Keygrip does the rest. Both are free, and nothing leaves this computer.</p>
      <ol><li><b>Install ComfyUI and open it.</b> <a href="https://www.comfy.org/download" target="_blank" rel="noreferrer">Get ComfyUI</a></li><li><b>Leave it running and come back here.</b> Keygrip finds it by itself.</li></ol>
      <p className="fine" role="status">Looking for ComfyUI</p>
    </div>
  );
  return (
    <div className="setup">
      <dl className="machine"><div><dt>Graphics card</dt><dd>{film.vram ? `${film.card || 'Found'}, ${Math.round(film.vram / 1024 ** 3)} GB` : 'None in use'}</dd></div><div><dt>ComfyUI</dt><dd>{film.version}</dd></div>{film.free !== null && <div><dt>Free disk space</dt><dd>{gigabytes(film.free)}</dd></div>}</dl>
      {!film.vram && <p className="warn">ComfyUI runs without a graphics card right now, and one clip would take hours. Start the version for your card.</p>}
      {film.vram > 0 && film.vram < 11 * 1024 ** 3 && <p className="warn">These models are made for cards with 12 GB or more. On this one, use the smallest size and short clips.</p>}
      <ul className="film-models">{film.models.map((m) => <ModelRow key={m.id} m={m} here={film.here} />)}</ul>
      {film.ram > 0 && film.ram < 30 * 1024 ** 3 && <p className="fine">This computer has {Math.round(film.ram / 1024 ** 3)} GB of memory. It works, but with 32 GB or more the models load much faster.</p>}
    </div>
  );
}
function ModelRow({ m, here }: { m: FilmModel; here: boolean }) {
  const [busy, setBusy] = useState(false), d = m.download, run = (f: (id: string) => Promise<void>) => { setBusy(true); f(m.id).catch(problem).finally(() => setBusy(false)); }, going = d && !d.error, share = d ? d.done / Math.max(1, d.total) : 0;
  return (
    <li>
      <div className="film-model"><div><b>{m.name}</b><p>{m.about}</p><small>{m.licence}</small></div>
        {m.old ? null : going ? <Button kind="quiet" disabled={busy} onClick={() => run(stopFilmDownload)}>Pause</Button> : m.missing ? (here && <Button kind={m.ready.length ? 'plain' : 'primary'} icon="save" disabled={busy} onClick={() => run(downloadFilm)}>{d?.error || m.missing < m.bytes ? `Get the rest, ${gigabytes(m.missing)}` : `Download, ${gigabytes(m.missing)}`}</Button>) : <span className="key-set">Ready</span>}</div>
      {m.old && <p className="warn">ComfyUI is too old for this model. Update it, then open it again.</p>}
      {going && <><div className="progress" role="progressbar" aria-label={`Download of ${m.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><i style={{ transform: `scaleX(${share})` }} /></div><p className="fine">{d.checking ? 'Checking that the file is complete' : `${gigabytes(d.done)} of ${gigabytes(d.total)}${remaining(d.total - d.done, d.speed) ? `, ${remaining(d.total - d.done, d.speed)}` : ''}`}. You can close this window, it continues.</p></>}
      {d?.error && <p className="warn" role="alert">{d.error}</p>}
      {m.makes === 'video' && m.missing > 0 && !going && m.ready.length === 1 && <p className="fine">{m.ready[0] === 'image' ? 'Films pictures already. The rest is for clips from words alone.' : 'Films from words already. The rest is for filming pictures.'}</p>}
      {m.missing > 0 && !going && !m.old && <details className="more"><summary>{here ? 'Download by hand instead' : 'Files to download'}</summary>{!here && <p className="fine">ComfyUI runs on another computer, so put these files into its models folder yourself.</p>}<ul className="film-files">{m.files.map((f) => <li key={f.name}><a href={f.url} target="_blank" rel="noreferrer">{f.name}</a><span>{gigabytes(f.bytes)}, goes into models/{f.folder}</span></li>)}</ul></details>}
    </li>
  );
}
export const FilmerDialog = () => <DialogBox title="AI video on your graphics card" onClose={close}><FilmSetup /></DialogBox>;

/** Under the picture source of a film or a channel: how to get AI video, or what choosing it means. */
export function FilmHint({ kit }: { kit: Kit }) {
  const on = useLibrary((s) => !!s.status?.local?.filmer);
  if (kit.pictures === 'film' && on) return <p className="fine">The film is ready to watch right away with pictures. Your card then films one shot after another, a few minutes each, and every clip takes its place by itself.</p>;
  return on ? null : <p className="fine">Want real AI video clips instead of pictures? <button type="button" className="link" onClick={() => ui({ dialog: 'filmer' })}>Set it up on your graphics card</button></p>;
}

/* ---- One shot ---- */

/** Films the current shot: what happens, how the camera moves, and go. */
export function TakeDialog() {
  const shot = useShot(), status = useLibrary((s) => s.status), on = !!status?.local?.filmer, info = useLibrary((s) => s.film);
  useEffect(() => { if (on && !info) void lookForFilm().catch(problem); }, [on]); // eslint-disable-line
  if (!shot) return null;
  const title = shot.clip ? 'Film it again' : 'Bring to life';
  return on && info && filmModels(info).length ? <Take key={shot.id} shot={shot} title={title} /> : <DialogBox title={title} onClose={close}><FilmSetup /></DialogBox>;
}
const WAYS = [...new Set(HAPPENINGS.map((h) => h.group))];
function Take({ shot, title }: { shot: Shot; title: string }) {
  const film = useFilm((s) => s.film), all = filmModels(useLibrary((s) => s.film)), still = stillOf(shot), [id, setId] = useState(() => prefs.get('filmModel', '')), model = all.find((m) => m.id === id) ?? all[0];
  const starts: From[] = [...(still && model.ready.includes('image') ? ['image' as const] : []), ...(model.ready.includes('text') ? ['text' as const] : [])], [want, setWant] = useState<From>(still ? 'image' : bestStart(model, false)), from = starts.includes(want) ? want : starts[0];
  const [action, setAction] = useState(shot.brief?.action ?? ''), [scene, setScene] = useState(sceneOf(shot)), [camera, setCamera] = useState(cameraOf(shot)), [sound, setSound] = useState(true), [busy, setBusy] = useState(false);
  const fit = clipLength(model.durations, shot.duration), [seconds, setSeconds] = useState(''), length = model.durations.includes(seconds) ? seconds : fit, [size, setSize] = useState(() => prefs.get(`filmSize.${model.id}`, '')), resolution = model.resolutions.includes(size) ? size : model.resolution;
  const go = async () => {
    setBusy(true);
    try {
      if (!from) throw new Error('This model needs a picture to start from. Choose one for the shot first.');
      const typed = action.trim(); await filmShot(film, shot, { action: typed, scene: from === 'text' ? scene.trim() : '', camera, from, model, seconds: length, resolution, sound });
      useFilm.setState((s) => ({ film: { ...s.film, shots: s.film.shots.map((x) => (x.id === shot.id ? { ...x, brief: { picture: '', search: '', ...x.brief, action: typed || undefined } } : x)) } }));
      toast('Filming. Keep working, the clip takes its place when it is ready.'); close();
    } catch (e) { problem(e); setBusy(false); }
  };
  return (
    <DialogBox title={title} wide onClose={close} footer={<><span className="fine grow">Free, on your own card. It takes a few minutes.</span><button type="submit" form="take" className="btn btn-primary" disabled={busy || !from || (from === 'text' && !scene.trim() && !action.trim())}>{busy ? 'Sending' : 'Film it'}</button></>}>
    <form className="take" id="take" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <div className="take-view">{from === 'image' ? <SourceThumb source={still!} /> : <label className="field"><span>What we see</span><textarea rows={7} value={scene} maxLength={2000} placeholder="A lighthouse on a cliff at night, waves far below, rain in the beam" onChange={(e) => setScene(e.target.value)} /></label>}{starts.length > 1 && <Choice label="Start from" hideLabel value={from} options={[{ value: 'image' as From, label: 'This picture' }, { value: 'text' as From, label: 'Words only' }]} onChange={setWant} />}</div>
      <div className="form">
        <label className="field"><span>What happens</span><textarea rows={4} autoFocus value={action} maxLength={2000} placeholder="She turns her head, and the wind takes her hat" onChange={(e) => setAction(e.target.value)} /></label>
        <div className="happenings">{WAYS.map((g) => <div key={g} role="group" aria-label={g}><h3>{g}</h3><div>{HAPPENINGS.filter((h) => h.group === g).map((h) => <button key={h.id} type="button" aria-pressed={action === h.action} title={h.action} onClick={() => { setAction(h.action); if (h.camera) setCamera(h.camera); }}>{h.label}</button>)}</div></div>)}</div>
        <label className="field"><span>Camera</span><span className="select select-wide">{camera && <i style={{ background: movePatch(camera).fill }} />}<select value={camera} onChange={(e) => setCamera(e.target.value)}><option value="">As described</option>{FAMILIES.map((f) => <optgroup key={f.id} label={f.label}>{MOVES.filter((m) => m.family === f.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>)}</select></span></label>
        {all.length > 1 && <Choice label="Model" value={model.id} options={all.map((m) => ({ value: m.id, label: m.name, title: m.about }))} onChange={(v) => { setId(v); prefs.set('filmModel', v); }} />}
        <div className="pair"><Choice label="Length" value={length} options={model.durations.map((v) => ({ value: v, label: `${v} s` }))} onChange={setSeconds} /><Choice label="Sharpness" value={resolution} options={model.resolutions.map((v) => ({ value: v, label: v }))} onChange={(v) => { setSize(v); prefs.set(`filmSize.${model.id}`, v); }} /></div>
        {model.sound && <Toggle label="Sound" hint={shot.line ? 'Quiet, under the voice' : 'Made together with the picture'} checked={sound} onChange={setSound} />}
      </div>
    </form>
    </DialogBox>
  );
}

/** In the settings of a shot. */
export function TakeGroup({ shot }: { shot: Shot }) {
  const job = useLibrary((s) => takeOfShot(s.jobs, useFilm.getState().film.id, shot.id)), still = shot.clip ? shot.brief?.still : undefined, own = shot.clip && !still && !(assetOf(shot.source)?.recipe as { task?: string } | null)?.task; if (own) return null;
  return (
    <Group title="AI video">
      {job ? <p className="take-live" role="status"><span>{/%$/.test(progressOf(job)) ? `Filming, ${progressOf(job)}` : progressOf(job)}</span><Button kind="quiet" onClick={() => void api(`api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(problem)}>Stop</Button></p>
        : <div className="row"><Button icon="film" onClick={() => ui({ dialog: 'take' })}>{shot.clip ? 'Film it again' : 'Bring to life'}</Button>{still && <Button kind="quiet" onClick={() => putPicture(shot.id, still)}>Back to the picture</Button>}</div>}
    </Group>
  );
}
/** Over the small picture of a shot while its clip is being made. */
export function TakeTag({ shot }: { shot: string }) {
  const job = useLibrary((s) => takeOfShot(s.jobs, useFilm.getState().film.id, shot)); return job ? <span className="take-tag">{job.status === 'queued' ? 'Waiting' : progressOf(job)}</span> : null;
}

/* ---- All shots ---- */

/** Above the lines of a script: films every shot that is still a picture, and shows how far it is. */
export function FilmEveryLine() {
  const film = useFilm((s) => s.film), jobs = useLibrary((s) => s.jobs), on = useLibrary((s) => !!s.status?.local?.filmer), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), live = takesOf(jobs, film.id).filter(isLive), open = film.shots.filter((s) => !s.clip).length;
  if (live.length) { const at = live.find((j) => j.status !== 'queued'); return <p className="find-all" data-note role="status"><span>{live.length === 1 ? 'One clip to go.' : `${live.length} clips to go.`} {at ? (/%$/.test(progressOf(at)) ? `Filming, ${progressOf(at)}` : progressOf(at)) : 'Waiting for the card'}</span><Button kind="quiet" onClick={() => void stopTakes(film.id)}>Stop all</Button></p>; }
  if (!on || !canFilm() || !open) return null;
  const go = () => { setBusy(true); filmAll(film, 'image').then((j) => toast(`${j.length === 1 ? 'One clip is' : `${j.length} clips are`} on the way.`), problem).finally(() => { setBusy(false); setSure(false); }); };
  return sure ? <p className="find-all" data-note><span>{open === 1 ? 'Your card films one shot.' : `Your card films ${open} shots, one after another.`} You can keep working.</span><span className="row"><Button kind="primary" disabled={busy} onClick={go}>Film them</Button><Button kind="quiet" onClick={() => setSure(false)}>Not now</Button></span></p>
    : <p className="find-all"><Button kind="quiet" icon="film" onClick={() => setSure(true)}>{open === film.shots.length ? 'Turn every picture into AI video' : 'Turn the other pictures into AI video'}</Button></p>;
}
