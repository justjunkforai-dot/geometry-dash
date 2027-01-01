import { useEffect, useMemo, useState } from 'react';
import { guess } from '../../engine/voice/text.ts';
import { splitScript } from '../../engine/narration.ts';
import type { Film, Kit } from '../../engine/types.ts';
import { useChannels } from '../state/channels.ts';
import { prefs } from '../state/db.ts';
import { useLibrary } from '../state/library.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { KIT, makeStory, writer, type Step, type Writer } from '../story.ts';
import { Button, Choice } from './controls.tsx';
import { KitFields, Picker } from './KitFields.tsx';

export const stepText = (s: Step | null) => (!s ? 'Starting' : s.at === 'writing' ? 'Writing the script' : s.at === 'pictures' ? `Finding pictures, ${s.done} of ${s.total}` : 'Cutting it together');

/** From a topic or a finished script to a narrated film on the timeline. */
export function StoryMaker({ pictures, picks, onMake }: { pictures: string[]; /** The strip for choosing one's own pictures. */ picks: React.ReactNode; onMake: (f: Promise<Film>) => void }) {
  const channels = useChannels((s) => s.channels), mode = useLibrary((s) => s.mode), [who, setWho] = useState<Writer | undefined>(undefined), [how, setHow] = useState<'topic' | 'script'>('topic'), [topic, setTopic] = useState(''), [script, setScript] = useState('');
  const [channel, setChannel] = useState(''), [own, setOwn] = useState<Kit>(() => ({ ...KIT, ...prefs.get<Partial<Kit>>('kit', {}) })), [run, setRun] = useState<{ stop: AbortController; step: Step | null } | null>(null);
  useEffect(() => { let live = true; void writer().then((w) => { if (live) { setWho(w); if (!w) setHow('script'); } }); return () => { live = false; }; }, []);
  useEffect(() => () => run?.stop.abort(), []); // eslint-disable-line
  const chosen = channels.find((c) => c.id === channel), kit = chosen?.kit ?? own, set = (k: Kit) => { setOwn(k); prefs.set('kit', k); }, text = how === 'topic' ? topic : script, lines = useMemo(() => splitScript(script), [script]), mine = kit.pictures === 'mine' || mode !== 'server';
  const go = async () => {
    const stop = new AbortController(); setRun({ stop, step: null });
    try {
      const { film, missing } = await makeStory({ brief: { topic: text.trim(), verbatim: how === 'script', seconds: kit.seconds, channel: chosen?.about }, kit: { ...kit, pictures: mine ? 'mine' : kit.pictures }, mine: pictures, channel: chosen?.id, signal: stop.signal, onStep: (step) => setRun((r) => r && { ...r, step }) });
      onMake(Promise.resolve(film)); if (missing) toast(missing === 1 ? 'One line had no picture of its own, so it shares its neighbour\u2019s.' : `${missing} lines had no picture of their own, so they share their neighbours\u2019.`);
    } catch (e) { problem(e); } finally { setRun(null); }
  };
  return (
    <div className="story">
      <div className="story-text">
        <Choice label="Start from" hideLabel value={how} options={[{ value: 'topic', label: 'A topic' }, { value: 'script', label: 'A finished script' }]} onChange={setHow} />
        {how === 'topic' ? (who === null ? <div className="empty"><strong>Writing needs Claude</strong><p>{mode === 'server' ? 'Add a Claude key, and a topic is enough. Or switch to a finished script.' : 'Open this page in Claude, or run Keygrip with a Claude key. Or switch to a finished script.'}</p>{mode === 'server' && <Button onClick={() => ui({ dialog: 'keys' })}>Add a key</Button>}</div>
          : <label className="field"><span>What is the video about?</span><textarea rows={5} value={topic} maxLength={4000} placeholder="The Voyager probes carry a golden record nobody may ever play" onChange={(e) => setTopic(e.target.value)} /></label>)
          : <label className="field"><span>Your script, word for word</span><textarea rows={9} value={script} maxLength={12000} placeholder="Every sentence becomes a shot with its own picture." onChange={(e) => setScript(e.target.value)} /></label>}
        {how === 'script' && lines.length > 0 && <p className="fine">{lines.length === 1 ? 'One shot' : `${lines.length} shots`}, about {Math.round(lines.reduce((a, l) => a + guess(l, kit.narration.speed) + 0.3, 0))} seconds.</p>}
        {mine && picks}
      </div>
      <div className="story-kit">
        {channels.length > 0 && <Picker label="Channel" value={channel} onChange={setChannel}><option value="">None</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Picker>}
        {chosen ? <p className="fine">Voice, captions, look and music come from {chosen.name}. <button type="button" className="link" onClick={() => ui({ dialog: null, view: 'channels' })}>Change them there</button></p> : <KitFields kit={kit} onChange={set} length={how === 'topic'} />}
        <div className="row story-go"><Button kind="primary" disabled={!text.trim() || !!run || (how === 'topic' && !who)} onClick={() => void go()}>{run ? stepText(run.step) : 'Make the video'}</Button>{run && <Button kind="quiet" onClick={() => run.stop.abort()}>Stop</Button>}</div>
      </div>
    </div>
  );
}
