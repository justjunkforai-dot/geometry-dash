import { openingsOf } from '../../engine/openings.ts';
import { writeIn } from '../../engine/voice/languages.ts';
import { useEffect, useMemo, useState } from 'react';
import { formatById } from '../../engine/formats.ts';
import { splitScript } from '../../engine/narration.ts';
import type { Film, Kit, Story } from '../../engine/types.ts';
import { guess } from '../../engine/voice/text.ts';
import { useChannels } from '../state/channels.ts';
import { prefs } from '../state/db.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { fullKit, makeStory, type Step } from '../story.ts';
import { filmAll } from '../filming.ts';
import { Button, Choice } from './controls.tsx';
import { ChatWriter, FormatPicker, useWriter, WriterPicker } from './Formats.tsx';
import { KitFields, Picker, sourceOf } from './KitFields.tsx';

export const stepText = (s: Step | null) => (!s ? 'Starting' : s.at === 'writing' ? (s.download !== undefined && s.download < 1 ? `Chrome is fetching its model, ${Math.round(s.download * 100)}%` : 'Writing the script') : s.at === 'pictures' ? `Finding pictures, ${s.done} of ${s.total}` : 'Cutting it together');

/** From a topic or a finished script to a narrated film on the timeline. */
export function StoryMaker({ pictures, picks, onMake }: { pictures: string[]; /** The strip for choosing one's own pictures. */ picks: React.ReactNode; onMake: (f: Promise<Film>) => void }) {
  const channels = useChannels((s) => s.channels), writing = useWriter(), { who } = writing, [how, setHow] = useState<'topic' | 'script'>('topic'), [topic, setTopic] = useState(''), [script, setScript] = useState(''), [pasted, setPasted] = useState<Story | null>(null);
  const [channel, setChannel] = useState(''), [own, setOwn] = useState<Kit>(() => fullKit(prefs.get<Partial<Kit>>('kit', { format: 'what-if' }))), [run, setRun] = useState<{ stop: AbortController; step: Step | null } | null>(null);
  useEffect(() => () => run?.stop.abort(), []); // eslint-disable-line
  const chosen = channels.find((c) => c.id === channel), kit = chosen?.kit ?? own, set = (k: Kit) => { setOwn(k); prefs.set('kit', k); }, format = formatById.get(kit.format ?? ''), lines = useMemo(() => splitScript(script, format?.most), [script, format]), from = sourceOf(kit), chat = how === 'topic' && who?.id === 'chat';
  const brief = { topic: (how === 'topic' ? topic : script).trim(), verbatim: how === 'script', seconds: kit.seconds, channel: chosen?.about || undefined, format: kit.format ?? undefined, openings: kit.openings, language: writeIn(how === 'topic' ? topic : script, kit.narration.voice) }, ready = chat ? !!pasted : !!brief.topic && (how === 'script' || !!who);
  const go = async () => {
    const stop = new AbortController(); setRun({ stop, step: null });
    try {
      const { film, missing, why, short } = await makeStory({ brief, story: chat ? pasted! : undefined, writer: who?.id === 'chat' ? undefined : who?.id, kit: { ...kit, pictures: from }, mine: pictures, channel: chosen?.id, signal: stop.signal, onStep: (step) => setRun((r) => r && { ...r, step }) });
      onMake(Promise.resolve(film)); if (from === 'film') { ui({ panel: 'script', script: 'lines' }); void filmAll(film, 'best').then((jobs) => toast(`${jobs.length} clips are on their way. Watch the film with pictures until then.`, { for: 9000 }), problem); }
      if (missing) { toast(`${why ? `${why} ` : ''}${missing === film.shots.length ? 'The film uses stand-in pictures for now.' : missing === 1 ? 'One line has a stand-in picture for now.' : `${missing} lines have stand-in pictures for now.`}`, { for: 9000 }); ui({ panel: 'script', script: 'lines' }); }
      if (short) toast(openingsOf(film).length > 1 ? 'Some of the other openings could not be written. Add them under Script.' : 'The other openings could not be written. Add them under Script.', { for: 9000 });
    } catch (e) { problem(e); } finally { setRun(null); }
  };
  return (
    <div className="story-all">
      {chosen ? null : <FormatPicker kit={kit} onChange={set} />}
      <div className="story">
        <div className="story-text">
          <Choice label="Start from" hideLabel value={how} options={[{ value: 'topic', label: 'A topic' }, { value: 'script', label: 'A finished script' }]} onChange={setHow} />
          {how === 'topic' ? <>
            <label className="field"><span>What is the video about?</span><textarea rows={3} value={topic} maxLength={4000} placeholder={format?.ideas[0] ?? 'The Voyager probes carry a golden record nobody may ever play'} onChange={(e) => setTopic(e.target.value)} /></label>
            {format && !topic.trim() && <ul className="topics" aria-label="Ideas to start from">{format.ideas.map((t) => <li key={t}><button type="button" onClick={() => setTopic(t)}>{t}</button></li>)}</ul>}
            <WriterPicker {...writing} />
            {chat && <ChatWriter key={`${kit.format}`} briefs={[brief]} speed={kit.narration.speed} onStories={(s) => setPasted(s?.[0] ?? null)} />}
          </> : <>
            <label className="field"><span>Your script, word for word</span><textarea rows={9} value={script} maxLength={12000} placeholder="Every sentence becomes a shot with its own picture." onChange={(e) => setScript(e.target.value)} /></label>
            {lines.length > 0 && <p className="fine">{lines.length === 1 ? 'One shot' : `${lines.length} shots`}, about {Math.round(lines.reduce((a, l) => a + guess(l, kit.narration.speed) + 0.3, 0))} seconds.</p>}
          </>}
          {from === 'mine' && picks}
        </div>
        <div className="story-kit">
          {channels.length > 0 && <Picker label="Channel" value={channel} onChange={setChannel}><option value="">None</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Picker>}
          {chosen ? <p className="fine">{format ? `The format is ${format.label}. ` : ''}Voice, captions, look and music come from {chosen.name}. <button type="button" className="link" onClick={() => ui({ dialog: null, view: 'channels' })}>Change them there</button></p> : <KitFields kit={kit} onChange={set} length={how === 'topic'} more={false} />}
          <div className="row story-go"><Button kind="primary" disabled={!ready || !!run} onClick={() => void go()}>{run ? stepText(run.step) : 'Make the video'}</Button>{run && <Button kind="quiet" onClick={() => run.stop.abort()}>Stop</Button>}</div>
        </div>
      </div>
    </div>
  );
}
