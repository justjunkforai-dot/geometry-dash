import { useEffect, useRef, useState } from 'react';
import { plainLine } from '../../engine/narration.ts';
import { canRecord, readIn, record, type Progress, type Recording } from '../play/own.ts';
import { pause } from '../play/player.ts';
import { isOwn, stateOf, useVoice, voiceOf } from '../play/voice.ts';
import { select, useFilm } from '../state/film.ts';
import { problem, toast, ui, useUi } from '../state/ui.ts';
import { Button, DialogBox } from './controls.tsx';
import { Icon } from './icons.tsx';
import { FileButton } from './Pictures.tsx';

const SOUNDS = 'audio/*,video/*,.m4a,.mp3,.wav,.ogg,.flac';
/** The person's own voice, above the ones that come with the app. */
export function OwnVoice() {
  const film = useFilm((s) => s.film), takes = useVoice((s) => s.takes), own = isOwn(voiceOf(film)), lines = film.shots.filter((s) => plainLine(s.line ?? '')), read = own ? lines.filter((s) => stateOf(film, s, takes) === 'ready').length : 0, [busy, setBusy] = useState(false);
  const again = () => { setBusy(true); readIn(null, null, () => {}).then(told, problem).finally(() => setBusy(false)); };
  return (
    <div className="own" data-on={own || undefined}>
      <button type="button" aria-pressed={own} onClick={() => ui({ dialog: 'record', reading: null })}><Icon name="mic" /><span><b>Your own voice</b><small>{own ? (read === lines.length ? 'Every line is in your recording' : `${read} of ${lines.length} lines are in your recording`) : 'Read the script, or add a recording of it'}</small></span></button>
      {own && read < lines.length && <div className="row"><Button disabled={busy} onClick={again}>{busy ? 'Matching' : 'Match the script again'}</Button></div>}
    </div>
  );
}
const told = (r: { total: number; unsure: string[] }) => toast(!r.unsure.length ? (r.total === 1 ? 'The line is in.' : `Your voice is in. All ${r.total} lines were found.`) : `Your voice is in. Listen to ${r.unsure.length === 1 ? `"${r.unsure[0].slice(0, 50)}"` : `${r.unsure.length} lines`} again: ${r.unsure.length === 1 ? 'it' : 'they'} may have been skipped or said differently.`, r.unsure.length ? { for: 12000, action: { label: 'Show', run: () => { const s = useFilm.getState().film.shots.find((x) => plainLine(x.line ?? '') === r.unsure[0]); ui({ view: 'studio', panel: 'script', script: 'lines' }); if (s) select(s.id); } } } : {});

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** A page to read from, with a microphone. */
export function RecordDialog() {
  const only = useUi((s) => s.reading), shots = useFilm((s) => s.film.shots), lines = shots.filter((s) => plainLine(s.line ?? '') && (!only || s.id === only)), able = canRecord();
  const [live, setLive] = useState<{ r: Recording; since: number } | null>(null), [asking, setAsking] = useState(false), [step, setStep] = useState<Progress | null>(null), stop = useRef<AbortController | null>(null), now = useRef<Recording | null>(null);
  useEffect(() => { pause(); return () => { now.current?.cancel(); stop.current?.abort(); }; }, []);
  const close = () => ui({ dialog: null, reading: null });
  const take = async (file: Blob) => { const c = new AbortController(); stop.current = c; setStep({ at: 'finding' }); try { told(await readIn(file, only, setStep, c.signal)); stop.current = null; close(); } catch (e) { if (!c.signal.aborted) problem(e); setStep(null); } };
  const begin = async () => { setAsking(true); try { const r = await record(); now.current = r; setLive({ r, since: performance.now() }); } catch (e) { problem(e); } finally { setAsking(false); } };
  const finish = async () => { const { r } = live!; setLive(null); now.current = null; await take(await r.stop()); };
  const over = () => { live!.r.cancel(); now.current = null; setLive(null); void begin(); };
  const add = <FileButton kind={able ? 'plain' : 'primary'} accept={SOUNDS} multiple={false} onFiles={(f) => void take(f[0])}>Add a recording</FileButton>;
  return (
    <DialogBox title={only ? 'Read this line' : 'Read your script'} wide={!only} onClose={close} busy={!!live} footer={
      step ? <Button onClick={() => { stop.current?.abort(); setStep(null); }}>Stop</Button>
      : live ? <><Button onClick={over}>Start over</Button><Button kind="primary" icon="check" onClick={() => void finish()}>Done reading</Button></>
      : <>{add}{able && <Button kind="primary" icon="mic" disabled={asking} onClick={() => void begin()}>{asking ? 'Waiting for the microphone' : 'Record'}</Button>}</>}>
      {step ? <p className="read-step" role="status">{step.at === 'learning' ? `Getting to know the script, ${step.done + 1} of ${step.total}` : 'Finding your lines'}<progress max={1} value={step.at === 'learning' ? (step.done / step.total) * 0.8 : 0.9} /></p>
      : live ? <Meter {...live} />
      : <p className="fine">{able ? (only ? 'Read it the way you want to hear it.' : 'Read from top to bottom in one go. Pause wherever you like: the silence between lines is taken out. Or add a recording you already have.') : 'Record yourself with any app, from top to bottom in one go, then add the file here. The silence between lines is taken out.'} It stays in this browser.</p>}
      <ol className="read" data-dim={step ? '' : undefined}>{lines.map((s) => <li key={s.id}>{plainLine(s.line ?? '')}</li>)}</ol>
    </DialogBox>
  );
}

function Meter({ r, since }: { r: Recording; since: number }) {
  const bar = useRef<HTMLSpanElement>(null), [t, setT] = useState(0);
  useEffect(() => { let id = 0, v = 0; const tick = () => { v = Math.max(r.level(), v * 0.9); if (bar.current) bar.current.style.transform = `scaleX(${v.toFixed(3)})`; setT(Math.floor((performance.now() - since) / 1000)); id = requestAnimationFrame(tick); }; tick(); return () => cancelAnimationFrame(id); }, [r, since]);
  return <p className="read-live"><b>{clock(t)}</b><span className="read-level" aria-hidden="true"><span ref={bar} /></span><span className="sr" role="status">Recording</span></p>;
}
