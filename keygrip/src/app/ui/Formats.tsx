import { useEffect, useRef, useState } from 'react';
import { FORMATS, formatById, withFormat } from '../../engine/formats.ts';
import { plainLine } from '../../engine/narration.ts';
import { readAnswer, storyPrompt } from '../../engine/story.ts';
import type { Edit, Kit, Overlay, Story, StoryBrief } from '../../engine/types.ts';
import { guess } from '../../engine/voice/text.ts';
import { useLibrary } from '../state/library.ts';
import { prefs } from '../state/db.ts';
import { writer, writers, type Writer, type WriterInfo } from '../story.ts';
import { Button, Slider, Toggle } from './controls.tsx';
import { copyText } from './copy.ts';
import { Picker } from './KitFields.tsx';

/** The kinds of video, each shown by a frame the app itself made with its settings. */
export function FormatPicker({ kit, onChange }: { kit: Kit; onChange: (k: Kit) => void }) {
  const row = useRef<HTMLDivElement>(null), f = formatById.get(kit.format ?? '');
  useEffect(() => { const on = row.current?.querySelector<HTMLElement>('[aria-pressed=true]'); if (on && row.current) row.current.scrollLeft += on.getBoundingClientRect().left - row.current.getBoundingClientRect().left - (row.current.clientWidth - on.clientWidth) / 2; }, []);
  return (
    <section className="formats" aria-label="Format">
      <div className="format-row" ref={row}>
        {FORMATS.map((x) => <button key={x.id} type="button" className="format" aria-pressed={kit.format === x.id} title={x.hint} onClick={() => onChange(withFormat(kit, x.id))}><img src={`${import.meta.env.BASE_URL}formats/${x.id}.jpg`} alt="" width={270} height={480} loading="lazy" /><span>{x.label}</span></button>)}
        <button type="button" className="format format-none" aria-pressed={!f} onClick={() => onChange(withFormat(kit, null))}><i /><span>No format</span></button>
      </div>
      <p className="fine">{f ? `${f.hint}. It sets the writing, pace, voice, captions and sound, and you can still change all of them.` : 'A plain story, told with the settings you choose.'}</p>
    </section>
  );
}

/** Who writes, kept as the person's choice. */
export function useWriter(): { who: WriterInfo | null; all: WriterInfo[]; choose: (w: Writer) => void } {
  const status = useLibrary((s) => s.status), [all, setAll] = useState<WriterInfo[]>([]), [who, setWho] = useState<WriterInfo | null>(null);
  useEffect(() => { let live = true; void Promise.all([writers(), writer()]).then(([a, w]) => { if (live) { setAll(a); setWho(w); } }); return () => { live = false; }; }, [status]);
  return { who, all, choose: (id) => { const w = all.find((x) => x.id === id); if (w) { prefs.set('writer', id); setWho(w); } } };
}
export function WriterPicker({ who, all, choose }: ReturnType<typeof useWriter>) {
  if (!who) return null;
  return <div className="writer">{all.length > 1 && <Picker label="Written by" value={who.id} onChange={(v) => choose(v as Writer)}>{all.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</Picker>}{who.id !== 'chat' && <p className="fine">{who.note}</p>}</div>;
}

const CHATS = [['Claude', 'https://claude.ai/new'], ['ChatGPT', 'https://chatgpt.com/'], ['Gemini', 'https://gemini.google.com/app']] as const;
/** The free way that works everywhere: our instructions go out, the plan comes back. */
export function ChatWriter({ briefs, speed, onStories }: { briefs: StoryBrief[]; speed: number; onStories: (s: Story[] | null) => void }) {
  const [text, setText] = useState(''), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null), ready = briefs.length > 0 && briefs.every((b) => b.topic.trim());
  const read = (v: string) => {
    setText(v); if (!v.trim()) { setNote(null); onStories(null); return; }
    try {
      const got = readAnswer(v, briefs), lines = got.reduce((n, s) => n + s.lines.length, 0), long = got.reduce((n, s) => n + s.lines.reduce((a, l) => a + guess(l.say, speed) + 0.3, 0), 0);
      setNote({ ok: true, text: got.length > 1 ? `${got.length} videos, ${lines} shots in all.` : `"${plainLine(got[0].title)}", ${lines} shots, about ${Math.round(long)} seconds.` }); onStories(got);
    } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : 'This could not be read.' }); onStories(null); }
  };
  return (
    <div className="chat-writer">
      <p>Copy the prompt, send it to any chat assistant, and paste its answer below. The free plans are enough: {CHATS.map(([n, url], i) => <span key={n}>{i ? (i === CHATS.length - 1 ? ' or ' : ', ') : ''}<a href={url} target="_blank" rel="noreferrer">{n}</a></span>)}.</p>
      <Button icon="copy" disabled={!ready} onClick={() => { const { system, prompt } = storyPrompt(briefs); void copyText(`${system}\n\n${prompt}`, 'Prompt'); }}>{briefs.length > 1 ? `Copy the prompt for ${briefs.length} videos` : 'Copy the prompt'}</Button>
      <label className="field"><span>The answer</span><textarea rows={text ? 4 : 2} value={text} placeholder="Paste it here" spellCheck={false} onChange={(e) => read(e.target.value)} /></label>
      {note && <p className={note.ok ? 'fine' : 'warn'} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
    </div>
  );
}

const share = (v: number) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`);
/** What the edit adds on top of the shots. */
export function EnergyFields({ edit, onEdit, overlay, onOverlay }: { edit: Edit; onEdit: (p: Partial<Edit>) => void; overlay: Overlay; onOverlay: (p: Partial<Overlay>) => void }) {
  return (
    <div className="energy">
      <Slider label="Zoom on stressed words" value={edit.punch} min={0} max={1} step={0.05} show={share} onChange={(punch) => onEdit({ punch })} />
      <Slider label="Hits and whooshes" value={edit.hits} min={0} max={1} step={0.05} show={share} onChange={(hits) => onEdit({ hits })} />
      <label className="field"><span>Your name on the video</span><input value={overlay.handle} maxLength={40} placeholder="@yourchannel" spellCheck={false} onChange={(e) => onOverlay({ handle: e.target.value })} /></label>
      <Toggle label="Progress bar" hint="A thin line along the top edge" checked={overlay.bar} onChange={(bar) => onOverlay({ bar })} />
    </div>
  );
}
