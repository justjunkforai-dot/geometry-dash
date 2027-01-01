import { useEffect, useMemo, useRef, useState } from 'react';
import { supportedFormats, type EncodeResult, type ExportQuality } from '../../engine/export/index.ts';
import { layout } from '../../engine/film.ts';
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

export function ExportDialog() {
  const film = useFilm((s) => s.film), [size, setSize] = useState<Size>(prefs.get('size', 1080)), [quality, setQuality] = useState<ExportQuality>(prefs.get('quality', 'high')), [sound, setSound] = useState(true), [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [run, setRun] = useState<{ stage: string; done: number; total: number; fps: number } | null>(null), [result, setResult] = useState<{ file: EncodeResult; url: string } | null>(null), [codecs, setCodecs] = useState<Record<string, boolean> | null>(null);
  const stop = useRef<AbortController | null>(null), canvas = useRef<HTMLCanvasElement>(null), dims = exportSize(film, size), length = useMemo(() => layout(film).total, [film]);
  useEffect(() => { let live = true; void supportedFormats(dims.width, dims.height, film.fps).then((c) => { if (live) setCodecs(c); }); return () => { live = false; }; }, [dims.width, dims.height, film.fps]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => { prefs.set('size', size); prefs.set('quality', quality); }, [size, quality]);
  const first = codecs && (['h264', 'hevc', 'av1', 'vp9'] as const).find((c) => codecs[c] && (format === 'mp4' || c === 'vp9' || c === 'av1')), none = codecs && !first;

  const start = async () => {
    const c = (stop.current = new AbortController());
    setRun({ stage: 'Starting', done: 0, total: 1, fps: 0 });
    try {
      const file = await exportFilm({ film, size, quality, sound, prefer: format, signal: c.signal, preview: canvas.current?.getContext('2d') ?? undefined, onStage: (stage) => setRun((r) => r && { ...r, stage }), onProgress: (done, total, fps) => setRun((r) => r && { ...r, done, total, fps }) });
      setResult({ file, url: URL.createObjectURL(file.blob) });
      // Kept in the library too, with its recipe, so the film can be reopened from the video.
      void addAsset(file.blob, { name: film.name, origin: 'render', recipe: { film } }).catch(problem);
    } catch (e) { problem(e); } finally { setRun(null); }
  };
  const save = async () => { if (!result) return; try { if (await saveFile(result.file.blob, fileName(film.name, result.file.extension))) toast('Saved.'); } catch (e) { problem(e); } };
  const frame = async () => { try { const b = await still(film, now(), size); if (await saveFile(b, fileName(`${film.name} still`, 'png'))) toast('Saved.'); } catch (e) { problem(e); } };
  const close = () => ui({ dialog: null }), share = run ? run.done / Math.max(1, run.total) : 0;

  if (result) return (
    <DialogBox title="Your film is ready" wide onClose={close} footer={<><Button onClick={() => setResult(null)}>Export again</Button><Button onClick={() => ui({ dialog: 'post' })}>Title and description</Button><Button kind="primary" icon="save" onClick={() => void save()}>Save video</Button></>}>
      <video className="result" src={result.url} controls autoPlay loop playsInline />
      <p className="fine">{result.file.width} × {result.file.height}, {seconds(result.file.duration)}, {CODEC[result.file.videoCodec]}, {(result.file.blob.size / 1e6).toFixed(1)} MB. A copy is in the library.</p>
    </DialogBox>
  );
  return (
    <DialogBox title={run ? 'Exporting' : 'Export'} onClose={() => { stop.current?.abort(); close(); }} busy={!!run}
      footer={run ? <Button onClick={() => stop.current?.abort()}>Stop</Button> : <><Button icon="picture" onClick={() => void frame()}>Save this frame</Button><Button kind="primary" disabled={!film.shots.length || !!none} onClick={() => void start()}>Export video</Button></>}>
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
          <p className="summary">{dims.width} × {dims.height}, {film.fps} frames per second, {seconds(length)}{first ? `, ${CODEC[first]}` : ''}</p>
          {none && <p className="warn">This browser cannot encode this size. Try a smaller one, or a current Chrome, Edge or Safari.</p>}
          {codecs && !codecs.h264 && format === 'mp4' && !none && <p className="fine">This browser has no H.264 encoder, so some phones and editors may not open the file.</p>}
        </div>
      )}
    </DialogBox>
  );
}
