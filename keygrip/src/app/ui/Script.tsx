import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ACCENTS, CAPTION_STYLES, CAPTIONS } from '../../engine/captions.ts';
import { cardText } from '../../engine/cards.ts';
import { layout, newFilm } from '../../engine/film.ts';
import { plainLine, splitScript } from '../../engine/narration.ts';
import { guessLang, langOf, languageById, LANGUAGES, type Lang } from '../../engine/voice/languages.ts';
import { voicesIn } from '../../engine/voice/voices.ts';
import type { CaptionStyle, Captions, Film, Narration, Shot } from '../../engine/types.ts';
import { drawCaptions } from '../play/captions.ts';
import { filmAspect, shotAspect } from '../play/frame.ts';
import { wake } from '../play/sound.ts';
import { seek, setSound } from '../play/player.ts';
import { isOwn, retryVoice, sayOnce, SILENT, stateOf, timingFor, useVoice, voiceOf } from '../play/voice.ts';
import { blankShot, removeShot, select, undo, useFilm, useShot } from '../state/film.ts';
import { api, assetOf, useLibrary } from '../state/library.ts';
import { sampleUrl } from '../state/samples.ts';
import { isCard } from '../../engine/cards.ts';
import { findMoments, layScript, mergeLine, putPictures, setCaptions, setCard, setEdit, setLine, setNarration, setOverlay, splitLine, restOf } from '../state/script.ts';
import { canSearch } from '../state/stock.ts';
import { problem, toast, ui, useUi } from '../state/ui.ts';
import { lookFor } from '../story.ts';
import { Button, Empty, seconds, Slider, Toggle } from './controls.tsx';
import { EnergyFields } from './Formats.tsx';
import { FilmEveryLine, TakeTag } from './Filming.tsx';
import { Picker } from './KitFields.tsx';
import { OpeningsBar } from './Openings.tsx';
import { SplitFields } from './Split.tsx';
import { OwnVoice } from './OwnVoice.tsx';
import { Thumb } from './Pictures.tsx';

export function ScriptPanel() {
  const part = useUi((s) => s.script), any = useFilm((s) => s.film.shots.length > 0);
  if (!any) return <Empty title="Start with a story"><p>Write or paste a script, and every line becomes a shot with its own picture.</p><Button kind="primary" icon="slate" onClick={() => ui({ dialog: 'director' })}>Make a film</Button></Empty>;
  return (
    <div className="library script">
      <div className="tabs script-tabs" role="tablist" aria-label="Script">{([['lines', 'Lines'], ['voice', 'Voice'], ['captions', 'Captions'], ['energy', 'Energy']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={part === id} onClick={() => ui({ script: id })}>{label}</button>)}</div>
      {part === 'lines' ? <Lines /> : part === 'voice' ? <VoicePart /> : part === 'captions' ? <CaptionsPart /> : <EnergyPart />}
    </div>
  );
}

export function SourceThumb({ source }: { source: string }) {
  useLibrary((s) => s.assets.length);
  const asset = assetOf(source);
  return source.startsWith('sample:') ? <span className="thumb"><img src={sampleUrl(source.slice(7))} alt="" loading="lazy" /></span> : asset ? <Thumb asset={asset} /> : <span className="thumb" />;
}

/* ---- Lines ---- */

/** Where the cursor should go after a line was cut, joined or added. */
let wanted: { id: string; at: number } | null = null;

function Lines() {
  const film = useFilm((s) => s.film), shotId = useFilm((s) => s.shotId), takes = useVoice((s) => s.takes), download = useVoice((s) => s.download), error = useVoice((s) => s.error), written = film.shots.some((s) => s.line), total = useMemo(() => layout(film).total, [film]);
  const words = film.shots.reduce((n, s) => n + plainLine(s.line ?? '').split(' ').filter(Boolean).length, 0);
  return (
    <div className="panel-scroll lines">
      {!written && <Paste />}
      {written && <OtherLanguage />}
      {film.shots.some((s) => s.standIn) && <FindPictures />}
      <FilmEveryLine />
      {film.shots[0]?.line && film.shots.length > 1 && <OpeningsBar />}
      <ol>{film.shots.map((s, i) => <Line key={s.id} shot={s} index={i} on={s.id === shotId} state={stateOf(film, s, takes)} last={i === film.shots.length - 1} />)}</ol>
      {error ? <p className="warn" role="alert">{error} <button type="button" className="link" onClick={retryVoice}>Try again</button></p> : download !== null && <p className="fine" role="status">The voice is downloading, {Math.round(download * 100)}%. This happens once.</p>}
      {written && <p className="fine">{words} words, {seconds(total)}. Return cuts a line in two. Put *stars* around a word to stress it in the captions.</p>}
      {written && !film.shots.some((s) => s.standIn) && <FindPictures />}
    </div>
  );
}

/** Finds a picture for every line that only has a stand-in, or for all of them. */
function FindPictures() {
  const film = useFilm((s) => s.film), [run, setRun] = useState<{ stop: AbortController; done: number; total: number } | null>(null), lines = film.shots.filter((s) => plainLine(s.line ?? '')), loose = lines.filter((s) => s.standIn);
  useEffect(() => () => run?.stop.abort(), []); // eslint-disable-line
  if (!canSearch() || !lines.length) return null;
  const go = async (which: Shot[]) => {
    const stop = new AbortController(); setRun({ stop, done: 0, total: which.length });
    try {
      const found = await lookFor(which, shotAspect(film), (done, total) => setRun({ stop, done, total }), stop.signal), left = which.length - found.size;
      if (useFilm.getState().film.id !== film.id) return;
      if (found.size) putPictures(found);
      toast(!found.size ? 'Nothing fitting was found. Try other words in the picture of a line.' : left ? `${found.size} of ${which.length} lines have a new picture.` : 'Every line has a picture.', found.size ? { action: { label: 'Undo', run: undo } } : {});
    } catch (e) { problem(e); } finally { setRun(null); }
  };
  if (run) return <p className="find-all" role="status"><span>Finding pictures, {run.done} of {run.total}</span><Button kind="quiet" onClick={() => run.stop.abort()}>Stop</Button></p>;
  if (loose.length) return <p className="find-all" data-note><span>{loose.length === lines.length ? 'These pictures are stand-ins.' : loose.length === 1 ? 'One picture is a stand-in.' : `${loose.length} pictures are stand-ins.`}</span><Button icon="search" onClick={() => void go(loose)}>Find pictures</Button></p>;
  return <p className="find-all"><Button kind="quiet" icon="search" onClick={() => void go(lines)}>Find new pictures for every line</Button></p>;
}

function Paste() {
  const [text, set] = useState(''), n = splitScript(text).length;
  return (
    <form className="paste" onSubmit={(e) => { e.preventDefault(); layScript(text); }}>
      <label className="field"><span>Paste a script, or write under each picture</span><textarea rows={4} value={text} maxLength={12000} placeholder="Every sentence becomes a shot." onChange={(e) => set(e.target.value)} /></label>
      <div className="row"><button type="submit" className="btn btn-primary" disabled={!n}>{n > 1 ? `Make ${n} shots` : 'Use this script'}</button><Button kind="quiet" onClick={() => ui({ dialog: 'director' })}>Have it written</Button></div>
    </form>
  );
}

const STATE = { none: '', ready: '', working: 'Speaking', waiting: 'Waiting', failed: 'Not spoken' };
function Line({ shot, index, on, state, last }: { shot: Shot; index: number; on: boolean; state: ReturnType<typeof stateOf>; last: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null), [draft, setDraft] = useState<string | null>(null), text = draft ?? shot.line ?? '', own = useFilm((s) => isOwn(voiceOf(s.film)));
  useLayoutEffect(() => { const el = box.current!; el.style.height = '0'; el.style.height = `${el.scrollHeight}px`; }, [text]);
  useEffect(() => { if (wanted?.id === shot.id) { const el = box.current!; el.focus(); el.setSelectionRange(wanted.at, wanted.at); wanted = null; } });
  useEffect(() => { if (on) box.current?.closest('li')?.scrollIntoView({ block: 'nearest' }); }, [on]);
  const write = (v: string) => { setDraft(v); setLine(shot.id, v.replace(/\s+/g, ' ').trim()); };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget, { selectionStart: a, selectionEnd: b } = el; e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); const before = text.slice(0, a), after = text.slice(b); setDraft(null); wanted = { id: splitLine(shot.id, before, after), at: 0 }; }
    if (e.key === 'Backspace' && a === 0 && b === 0 && index > 0) { e.preventDefault(); setDraft(null); wanted = mergeLine(shot.id); }
    if (e.key === 'ArrowDown' && b === text.length && !last) { e.preventDefault(); (el.closest('li')!.nextElementSibling?.querySelector('textarea') as HTMLElement | null)?.focus(); }
    if (e.key === 'ArrowUp' && a === 0 && index > 0) { e.preventDefault(); (el.closest('li')!.previousElementSibling?.querySelector('textarea') as HTMLElement | null)?.focus(); }
    if (e.key === 'Escape') el.blur();
  };
  const hear = () => { select(shot.id); ui({ loop: 'shot' }); const p = layout(useFilm.getState().film).placed.find((x) => x.shot.id === shot.id); if (p) seek(p.start); void setSound(true); };
  return (
    <li data-on={on || undefined}>
      <button type="button" className="line-picture" aria-label={`Change the picture of line ${index + 1}`} title="Change the picture" onClick={() => { select(shot.id); ui({ dialog: 'picture' }); }}><SourceThumb source={shot.source} /><TakeTag shot={shot.id} /></button>
      <div className="line-text">
        <textarea ref={box} rows={1} value={text} aria-label={`Line ${index + 1}`} placeholder="Nothing is said here" maxLength={600} spellCheck onFocus={() => { setDraft(shot.line ?? ''); select(shot.id); }} onBlur={() => setDraft(null)} onChange={(e) => write(e.target.value.replace(/\n/g, ' '))} onKeyDown={key}
          onPaste={(e) => { const t = e.clipboardData.getData('text/plain'); if (splitScript(t).length > 1 && !text.trim()) { e.preventDefault(); setDraft(null); layScript(t, shot.id); } }} />
        <p><span className="num">{seconds(shot.duration)}</span>{STATE[state] && <span data-state={state}>{own && state === 'failed' ? 'Not read yet' : STATE[state]}</span>}<span className="line-tools">{own && text.trim() && <Button kind="quiet" icon="mic" aria-label={`Read line ${index + 1} again`} title="Read this line again" onClick={() => { select(shot.id); ui({ dialog: 'record', reading: shot.id }); }} />}<Button kind="quiet" icon="film" aria-label={`Make an AI clip for line ${index + 1}`} title="Make an AI clip" onClick={() => { select(shot.id); ui({ dialog: 'take' }); }} />{state === 'ready' && <Button kind="quiet" icon="play" aria-label={`Hear line ${index + 1}`} title="Hear it" onClick={hear} />}<Button kind="quiet" icon="trash" aria-label={`Delete line ${index + 1} and its shot`} title="Delete the line and its shot" onClick={() => removeShot(shot.id)} /></span></p>
      </div>
    </li>
  );
}

/** A voice that reads a language it does not know sounds like nonsense, so this offers one that does. */
function OtherLanguage() {
  const voice = useFilm((s) => voiceOf(s.film).voice), text = useFilm((s) => s.film.shots.map((x) => x.line ?? '').join(' ')), says = useMemo(() => guessLang(text), [text]), has = langOf(voice);
  if (!says || !has || says === has) return null; const next = voicesIn(says)[0], name = languageById.get(says)!.label;
  return <div className="note"><p>These lines look {name}, but the voice speaks {languageById.get(has)!.label}.</p><Button onClick={() => setNarration({ voice: `local:${next.id}` })}>{`Use ${next.name}, who speaks ${name}`}</Button></div>;
}

/* ---- Voice ---- */

interface Remote { id: string; name: string; hint: string }
let remote: Promise<Remote[]> | null = null;
export function useRemoteVoices(): Remote[] {
  const has = useLibrary((s) => !!s.status?.elevenlabs), [list, set] = useState<Remote[]>([]);
  useEffect(() => { if (!has) { remote = null; set([]); return; } let live = true; remote ??= api<{ voices: Remote[] }>('api/speech/voices').then((r) => r.voices); remote.then((v) => { if (live) set(v); }, (e) => { remote = null; problem(e); }); return () => { live = false; }; }, [has]);
  return list;
}
let sounding: AudioBufferSourceNode | null = null;
export async function hearVoice(n: Narration) {
  const c = await wake(), take = await sayOnce({ ...n, volume: 1 }, languageById.get(langOf(n.voice) ?? 'en')!.hello); try { sounding?.stop(); } catch { /* already over */ }
  sounding = c.createBufferSource(); sounding.buffer = take.buffer; sounding.connect(c.destination); sounding.start();
}

export function VoiceList({ value, speed, onPick }: { value: string; speed: number; onPick: (voice: string) => void }) {
  const others = useRemoteVoices(), [busy, setBusy] = useState(''), download = useVoice((s) => s.download), [lang, setLang] = useState<Lang>(() => langOf(value) ?? 'en');
  useEffect(() => { const l = langOf(value); if (l) setLang(l); }, [value]);
  const hear = (voice: string) => { setBusy(voice); hearVoice({ voice, speed, volume: 1 }).catch(problem).finally(() => setBusy('')); };
  const row = (voice: string, name: string, hint: string) => (
    <li key={voice}><button type="button" aria-pressed={value === voice} onClick={() => onPick(voice)}><b>{name}</b><span>{busy === voice ? (download !== null ? `Downloading, ${Math.round(download * 100)}%` : 'Speaking') : hint}</span></button><Button kind="quiet" icon="play" aria-label={`Hear ${name}`} title="Hear it" disabled={busy !== ''} onClick={() => hear(voice)} /></li>
  );
  return (
    <div className="voices">
      <Picker label="Language" value={lang} onChange={(v) => setLang(v as Lang)}>{LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Picker>
      <ul>{voicesIn(lang).map((v) => row(`local:${v.id}`, v.name, lang === 'en' ? `${v.accent}. ${v.hint}` : v.hint))}</ul>
      {others.length > 0 && <><h3 className="chart-title">ElevenLabs</h3><ul>{others.map((v) => row(`eleven:${v.id}`, v.name, v.hint))}</ul></>}
      <ul><li><button type="button" aria-pressed={value === SILENT} onClick={() => onPick(SILENT)}><b>No voice</b><span>Captions only, at reading pace</span></button></li></ul>
    </div>
  );
}

function VoicePart() {
  const film = useFilm((s) => s.film), n = voiceOf(film);
  return (
    <div className="panel-scroll">
      <div className="pair"><Slider label="Pace" disabled={isOwn(n)} value={n.speed} min={0.75} max={n.voice.startsWith('eleven:') ? 1.2 : 1.35} step={0.05} reset={1} from={1} show={(v) => `${v.toFixed(2)}×`} onChange={(speed) => setNarration({ speed }, 'speed')} />
        <Slider label="Volume" value={n.volume} min={0} max={1.4} step={0.05} reset={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => setNarration({ volume }, 'volume')} /></div>
      <OwnVoice />
      <VoiceList value={n.voice} speed={n.speed} onPick={(voice) => setNarration({ voice })} />
      <p className="fine">These voices run on this device and cost nothing.</p>
    </div>
  );
}

/* ---- Energy ---- */

/** Everything the edit adds to the shots: hits, big words, and what stays on screen. */
function EnergyPart() {
  const film = useFilm((s) => s.film), shot = useShot(), card = shot?.titles.find(isCard), [draft, setDraft] = useState<string | null>(null), spoken = film.shots.some((s) => s.line);
  useEffect(() => setDraft(null), [shot?.id]);
  const put = () => { if (draft !== null && shot) setCard(shot.id, draft); setDraft(null); };
  return (
    <div className="panel-scroll">
      <EnergyFields edit={film.edit ?? { punch: 0, hits: 0 }} onEdit={(p) => setEdit(p)} overlay={film.overlay ?? { handle: '', bar: false }} onOverlay={(p) => setOverlay(p)} />
      {shot && <label className="field"><span>Big word on this shot</span><input value={draft ?? (card ? cardText(card) : '')} maxLength={18} placeholder="10 SECONDS" spellCheck={false} onChange={(e) => setDraft(e.target.value)} onBlur={put} onKeyDown={(e) => { if (e.key === 'Enter') put(); e.stopPropagation(); }} /></label>}
      {spoken && <Button onClick={() => { const n = findMoments(); toast(n ? `${n} moments marked.` : 'Nothing new to mark. Put *stars* around a word to stress it.'); }}>Find the big moments</Button>}
      <p className="fine">Zooms and hits land on words with *stars* around them, on cuts and on big words. Finding the big moments marks them in the script for you: numbers, times, and the word a line ends on.</p>
      <SplitFields />
    </div>
  );
}

/* ---- Captions ---- */

const TILE: Record<CaptionStyle, number> = { punch: 1.7, marker: 2.3, single: 1.9, karaoke: 2.3, tape: 2.6, quiet: 2.5 };
/** A looping sample of one caption style, drawn by the same code as the film. */
function StyleTile({ style, accent, on, onPick }: { style: (typeof CAPTION_STYLES)[number]; accent: string; on: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const demo = useMemo((): Film => { const f = { ...newFilm(), narration: { voice: SILENT, speed: 1, volume: 1 }, captions: { ...CAPTIONS, style: style.id, accent, y: 0.5, size: TILE[style.id] }, shots: [{ ...blankShot('demo'), id: `demo-${style.id}`, line: 'Nobody had opened this *door* in ninety years.' }] }; return { ...f, shots: [{ ...f.shots[0], duration: timingFor(f)(f.shots[0])!.duration + 0.5 }] }; }, [style.id, accent]);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, dpr = Math.min(2, devicePixelRatio || 1), lay = layout(demo), still = matchMedia('(prefers-reduced-motion: reduce)').matches; let id = 0;
    const draw = (now: number) => { const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (w && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; } g.clearRect(0, 0, c.width, c.height); drawCaptions(g, demo, lay, still ? 1.3 : (now / 1000) % lay.total, c.width, c.height); if (!still) id = requestAnimationFrame(draw); };
    draw(0); return () => cancelAnimationFrame(id);
  }, [demo]);
  return <button type="button" className="caption-tile" aria-pressed={on} onClick={onPick} title={style.hint}><canvas ref={ref} aria-hidden="true" /><span>{style.label}</span></button>;
}
export function CaptionStyles({ value, accent, onPick }: { value: CaptionStyle | null; accent: string; onPick: (s: CaptionStyle) => void }) {
  return <div className="caption-styles">{CAPTION_STYLES.map((s) => <StyleTile key={s.id} style={s} accent={accent} on={value === s.id} onPick={() => onPick(s.id)} />)}</div>;
}
export const Accents = ({ value, onPick }: { value: string; onPick: (c: string) => void }) => <fieldset className="inks"><legend>Colour</legend>{ACCENTS.map(([c, n]) => <button key={c} type="button" aria-label={n} title={n} aria-pressed={value === c} style={{ background: c }} onClick={() => onPick(c)} />)}<label title="Any colour" style={{ background: ACCENTS.some(([c]) => c === value) ? undefined : value }}><span className="sr">Any colour</span><input type="color" value={value} onChange={(e) => onPick(e.target.value)} /></label></fieldset>;

function CaptionsPart() {
  const film = useFilm((s) => s.film), aspect = filmAspect(film), c: Captions = film.captions ?? { ...CAPTIONS, y: restOf(film) }, safe = useUi((s) => s.safe), rest = restOf(film);
  return (
    <div className="panel-scroll">
      <Toggle label="Captions" hint="Word by word, in time with the voice" checked={!!film.captions?.on} onChange={(on) => setCaptions({ on })} />
      <CaptionStyles value={film.captions?.on ? c.style : null} accent={c.accent} onPick={(style) => setCaptions({ style, on: true })} />
      <Accents value={c.accent} onPick={(accent) => setCaptions({ accent }, 'accent')} />
      <div className="pair"><Slider label="Size" value={c.size} min={0.6} max={1.5} reset={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(size) => setCaptions({ size }, 'size')} />
        <Slider label="Height" value={1 - c.y} min={0.08} max={0.92} reset={1 - rest} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setCaptions({ y: 1 - v }, 'y')} /></div>
      {aspect < 0.8 && <Toggle label="Show what the apps cover" hint="Their buttons and text, over the preview only" checked={safe} onChange={(v) => ui({ safe: v })} />}
      {!film.shots.some((s) => s.line) && <p className="fine">Captions show what is said. Write a line first, under Lines.</p>}
    </div>
  );
}
