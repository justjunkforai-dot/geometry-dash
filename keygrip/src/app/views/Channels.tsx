import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { layout } from '../../engine/film.ts';
import type { Channel, Film, Idea } from '../../engine/types.ts';
import { Accents, CaptionStyles, SourceThumb } from '../ui/Script.tsx';
import { KitFields } from '../ui/KitFields.tsx';
import { stepText } from '../ui/Story.tsx';
import { Button, EditableName, Empty, Group, seconds, Slider, Toggle } from '../ui/controls.tsx';
import { addChannel, cancelOrder, openChannel, order, orderRender, patchChannel, removeChannel, retryOrder, useChannels, type Order } from '../state/channels.ts';
import { prefs } from '../state/db.ts';
import { openFilm } from '../state/film.ts';
import { useFilms } from '../state/films.ts';
import { useLibrary } from '../state/library.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { suggestIdeas, writer, type Writer } from '../story.ts';

/** Where a series is run from: what its videos share, what comes next, and what is already made. */
export function ChannelsView() {
  const { channels, open } = useChannels(), channel = channels.find((c) => c.id === open) ?? channels[0];
  if (!channel) return <main className="view"><First /></main>;
  return (
    <main className="channels">
      <nav className="channel-list" aria-label="Channels">
        {channels.map((c) => <button key={c.id} type="button" aria-current={c.id === channel.id ? 'page' : undefined} onClick={() => openChannel(c.id)}>{c.name || 'Untitled channel'}</button>)}
        <Button kind="quiet" icon="plus" onClick={() => addChannel('New channel')}>Channel</Button>
      </nav>
      <ChannelPage key={channel.id} channel={channel} />
    </main>
  );
}

function First() {
  const [name, setName] = useState('');
  return (
    <form className="empty empty-wide channel-first" onSubmit={(e) => { e.preventDefault(); if (name.trim()) addChannel(name.trim()); }}>
      <h1>Run a channel from here</h1>
      <p>A channel remembers the voice, captions, look, music and length of its videos. Give it a list of topics, and it writes, illustrates, speaks and renders them one after another while you do something else.</p>
      <label className="field"><span>What is the channel called?</span><input value={name} maxLength={60} placeholder="Deep time" autoFocus onChange={(e) => setName(e.target.value)} /></label>
      <button type="submit" className="btn btn-primary" disabled={!name.trim()}>Start the channel</button>
    </form>
  );
}

const DONE: Order['stage'][] = ['done'];
function ChannelPage({ channel }: { channel: Channel }) {
  const set = (p: Partial<Channel>) => patchChannel(channel.id, p), kit = channel.kit, { films } = useFilms(), orders = useChannels((s) => s.orders), made = useMemo(() => films.filter((f) => f.channel === channel.id), [films, channel.id]), mine = orders.filter((o) => o.channel === channel.id && !DONE.includes(o.stage));
  const remove = () => { removeChannel(channel.id); toast(`Deleted "${channel.name}". Its videos are still under Films.`, { action: { label: 'Undo', run: () => { useChannels.setState((s) => ({ channels: [...s.channels, channel] })); openChannel(channel.id); patchChannel(channel.id, {}); } } }); };
  return (
    <div className="channel">
      <section className="channel-work">
        <header className="channel-head"><EditableName value={channel.name} placeholder="Untitled channel" label="Channel name" onCommit={(name) => set({ name })} /></header>
        <Ideas channel={channel} made={made} set={set} />
        <Videos films={made} orders={mine} />
      </section>
      <aside className="channel-kit" aria-label="What every video shares">
        <Group title="About the channel"><label className="field"><span className="sr">About the channel</span><textarea rows={5} value={channel.about} maxLength={3000} placeholder="Who watches it, what it is about, and how it sounds. For example: short true stories about the deep sea, told calmly, for people who like being a little unsettled." onChange={(e) => set({ about: e.target.value })} /></label></Group>
        <Group title="Every video"><KitFields kit={kit} onChange={(k) => set({ kit: k })} /></Group>
        <Group title="Captions"><CaptionStyles value={kit.captions.on ? kit.captions.style : null} accent={kit.captions.accent} onPick={(style) => set({ kit: { ...kit, captions: { ...kit.captions, style, on: true } } })} /><Accents value={kit.captions.accent} onPick={(accent) => set({ kit: { ...kit, captions: { ...kit.captions, accent } } })} /></Group>
        <Group title="Sound"><Slider label="Voice pace" value={kit.narration.speed} min={0.75} max={kit.narration.voice.startsWith('eleven:') ? 1.2 : 1.35} step={0.05} reset={1} from={1} show={(v) => `${v.toFixed(2)}×`} onChange={(speed) => set({ kit: { ...kit, narration: { ...kit.narration, speed } } })} /><Slider label="Music volume" value={kit.musicVolume} min={0} max={1} reset={0.5} show={(v) => `${Math.round(v * 100)}%`} onChange={(musicVolume) => set({ kit: { ...kit, musicVolume } })} /></Group>
        <div className="channel-end"><Button kind="danger" icon="trash" onClick={remove}>Delete channel</Button></div>
      </aside>
    </div>
  );
}

function Ideas({ channel, made, set }: { channel: Channel; made: Film[]; set: (p: Partial<Channel>) => void }) {
  const [text, setText] = useState(''), [who, setWho] = useState<Writer | undefined>(undefined), [busy, setBusy] = useState<AbortController | null>(null), [off, setOff] = useState<Set<string>>(new Set()), [render, setRender] = useState(() => prefs.get('batchRender', true)), mode = useLibrary((s) => s.mode), keys = useLibrary((s) => s.status?.claude);
  useEffect(() => { let live = true; void writer().then((w) => { if (live) setWho(w); }); return () => { live = false; }; }, [keys]);
  const add = (list: Idea[]) => set({ ideas: [...channel.ideas, ...list.filter((i) => !channel.ideas.some((x) => x.title === i.title))] });
  const own = (e: FormEvent) => { e.preventDefault(); add(text.split('\n').map((t) => t.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean).map((title) => ({ title: title.slice(0, 300), hook: '' }))); setText(''); };
  const ask = async () => { const c = new AbortController(); setBusy(c); try { const got = await suggestIdeas(channel.about || channel.name, 8, [...made.map((f) => f.name), ...channel.ideas.map((i) => i.title)], c.signal); add(got); } catch (e) { problem(e); } finally { setBusy(null); } };
  const picked = channel.ideas.filter((i) => !off.has(i.title)), flip = (t: string) => setOff((s) => { const n = new Set(s); if (!n.delete(t)) n.add(t); return n; });
  const go = () => { order(channel.id, picked, render); const gone = new Set(picked.map((i) => i.title)); set({ ideas: channel.ideas.filter((i) => !gone.has(i.title)) }); };
  return (
    <section className="ideas">
      <h2>Next videos</h2>
      <form className="ideas-add" onSubmit={own}><label className="field"><span className="sr">Topics, one per line</span><textarea rows={text.includes('\n') ? 4 : 2} value={text} maxLength={6000} placeholder="Topics, one per line" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) own(e); }} /></label>
        <div className="row"><button type="submit" className="btn btn-plain" disabled={!text.trim()}>Add</button>{who !== null && <Button onClick={() => void ask()} disabled={!!busy || !who}>{busy ? 'Thinking' : 'Suggest topics'}</Button>}{busy && <Button kind="quiet" onClick={() => busy.abort()}>Stop</Button>}</div></form>
      {who === null && <p className="fine">{mode === 'server' ? <>Videos are written by Claude. <button type="button" className="link" onClick={() => ui({ dialog: 'keys' })}>Add a key</button> to make them from topics, or use a finished script under Make a film.</> : 'Videos are written by Claude. Open this page in Claude, or run Keygrip with a Claude key, to make them from topics.'}</p>}
      {channel.ideas.length > 0 && <>
        <ul className="idea-list">{channel.ideas.map((i) => <li key={i.title}><label><input type="checkbox" checked={!off.has(i.title)} onChange={() => flip(i.title)} /><span><b>{i.title}</b>{i.hook && <small>{i.hook}</small>}</span></label><Button kind="quiet" icon="close" aria-label={`Remove ${i.title}`} onClick={() => set({ ideas: channel.ideas.filter((x) => x !== i) })} /></li>)}</ul>
        <div className="ideas-go"><Toggle label="Render them too" hint="Finished files go to the library" checked={render} onChange={(v) => { setRender(v); prefs.set('batchRender', v); }} /><Button kind="primary" disabled={!picked.length || !who} onClick={go}>{picked.length === 1 ? 'Make 1 video' : `Make ${picked.length} videos`}</Button></div>
      </>}
    </section>
  );
}

const say = (o: Order) => (o.stage === 'waiting' ? 'Waiting' : o.stage === 'making' ? stepText(o.step) : o.stage === 'speaking' ? `Speaking, ${Math.round(o.progress * 100)}%` : o.stage === 'rendering' ? `Rendering, ${Math.round(o.progress * 100)}%` : o.note);
const shareOf = (o: Order) => (o.stage === 'waiting' || o.stage === 'failed' ? 0 : o.stage === 'making' ? (o.step?.at === 'pictures' ? 0.1 + (0.3 * o.step.done) / Math.max(1, o.step.total) : o.step?.at === 'cutting' ? 0.4 : 0.05) : o.stage === 'speaking' ? 0.4 + o.progress * (o.render ? 0.2 : 0.6) : 0.6 + o.progress * 0.4);

function Videos({ films, orders }: { films: Film[]; orders: Order[] }) {
  const assets = useLibrary((s) => s.assets), rendered = useMemo(() => new Map(assets.filter((a) => a.origin === 'render').map((a) => [(a.recipe as { film?: { id?: string } } | null)?.film?.id, a])), [assets]);
  const list = films.filter((f) => !orders.some((o) => o.film === f.id)), raw = list.filter((f) => !rendered.has(f.id)), open = (f: Film) => { openFilm(f); ui({ view: 'studio', join: null, loop: 'film', panel: 'script', script: 'lines' }); };
  if (!films.length && !orders.length) return <Empty title="No videos yet"><p>They appear here as they are made, and every one can be opened and changed in the studio.</p></Empty>;
  return (
    <section className="videos">
      <header><h2>Videos</h2>{raw.length > 0 && <Button onClick={() => orderRender(raw)}>{raw.length === 1 ? 'Render 1 video' : `Render ${raw.length} videos`}</Button>}</header>
      <ul>
        {orders.map((o) => <li key={o.id} data-stage={o.stage}><div className="video-text"><b>{o.idea.title}</b><small role="status">{say(o)}</small>{o.stage !== 'failed' && <i className="video-bar"><i style={{ width: `${shareOf(o) * 100}%` }} /></i>}</div>{o.stage === 'failed' && <Button icon="retry" onClick={() => retryOrder(o.id)}>Try again</Button>}<Button kind="quiet" icon="close" aria-label={`Cancel ${o.idea.title}`} onClick={() => cancelOrder(o.id)} /></li>)}
        {list.map((f) => <li key={f.id}><button type="button" className="video-open" onClick={() => open(f)}><SourceThumb source={f.shots[0]?.source ?? ''} /><span className="video-text"><b>{f.name}</b><small>{seconds(layout(f).total)}, {rendered.has(f.id) ? 'rendered' : 'not rendered yet'}</small></span></button><Button onClick={() => { openFilm(f); ui({ dialog: 'post' }); }}>Post</Button></li>)}
      </ul>
    </section>
  );
}
