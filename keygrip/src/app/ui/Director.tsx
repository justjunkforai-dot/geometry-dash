import { useEffect, useMemo, useState } from 'react';
import { LOCAL_MOVES, moveById } from '../../engine/moves/catalog.ts';
import { EFFECTS, effectById } from '../../engine/effects/catalog.ts';
import { LOOKS, lookById } from '../../engine/looks/catalog.ts';
import type { Aspect, Job, ModelDetail, ModelSummary, Plan } from '../../engine/types.ts';
import { claudeHere } from '../host.ts';
import { api, useLibrary } from '../state/library.ts';
import { openFilm, useFilm } from '../state/film.ts';
import { SAMPLES, sampleById, sampleUrl } from '../state/samples.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { play, playWhenSpoken, setSound } from '../play/player.ts';
import { SCORES } from '../play/music.ts';
import { fromPlan, fromTemplate, TEMPLATES } from '../templates.ts';
import { Button, Choice, DialogBox, seconds, Toggle } from './controls.tsx';
import { StoryMaker } from './Story.tsx';
import { Icon } from './icons.tsx';
import { SHAPES } from './Inspector.tsx';
import { FileButton, takeFiles, Thumb } from './Pictures.tsx';
import { movePatch, effectPatch } from './patches.ts';

type Mode = 'story' | 'template' | 'idea';
/** Whether anyone is here who can plan a shot list. */
function usePlanner() { const status = useLibrary((s) => s.status), [here, set] = useState(false); useEffect(() => { let live = true; void claudeHere().then((c) => { if (live) set(!!c); }); return () => { live = false; }; }, []); return here || !!status?.claude || !!status?.local?.writer; }

export function DirectorDialog() {
  const film = useFilm((s) => s.film), assets = useLibrary((s) => s.assets), planner = usePlanner(), [mode, setMode] = useState<Mode>('story');
  const [pictures, setPictures] = useState<string[]>(() => (useFilm.getState().untouched ? SAMPLES.slice(0, 6).map((s) => `sample:${s.id}`) : [...new Set(film.shots.map((s) => s.source))])), close = () => ui({ dialog: null });
  // A story finds a fitting picture for each line by itself, so there nothing is chosen until somebody does.
  const [forStory, setForStory] = useState<string[]>([]), list = mode === 'story' ? forStory : pictures, setList = mode === 'story' ? setForStory : setPictures;
  const pick = (s: string) => setList((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));
  const open = async (make: Promise<import('../../engine/types.ts').Film>, story = false) => { try { openFilm(await make, false); close(); ui({ view: 'studio', loop: 'film', join: null, ...(story ? { panel: 'script' as const, script: 'lines' as const } : { panel: 'moves' as const }) }); if (story) { void setSound(true, false); playWhenSpoken(); toast('Your film is on the timeline. It plays as soon as it has been spoken.'); } else { play(); toast('Your film is on the timeline. Everything in it can be changed.', { action: { label: 'Turn sound on', run: () => void setSound(true) } }); } } catch (e) { problem(e); } };
  const picks = (
      <section className="pick"><header><h3>Pictures, in order</h3><FileButton kind="quiet" onFiles={(f) => void takeFiles(f, 'library').then((a) => setList((p) => [...p, ...a.map((x) => `asset:${x.id}`)]))}>Add</FileButton></header>
        {mode === 'story' && <p>{forStory.length ? 'Each line gets the next one.' : 'Choose none, and each line gets the one that fits what it says.'}</p>}
        <div className="pick-row">{[...assets.map((a) => ({ source: `asset:${a.id}`, label: a.name, node: <Thumb asset={a} /> })), ...SAMPLES.map((s) => ({ source: `sample:${s.id}`, label: s.label, node: <span className="thumb"><img src={sampleUrl(s.id)} alt="" loading="lazy" /></span> }))].map((x) => { const n = list.indexOf(x.source); return <button key={x.source} type="button" className="pick-item" aria-pressed={n >= 0} aria-label={x.label} title={x.label} onClick={() => pick(x.source)}>{x.node}{n >= 0 && <b>{n + 1}</b>}</button>; })}</div>
      </section>
  );
  // A shot list has to be written by somebody, so it is only offered when somebody is here.
  const tabs = ([['story', 'Story with a voice'], ['template', 'Template'], ['idea', 'Shot list']] as const).filter(([id]) => id !== 'idea' || planner);
  return (
    <DialogBox title="Make a film" wide onClose={close}>
      <div className="tabs" role="tablist">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}>{label}</button>)}</div>
      {mode !== 'story' && picks}
      {mode === 'story' ? <StoryMaker pictures={forStory} picks={picks} onMake={(f) => void open(f, true)} /> : mode === 'template' ? <Templates pictures={pictures} onMake={open} /> : <Idea pictures={pictures} onMake={open} />}
    </DialogBox>
  );
}

function Templates({ pictures, onMake }: { pictures: string[]; onMake: (f: ReturnType<typeof fromTemplate>) => void }) {
  const [id, setId] = useState(TEMPLATES[0].id), t = TEMPLATES.find((x) => x.id === id)!, [texts, setTexts] = useState<Record<string, string>>({});
  const length = t.beats.reduce((a, b) => a + b.seconds, 0), values = t.texts.map((x, i) => texts[`${id}.${i}`] ?? x.value);
  return (
    <div className="templates">
      <ul>{TEMPLATES.map((x) => <li key={x.id}><button type="button" aria-pressed={x.id === id} onClick={() => setId(x.id)}><b>{x.label}</b><span>{x.hint}</span><span className="template-bar" aria-hidden="true">{x.beats.map((b, i) => <i key={i} style={{ flexGrow: b.seconds, background: movePatch([b.move].flat()[0]).fill }} />)}</span></button></li>)}</ul>
      <div className="template-more">
        <h3>{t.label}</h3>
        <p>{t.beats.length === 1 ? 'One shot' : `${Math.max(t.beats.length, pictures.length)} shots`}, about {Math.round(length)} seconds, {t.shape === 'source' ? 'original shape' : t.shape}, cut to {SCORES.find((s) => s.id === t.score)?.label ?? 'silence'}.</p>
        <ol>{t.beats.map((b, i) => <li key={i}><i style={{ background: movePatch([b.move].flat()[0]).fill }} /><span>{[b.move].flat().map((m) => moveById.get(m)?.label).join(' and ')}{b.effect && effectById.has(b.effect) ? `, ${effectById.get(b.effect)!.label.toLowerCase()}` : ''}</span><span className="num">{seconds(b.seconds)}</span></li>)}</ol>
        {t.texts.map((x, i) => <label className="field" key={`${id}.${i}`}><span>{x.label}</span><input value={values[i]} maxLength={80} placeholder="Leave empty for no text" onChange={(e) => setTexts((s) => ({ ...s, [`${id}.${i}`]: e.target.value }))} /></label>)}
        <Button kind="primary" disabled={!pictures.length} onClick={() => onMake(fromTemplate(t, pictures, values))}>{pictures.length ? 'Make this film' : 'Choose a picture above'}</Button>
      </div>
    </div>
  );
}

const BRIEF = `You are a working director of commercials and short films. Plan a short film that is shot one still at a time: each shot is one photo, brought to life with a camera move and, when it helps, one effect.
Find the one idea worth watching. Open on something that stops a thumb, let every later shot add something new, and end on the image people will remember. Vary size and energy between neighbours, never use the same move twice in a row, and use an effect only where it carries the story: most shots need none. Shots usually run 2 to 5 seconds.
"picture" describes one frozen frame for an image model in two to three complete sentences, repeating cast, place and light exactly wherever they reappear. "action" says what moves, in one sentence. Titles are two to four plain words. No em dashes.`;

/** Asks whichever Claude is at hand: the server's, or the viewer's own on claude.ai. */
async function plan(idea: string, count: number | undefined, aspect: string, signal: AbortSignal): Promise<Plan> {
  const menu = (l: { id: string; label: string; hint: string }[]) => l.map(({ id, label, hint }) => ({ id, label, hint }));
  const moves = menu(LOCAL_MOVES), effects = menu(EFFECTS), looks = menu(LOOKS);
  const { status } = useLibrary.getState(); if (status?.claude || status?.local?.writer) return api<Plan>('api/director', { json: { idea, count, aspect, moves, effects, looks }, signal });
  const sample = await claudeHere();
  if (!sample) throw new Error('Nobody is here to plan this. Use a template, or a story.');
  const list = (l: typeof moves) => l.map((m) => `${m.id}: ${m.label}. ${m.hint}`).join('\n');
  const answer = (await sample.json(`${BRIEF}\n\nReply with JSON only: {"title":string,"logline":string,"shots":[{"title":string,"picture":string,"action":string,"move":id,"effect":id or null,"look":id,"duration":seconds}]}\n${count ? `Plan exactly ${count} shots.` : 'Plan as many shots as the idea needs, up to 10.'} The frame is ${aspect}.\n\nMoves:\n${list(moves)}\n\nEffects:\n${list(effects)}\n\nLooks:\n${list(looks)}\n\nThe idea, written by the person:\n${idea}`, { signal })) as Partial<Plan>;
  const shots = (Array.isArray(answer?.shots) ? answer.shots : []).slice(0, 12).map((s) => ({ title: String(s.title ?? ''), picture: String(s.picture ?? ''), action: String(s.action ?? ''), move: moveById.get(s.move)?.pose ? s.move : 'dolly-in', effect: s.effect && effectById.has(s.effect) ? s.effect : null, look: lookById.has(s.look) ? s.look : 'none', duration: Math.min(12, Math.max(1, Number(s.duration) || 3)) }));
  if (!shots.length) throw new Error('Claude did not return a shot list. Describe the idea in a little more detail and try again.');
  return { title: String(answer.title ?? 'Untitled film'), logline: String(answer.logline ?? ''), shots };
}

function Idea({ pictures, onMake }: { pictures: string[]; onMake: (f: ReturnType<typeof fromPlan>) => void }) {
  const status = useLibrary((s) => s.status), assets = useLibrary((s) => s.assets), jobs = useLibrary((s) => s.jobs), [idea, setIdea] = useState(''), [shape, setShape] = useState<Aspect>('16:9'), [score, setScore] = useState('pulse');
  const [own, setOwn] = useState(true), [working, setWorking] = useState<AbortController | null>(null), [made, setMade] = useState<Plan | null>(null), [orders, setOrders] = useState<(string | null)[] | null>(null);
  const canPaint = !!status?.fal || !!status?.local?.painter, usePictures = own || !canPaint;
  const names = pictures.map((p) => (p.startsWith('sample:') ? sampleById.get(p.slice(7))?.label : assets.find((a) => `asset:${a.id}` === p)?.name) ?? 'Photo');
  const ask = async () => {
    const c = new AbortController(); setWorking(c); setOrders(null);
    try { setMade(await plan(usePictures && pictures.length ? `${idea}\n\nThe shots use these existing photos, in this order, going round again if there are more shots: ${names.map((n, i) => `${i + 1}. ${n}`).join('; ')}.` : idea, usePictures && pictures.length > 2 ? pictures.length : undefined, shape, c.signal)); } catch (e) { problem(e); } finally { setWorking(null); }
  };
  const paint = async () => {
    if (!made) return;
    setOrders(made.shots.map(() => null));
    try {
      const { models } = await api<{ models: ModelSummary[] }>('api/models?task=text-to-image'), model = models[0];
      if (!model) throw new Error('No image model is available right now.');
      const { aspects } = await api<ModelDetail>(`api/models/detail?id=${encodeURIComponent(model.id)}`);
      for (const [i, s] of made.shots.entries()) { const job = await api<Job>('api/generate', { json: { model: model.id, task: 'text-to-image', prompt: s.picture, aspect: aspects.includes(shape) ? shape : undefined, count: 1 } }); setOrders((o) => o && o.map((x, n) => (n === i ? job.id : x))); }
    } catch (e) { problem(e); setOrders(null); }
  };
  const painted = useMemo(() => orders?.map((id) => jobs.find((j) => j.id === id)) ?? [], [orders, jobs]), done = orders !== null && painted.length > 0 && painted.every((j) => j?.status === 'done' && j.assets[0]), failed = painted.find((j) => j?.status === 'failed');
  return (
    <div className="idea">
      <label className="field"><span>What is it about?</span><textarea rows={3} value={idea} maxLength={4000} placeholder="A lighthouse keeper sees a light answer from the open sea" onChange={(e) => setIdea(e.target.value)} /></label>
      <div className="idea-row"><Choice label="Frame" value={shape} options={SHAPES.filter((s) => s.value !== 'source').map((s) => ({ value: s.value, label: s.label }))} onChange={setShape} /><Choice label="Music" value={score} options={[...SCORES.map((s) => ({ value: s.id, label: s.label })), { value: '', label: 'None' }]} onChange={setScore} /></div>
      {canPaint && <Toggle label="Use my pictures" hint={status?.local?.painter ? 'Otherwise each frame is made on this computer' : 'Otherwise an image model makes each frame, billed by fal'} checked={own} onChange={setOwn} />}
      <div className="row"><Button kind={made ? 'plain' : 'primary'} icon="slate" disabled={!idea.trim() || !!working || (usePictures && !pictures.length)} onClick={() => void ask()}>{working ? 'Planning' : made ? 'Plan again' : 'Plan the shots'}</Button>{working && <Button kind="quiet" onClick={() => working.abort()}>Stop</Button>}</div>
      {made && (
        <div className="plan">
          <h3>{made.title}</h3><p>{made.logline}</p>
          <ol>{made.shots.map((s, i) => <li key={i}><span className="plan-n num">{i + 1}</span><div><b>{s.title}</b><p>{usePictures ? s.action : s.picture}</p><p className="plan-tags"><span><i style={{ background: movePatch(s.move).fill }} />{moveById.get(s.move)?.label}</span>{s.effect && <span><i style={{ background: effectPatch(s.effect).fill }} />{effectById.get(s.effect)?.label}</span>}<span>{lookById.get(s.look)?.label}</span><span className="num">{seconds(s.duration)}</span></p></div>{orders && <span className="plan-state">{painted[i]?.assets[0] ? <Thumb asset={painted[i]!.assets[0]} /> : painted[i]?.status === 'failed' ? 'Failed' : <><Icon name="picture" />Painting</>}</span>}</li>)}</ol>
          {failed?.error && <p className="warn">{failed.error}</p>}
          <div className="row">{usePictures ? <Button kind="primary" onClick={() => onMake(fromPlan(made, pictures, shape, score || null))}>Build the film</Button> : done ? <Button kind="primary" onClick={() => onMake(fromPlan(made, painted.map((j) => `asset:${j!.assets[0].id}`), shape, score || null))}>Build the film</Button> : <Button kind="primary" disabled={orders !== null && !failed} onClick={() => void paint()}>{orders && !failed ? 'Making the pictures' : `Make ${made.shots.length} pictures`}</Button>}</div>
        </div>
      )}
    </div>
  );
}
