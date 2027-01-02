import { useEffect, useMemo, useRef, useState } from 'react';
import { supportedFormats, type EncodeResult, type ExportQuality } from '../../engine/export/index.ts';
import { layout } from '../../engine/film.ts';
import { versionName, versionsOf } from '../../engine/openings.ts';
import { addAsset } from '../state/library.ts';
import { useFilm } from '../state/film.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { prefs } from '../state/db.ts';
import { exportFilm, exportSize, SIZES, still, type Size } from '../play/export.ts';
import { now } from '../play/player.ts';
import { fileName, saveFile } from '../host.ts';
import { Button, Choice, DialogBox, seconds, Toggle } from './controls.tsx';

const QUALITIES: { value: ExportQuality; label: string; title: string }[] = [{ value: 'draft', label: 'Draft', title: 'Fast, for checking the timing' }, { value: 'high', label: 'High', title: 'For posting' }, { value: 'master', label: 'Master', title: 'The smoothest motion blur and the largest file' }];
const CODEC = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9' };
const left = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} seconds left` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s left`);

interface Made { name: string; title: string; file: EncodeResult; url: string }
export function ExportDialog() {
  const film = useFilm((s) => s.film), [size, setSize] = useState<Size>(prefs.get('size', 1080)), [quality, setQuality] = useState<ExportQuality>(prefs.get('quality', 'high')), [sound, setSound] = useState(true), [every, setEvery] = useState(true), openings = film.openings?.length ?? 1, [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [run, setRun] = useState<{ stage: string; done: number; total: number; fps: number } | null>(null), [result, setResult] = useState<Made[]>([]), [codecs, setCodecs] = useState<Record<string, boolean> | null>(null);
  const stop = useRef<AbortController | null>(null), canvas = useRef<HTMLCanvasElement>(null), dims = exportSize(film, size), length = useMemo(() => layout(film).total, [film]);
  useEffect(() => { let live = true; void supportedFormats(dims.width, dims.height, film.fps).then((c) => { if (live) setCodecs(c); }); return () => { live = false; }; }, [dims.width, dims.height, film.fps]);
  useEffect(() => () => result.forEach((r) => URL.revokeObjectURL(r.url)), [result]);
  useEffect(() => { prefs.set('size', size); prefs.set('quality', quality); }, [size, quality]);
  const first = codecs && (['h264', 'hevc', 'av1', 'vp9'] as const).find((c) => codecs[c] && (format === 'mp4' || c === 'vp9' || c === 'av1')), none = codecs && !first;

  const start = async () => {
    const c = (stop.current = new AbortController());
    setRun({ stage: 'Starting', done: 0, total: 1, fps: 0 });
    const all = versionsOf(film), jobs = all.length > 1 && !every ? all.filter((v) => v.film === film) : all, made: Made[] = [];
    try {
      for (const [n, v] of jobs.entries()) {
        const which = jobs.length > 1 ? `Opening ${v.name}, ${n + 1} of ${jobs.length}. ` : '';
        const file = await exportFilm({ film: v.film, size, quality, sound, prefer: format, signal: c.signal, preview: canvas.current?.getContext('2d') ?? undefined, onStage: (stage) => setRun((r) => r && { ...r, stage: `${which}${stage}` }), onProgress: (done, total, fps) => setRun((r) => r && { ...r, done: n * total + done, total: total * jobs.length, fps }) }), title = versionName(film, v.name);
        made.push({ name: v.name, title, file, url: URL.createObjectURL(file.blob) });
        // Kept in the library too, with its recipe, so the film can be reopened from the video.
        void addAsset(file.blob, { name: title, origin: 'render', recipe: { film: v.film, ...(film.openings ? { opening: v.name } : null) } }).catch(problem);
      }
    } catch (e) { problem(e); } finally { setRun(null); if (made.length) setResult(made); }
  };
  const save = async (list: Made[]) => { try { let n = 0; for (const r of list) if (await saveFile(r.file.blob, fileName(r.title, r.file.extension))) n++; if (n) toast(n > 1 ? `Saved ${n} videos.` : 'Saved.'); } catch (e) { problem(e); } };
  const frame = async () => { try { const b = await still(film, now(), size); if (await saveFile(b, fileName(`${film.name} still`, 'png'))) toast('Saved.'); } catch (e) { problem(e); } };
  const close = () => ui({ dialog: null }), share = run ? run.done / Math.max(1, run.total) : 0;

  const [one] = result;
  if (one) return (
    <DialogBox title={result.length > 1 ? `${result.length} versions are ready` : 'Your film is ready'} wide onClose={close} footer={<><Button onClick={() => setResult([])}>Export again</Button><Button onClick={() => ui({ dialog: 'post' })}>Title and description</Button><Button kind="primary" icon="save" onClick={() => void save(result)}>{result.length > 1 ? 'Save all' : 'Save video'}</Button></>}>
      {result.length > 1 ? <ul className="exports">{result.map((r) => <li key={r.url}><video src={r.url} controls playsInline aria-label={`Opening ${r.name}`} /><div><b>Opening {r.name}</b><Button kind="quiet" icon="save" aria-label={`Save opening ${r.name}`} title="Save" onClick={() => void save([r])} /></div></li>)}</ul> : <video className="result" src={one.url} controls autoPlay loop playsInline />}
      <p className="fine">{one.file.width} × {one.file.height}, {result.length > 1 ? '' : `${seconds(one.file.duration)}, `}{CODEC[one.file.videoCodec]}, {(result.reduce((n, r) => n + r.file.blob.size, 0) / 1e6).toFixed(1)} MB{result.length > 1 ? ' together. Copies are' : '. A copy is'} in the library.</p>
    </DialogBox>
  );
  return (
    <DialogBox title={run ? 'Exporting' : 'Export'} onClose={() => { stop.current?.abort(); close(); }} busy={!!run}
      footer={run ? <Button onClick={() => stop.current?.abort()}>Stop</Button> : <><Button kind="primary" disabled={!film.shots.length || !!none} onClick={() => void start()}>{openings > 1 && every ? `Export ${openings} videos` : 'Export video'}</Button></>}>
      <canvas ref={canvas} className="export-preview" hidden={!run} width={Math.round(dims.width / 3)} height={Math.round(dims.height / 3)} />
      {run ? (
        <div className="progress" role="progressbar" aria-label="Export" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
          <i style={{ width: `${share * 100}%` }} /><p><span>{run.stage}</span><span className="num">{run.done ? `${Math.round(share * 100)}%${run.fps > 0.05 ? `, ${left((run.total - run.done) / run.fps)}` : ''}` : ''}</span></p>
          <p className="fine">Keep this tab in front. Every frame is rendered with real motion blur, so this is slower than playback.</p>
        </div>
      ) : (
        <div className="form">
          <Choice label="Size" value={size} options={SIZES} onChange={setSize} />
          <Choice label="Quality" value={quality} options={QUALITIES} onChange={setQuality} />
          <Choice label="File" value={format} options={[{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }]} onChange={setFormat} />
          <Toggle label="Sound" hint="Voice, music, camera and effects" checked={sound} onChange={setSound} />
          {openings > 1 && <Toggle label={`All ${openings} openings`} hint="One file for each, for comparing them" checked={every} onChange={setEvery} />}
          <p className="summary">{dims.width} × {dims.height}, {film.fps} frames per second, {seconds(length)}{first ? `, ${CODEC[first]}` : ''}</p>
          <div className="with-it"><h3>To go with it</h3><div className="row"><Button icon="picture" disabled={!film.shots.length} onClick={() => ui({ dialog: 'cover' })}>Cover</Button><Button icon="text" onClick={() => ui({ dialog: 'post' })}>Title and description</Button><Button kind="quiet" disabled={!film.shots.length} onClick={() => void frame()}>Save this frame</Button></div></div>
          {none && <p className="warn">This browser cannot encode this size. Try a smaller one, or a current Chrome, Edge or Safari.</p>}
          {codecs && !codecs.h264 && format === 'mp4' && !none && <p className="fine">This browser has no H.264 encoder, so some phones and editors may not open the file.</p>}
        </div>
      )}
    </DialogBox>
  );
}
