import { useEffect, useMemo, useState } from 'react';
import { MOVES, FAMILIES } from '../../engine/moves/catalog.ts';
import type { Asset, GenerateRequest, Job, ModelDetail, ModelParam, ModelSummary, Task } from '../../engine/types.ts';
import { api, useLibrary } from '../state/library.ts';
import { addShots } from '../state/film.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { HAPPENINGS, happeningById } from '../../engine/happenings.ts';
import { Button, Choice, DialogBox, Empty, Toggle } from '../ui/controls.tsx';
import { FilmSetup } from '../ui/Filming.tsx';
import { Icon } from '../ui/icons.tsx';
import { FileButton, shotFrom, takeFiles, Thumb, useAssetUrl } from '../ui/Pictures.tsx';
import { movePatch } from '../ui/patches.ts';
import { draft, draftFrom, taskOf, useDraft } from './draft.ts';

type Detail = ModelDetail & { defaults: { duration?: string; aspect?: string; resolution?: string; audio?: boolean }; needs: string[]; maxReferences: number };

export function GenerateView() {
  const { mode, status, jobs } = useLibrary();
  if (mode !== 'server') return (
    <main className="view"><header className="view-head"><h1>Generate</h1></header>
      <div className="empty empty-wide"><strong>AI video runs on your own computer</strong><FilmSetup /><Button kind="primary" onClick={() => ui({ view: 'studio' })}>Back to the studio</Button></div>
    </main>
  );
  return (
    <main className="view generate">
      <Composer hasKey={!!status?.fal} claude={!!status?.claude} filmer={status?.local?.filmer ?? null} />
      <section className="results" aria-label="Results">{!status?.local?.filmer && <details className="filmer" open={!jobs.length}><summary>AI video for free, on your own graphics card</summary><FilmSetup /></details>}{jobs.length ? jobs.map((j) => <JobCard key={j.id} job={j} />) : <Empty title="Results appear here"><p>They are saved to the library on your server, so nothing is lost when a link expires.</p></Empty>}</section>
    </main>
  );
}

/** Lists are kept until the model on this computer comes or goes. */
let asOf: string | null = null;
const models = new Map<Task, Promise<{ models: ModelSummary[]; featured: number }>>();
function useModels(task: Task, filmer: string | null) {
  const [list, set] = useState<{ models: ModelSummary[]; featured: number } | null>(null);
  useEffect(() => { let live = true; set(null); if (filmer !== asOf) { asOf = filmer; models.clear(); } if (!models.has(task)) { const p = api<{ models: ModelSummary[]; featured: number }>(`api/models?task=${task}`); models.set(task, p); p.catch(() => models.delete(task)); } models.get(task)!.then((m) => { if (live) set(m); }, problem); return () => { live = false; }; }, [task, filmer]);
  return list;
}

function Composer({ hasKey, claude, filmer }: { hasKey: boolean; claude: boolean; filmer: string | null }) {
  const d = useDraft(), task = taskOf(d), list = useModels(task, filmer), model = list?.models.find((m) => m.id === d.models[task]) ?? list?.models[0], [detail, setDetail] = useState<Detail | null>(null), [choosing, setChoosing] = useState(false), [slot, setSlot] = useState<'image' | 'endImage' | 'references' | null>(null), [busy, setBusy] = useState(false), [polishing, setPolishing] = useState(false), free = !!model?.id.startsWith('local');
  useEffect(() => { let live = true; setDetail(null); if (model) api<Detail>(`api/models/detail?id=${encodeURIComponent(model.id)}`).then((x) => { if (live) setDetail(x); }, problem); return () => { live = false; }; }, [model?.id]);
  const pick = <T,>(v: T | undefined, list: T[], d: T | undefined) => (v !== undefined && list.includes(v) ? v : d), duration = detail ? pick(d.duration, detail.durations, detail.defaults.duration) : undefined, aspect = detail ? pick(d.aspect, detail.aspects, detail.defaults.aspect) : undefined, resolution = detail ? pick(d.resolution, detail.resolutions, detail.defaults.resolution) : undefined;
  const move = MOVES.find((m) => m.id === d.move), missing = !detail ? 'model' : detail.needs.includes('image') && !d.image ? 'a picture' : detail.needs.includes('endImage') && !d.endImage ? 'an end picture' : detail.needs.includes('references') && !d.references.length ? 'a reference picture' : detail.needs.includes('prompt') && !d.prompt.trim() && !move ? 'a description' : '';
  const go = async () => {
    if (!detail || !model) return; setBusy(true);
    const names = new Set(detail.params.map((p) => p.name)), prompt = [d.prompt.trim(), d.kind === 'video' && move ? `Camera: ${move.prompt}.` : ''].filter(Boolean).join(' ');
    const body: GenerateRequest = { model: model.id, task, prompt, count: d.count, ...(detail.accepts.negative && d.negative.trim() ? { negative: d.negative.trim() } : null), ...(d.image && detail.accepts.image ? { image: d.image } : null), ...(d.endImage && detail.accepts.endImage ? { endImage: d.endImage } : null), ...(d.references.length && detail.accepts.references ? { references: d.references.slice(0, detail.maxReferences || 1) } : null), ...(duration ? { duration } : null), ...(aspect ? { aspect } : null), ...(resolution ? { resolution } : null), ...(detail.hasAudio ? { audio: d.audio ?? detail.defaults.audio ?? true } : null), ...(detail.accepts.seed && d.seed !== undefined ? { seed: d.seed } : null), params: Object.fromEntries(Object.entries(d.params).filter(([k]) => names.has(k))) };
    try { const job = await api<Job>('api/generate', { json: body }); useLibrary.setState((s) => ({ jobs: s.jobs.some((j) => j.id === job.id) ? s.jobs : [job, ...s.jobs] })); } catch (e) { problem(e); } finally { setBusy(false); }
  };
  const polish = async () => { setPolishing(true); try { draft({ prompt: (await api<{ prompt: string }>('api/director/prompt', { json: { idea: d.prompt, task, ...(move ? { move: move.label } : null) } })).prompt }); } catch (e) { problem(e); } finally { setPolishing(false); } };
  const opts = (l: string[]) => l.map((v) => ({ value: v, label: v }));
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <h1 className="sr">Generate</h1>
      <Choice label="Make" hideLabel value={d.kind} options={[{ value: 'video', label: 'Video' }, { value: 'image', label: 'Picture' }]} onChange={(kind) => draft({ kind })} />
      <div className="slots">
        <Slot label={d.kind === 'video' ? 'First frame' : 'Start from'} id={d.image} onPick={() => setSlot('image')} onClear={() => draft({ image: null, endImage: null })} />
        {detail?.accepts.endImage && <Slot label="Last frame" id={d.endImage} onPick={() => setSlot('endImage')} onClear={() => draft({ endImage: null })} />}
        {detail?.accepts.references && d.references.map((r) => <Slot key={r} label="Reference" id={r} onPick={() => setSlot('references')} onClear={() => draft({ references: d.references.filter((x) => x !== r) })} />)}
        {detail?.accepts.references && d.references.length < (detail.maxReferences || 1) && <Slot label="Reference" id={null} onPick={() => setSlot('references')} onClear={() => {}} />}
      </div>
      <label className="field"><span>{d.image ? 'What happens' : 'What we see'}</span><textarea rows={5} value={d.prompt} maxLength={8000} placeholder={d.image ? 'She turns toward the window and the curtain lifts' : 'A courier on a red bicycle crosses a flooded square at dawn'} onChange={(e) => draft({ prompt: e.target.value })} /></label>
      {claude && <Button icon="slate" disabled={!d.prompt.trim() || polishing} onClick={() => void polish()}>{polishing ? 'Rewriting' : 'Improve with Claude'}</Button>}
      {d.kind === 'video' && <label className="field"><span>Something wild</span><span className="select select-wide"><select value={HAPPENINGS.find((h) => h.action === d.prompt)?.id ?? ''} onChange={(e) => { const h = happeningById.get(e.target.value); if (h) draft({ prompt: h.action, ...(h.camera ? { move: h.camera } : null) }); }}><option value="">Write your own</option>{[...new Set(HAPPENINGS.map((h) => h.group))].map((g) => <optgroup key={g} label={g}>{HAPPENINGS.filter((h) => h.group === g).map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</optgroup>)}</select></span></label>}
      {d.kind === 'video' && <label className="field"><span>Camera</span><span className="select select-wide">{move && <i style={{ background: movePatch(move.id).fill }} />}<select value={d.move} onChange={(e) => draft({ move: e.target.value })}><option value="">As described</option>{FAMILIES.map((f) => <optgroup key={f.id} label={f.label}>{MOVES.filter((m) => m.family === f.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>)}</select></span></label>}
      <div className="field"><span>Model</span><button type="button" className="model" onClick={() => setChoosing(true)} disabled={!list}>{model?.thumbnail && <img src={model.thumbnail} alt="" loading="lazy" />}<span><b>{model?.name ?? 'Loading the catalogue'}</b><small>{model?.maker}</small></span><Icon name="down" /></button></div>
      {detail && detail.durations.length > 0 && <Options label="Length" value={duration ?? ''} options={detail.durations.map((v) => ({ value: v, label: /^\d/.test(v) ? `${v} s` : 'Auto' }))} onChange={(v) => draft({ duration: v })} />}
      {detail && detail.aspects.length > 0 && <Options label="Frame" value={aspect ?? ''} options={opts(detail.aspects)} onChange={(v) => draft({ aspect: v })} />}
      {detail && detail.resolutions.length > 0 && <Options label="Resolution" value={resolution ?? ''} options={opts(detail.resolutions)} onChange={(v) => draft({ resolution: v })} />}
      {detail?.hasAudio && <Toggle label="Sound" checked={d.audio ?? detail.defaults.audio ?? true} onChange={(audio) => draft({ audio })} />}
      <Choice label="How many" value={d.count} options={[1, 2, 3, 4].map((v) => ({ value: v, label: v }))} onChange={(count) => draft({ count })} />
      {detail && (detail.params.length > 0 || detail.accepts.negative || detail.accepts.seed) && <details className="more"><summary>More settings</summary>
        {detail.accepts.negative && <label className="field"><span>Leave out</span><input value={d.negative} onChange={(e) => draft({ negative: e.target.value })} /></label>}
        {detail.accepts.seed && <label className="field"><span>Seed</span><input type="number" min={0} step={1} value={d.seed ?? ''} placeholder="Random" onChange={(e) => draft({ seed: e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value))) })} /></label>}
        {detail.params.map((p) => <Param key={p.name} p={p} value={d.params[p.name]} onChange={(v) => { const { [p.name]: _, ...rest } = d.params; draft({ params: v === undefined ? rest : { ...rest, [p.name]: v } }); }} />)}
      </details>}
      <div className="composer-go">
        {hasKey || free ? <button type="submit" className="btn btn-primary" disabled={busy || !!missing}>{busy ? 'Sending' : missing && missing !== 'model' ? `Add ${missing}` : d.kind === 'video' ? `Generate ${d.count > 1 ? `${d.count} videos` : 'video'}` : `Generate ${d.count > 1 ? `${d.count} pictures` : 'picture'}`}</button> : <Button kind="primary" icon="key" onClick={() => ui({ dialog: 'keys' })}>Add a fal.ai key</Button>}
        {model && free ? <p className="fine">Free. It runs on this computer.</p> : model && <a className="fine" href={`https://fal.ai/models/${model.id}`} target="_blank" rel="noreferrer">Billed by fal. See the price.</a>}
      </div>
      {choosing && list && <ModelPicker list={list} chosen={model?.id} onClose={() => setChoosing(false)} onPick={(id) => { draft({ models: { ...d.models, [task]: id }, params: {} }); setChoosing(false); }} />}
      {slot && <PicturePicker onClose={() => setSlot(null)} onPick={(id) => { if (slot === 'references') draft({ references: [...new Set([...d.references, id])] }); else draft({ [slot]: id }); setSlot(null); }} />}
    </form>
  );
}

const Options = ({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) => options.length <= 5 ? <Choice label={label} value={value} options={options} onChange={onChange} />
  : <label className="field"><span>{label}</span><span className="select select-wide"><select value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></span></label>;

function Param({ p, value, onChange }: { p: ModelParam; value: string | number | boolean | undefined; onChange: (v: string | number | boolean | undefined) => void }) {
  const v = value ?? p.default;
  if (p.type === 'boolean') return <Toggle label={p.label} hint={p.help} checked={Boolean(v)} onChange={onChange} />;
  if (p.type === 'enum') return <label className="field" title={p.help}><span>{p.label}</span><span className="select select-wide"><select value={String(v ?? '')} onChange={(e) => onChange(e.target.value || undefined)}>{v === undefined && <option value="">Default</option>}{p.options?.map((o) => <option key={o}>{o}</option>)}</select></span></label>;
  return <label className="field" title={p.help}><span>{p.label}</span><input type={p.type === 'string' ? 'text' : 'number'} min={p.min} max={p.max} step={p.type === 'integer' ? 1 : 'any'} value={String(value ?? '')} placeholder={p.default === undefined ? '' : String(p.default)} onChange={(e) => onChange(e.target.value === '' ? undefined : p.type === 'string' ? e.target.value : Number(e.target.value))} /></label>;
}

function Slot({ label, id, onPick, onClear }: { label: string; id: string | null; onPick: () => void; onClear: () => void }) {
  const asset = useLibrary((s) => s.assets.find((a) => a.id === id)), url = useAssetUrl(asset);
  return <div className="slot"><button type="button" onClick={onPick} aria-label={`${label}: ${asset?.name ?? 'choose a picture'}`}>{url ? <img src={url} alt="" /> : <Icon name="plus" />}<span>{label}</span></button>{id && <button type="button" className="slot-clear" aria-label={`Remove ${label}`} onClick={onClear}><Icon name="close" size={14} /></button>}</div>;
}

export function PicturePicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const all = useLibrary((s) => s.assets), pictures = useMemo(() => all.filter((a) => a.kind === 'image'), [all]);
  return <DialogBox title="Choose a picture" wide onClose={onClose} footer={<FileButton multiple={false} accept="image/*" onFiles={(f) => void takeFiles(f, 'library').then((a) => { if (a[0]) onPick(a[0].id); })}>Add a picture</FileButton>}>{pictures.length ? <div className="wall">{pictures.map((a) => <button key={a.id} type="button" onClick={() => onPick(a.id)} aria-label={a.name}><Thumb asset={a} /><span>{a.name}</span></button>)}</div> : <Empty title="No pictures yet"><p>Add one from your device, or generate it first.</p></Empty>}</DialogBox>;
}

function ModelPicker({ list, chosen, onPick, onClose }: { list: { models: ModelSummary[]; featured: number }; chosen?: string; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (m: ModelSummary) => words.every((w) => `${m.name} ${m.maker} ${m.description} ${m.id}`.toLowerCase().includes(w)), found = list.models.filter(hit), top = words.length ? [] : found.slice(0, list.featured), rest = words.length ? found : found.slice(list.featured);
  const row = (m: ModelSummary) => <li key={m.id}><button type="button" aria-pressed={m.id === chosen} onClick={() => onPick(m.id)}>{m.thumbnail ? <img src={m.thumbnail} alt="" loading="lazy" /> : <span className="no-thumb" />}<span><b>{m.name}</b><small>{m.maker}</small><span>{m.description}</span></span></button></li>;
  return <DialogBox title="Models" wide onClose={onClose}><label className="search"><Icon name="search" size={18} /><span className="sr">Search models</span><input type="search" autoFocus placeholder={`Search ${list.models.length} models`} value={q} onChange={(e) => setQ(e.target.value)} /></label>{top.length > 0 && <><h3>Current flagships</h3><ul className="models">{top.map(row)}</ul><h3>Everything else</h3></>}<ul className="models">{rest.slice(0, 200).map(row)}</ul>{!found.length && <Empty title={`No model matches "${q}"`} />}</DialogBox>;
}

const STATE: Record<Job['status'], string> = { queued: 'In the queue', running: 'Generating', saving: 'Saving to your library', done: 'Done', failed: 'Failed', cancelled: 'Stopped' };
function JobCard({ job }: { job: Job }) {
  const live = job.status === 'queued' || job.status === 'running' || job.status === 'saving';
  const film = async (a: Asset) => { try { addShots([await shotFrom(`asset:${a.id}`)]); ui({ view: 'studio' }); toast('Added to the film.'); } catch (e) { problem(e); } };
  return (
    <article className="job" data-status={job.status}>
      <header><b>{job.modelName}</b><span>{STATE[job.status]}{job.status === 'queued' && job.position ? `, ${job.position} ahead` : ''}</span>{live ? <Button kind="quiet" onClick={() => void api(`api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(problem)}>Stop</Button> : <Button kind="quiet" icon="close" aria-label="Remove from the list" onClick={() => void api(`api/jobs/${job.id}`, { method: 'DELETE' }).catch(problem)} />}</header>
      {job.assets.length > 0 ? <div className="job-out">{job.assets.map((a) => <figure key={a.id}><Thumb asset={a} /><figcaption><Button onClick={() => void film(a)}>Use in film</Button>{a.kind === 'image' && <Button kind="quiet" onClick={() => draft({ kind: 'video', image: a.id })}>Animate</Button>}<Button kind="quiet" onClick={() => draftFrom(a)}>Again</Button></figcaption></figure>)}</div> : live && <div className="job-wait" aria-hidden="true" />}
      <p className="job-prompt">{job.request.prompt}</p>
      {live && job.log && <p className="fine">{job.log}</p>}
      {job.error && <p className="warn">{job.error}</p>}
    </article>
  );
}
