import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { plainLine } from '../../engine/narration.ts';
import { addOpenings, cardOf, dropOpening, MOST_OPENINGS, openingsOf, patchOpening, withOpening, type Opening } from '../../engine/openings.ts';
import { withCard } from '../../engine/cards.ts';
import { hooksPrompt, readHooks } from '../../engine/story.ts';
import { seek, setSound } from '../play/player.ts';
import { edit, select, useFilm } from '../state/film.ts';
import { problem, toast, ui } from '../state/ui.ts';
import { writeHooks } from '../story.ts';
import { Button, Choice, DialogBox } from './controls.tsx';
import { copyText } from './copy.ts';
import { useWriter, WriterPicker } from './Formats.tsx';

const show = (i: number) => { edit((f) => withOpening(f, i)); select(useFilm.getState().film.shots[0]?.id ?? null); seek(0); };

/** One line above the script: which opening is in the film, and the way to the others. */
export function OpeningsBar() {
  const list = useFilm((s) => s.film.openings), film = useFilm.getState().film, all = openingsOf(film);
  return (
    <div className="openings-bar">
      {list ? <><span aria-hidden="true">Opening</span><Choice label="Opening" hideLabel value={all.find((o) => o.on)?.i ?? 0} options={all.map((o) => ({ value: o.i, label: o.name, title: plainLine(o.shot.line ?? '') }))} onChange={show} /><Button kind="quiet" onClick={() => ui({ dialog: 'openings' })}>Edit</Button></>
        : <Button kind="quiet" icon="plus" onClick={() => ui({ dialog: 'openings' })}>Try other openings</Button>}
    </div>
  );
}

function Row({ o, only }: { o: Opening; only: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null), line = o.shot.line ?? '', [card, setCard] = useState(() => cardOf(o.shot)), was = cardOf(o.shot), change = (text: string) => edit((f) => patchOpening(f, o.i, (s) => ({ ...s, line: text.trim() ? text : undefined })), `opening.${o.i}`);
  useLayoutEffect(() => { const el = box.current!; el.style.height = '0'; el.style.height = `${el.scrollHeight}px`; }, [line]);
  useEffect(() => setCard(was), [was]);
  return (
    <li data-on={o.on || undefined}>
      <button type="button" className="opening-name" aria-pressed={o.on} aria-label={o.on ? `Opening ${o.name} is in the film` : `Put opening ${o.name} into the film`} onClick={() => { if (!o.on) show(o.i); }}>{o.name}</button>
      <div className="opening-text">
        <textarea ref={box} rows={1} value={line} maxLength={600} aria-label={`Opening ${o.name}`} placeholder="The first line" onChange={(e) => change(e.target.value.replace(/\n/g, ' '))} />
        <input value={card} maxLength={18} aria-label={`Big words on opening ${o.name}`} placeholder="No big words" onChange={(e) => setCard(e.target.value)} onBlur={() => { if (card.trim() !== was) edit((f) => patchOpening(f, o.i, (s) => withCard(s, card.trim().toUpperCase()))); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </div>
      {!only && <Button kind="quiet" icon="trash" aria-label={`Delete opening ${o.name}`} title="Delete" onClick={() => { edit((f) => dropOpening(f, o.i)); select(useFilm.getState().film.shots[0]?.id ?? null); }} />}
    </li>
  );
}

export function OpeningsDialog() {
  const film = useFilm((s) => s.film), all = openingsOf(film), room = MOST_OPENINGS - all.length, writing = useWriter(), { who } = writing, [text, setText] = useState(''), [busy, setBusy] = useState<AbortController | null>(null), ask = Math.min(3, room), chat = who?.id === 'chat';
  useEffect(() => () => busy?.abort(), [busy]);
  const add = (hooks: ReturnType<typeof readHooks>) => { const before = openingsOf(useFilm.getState().film).length; edit((f) => addOpenings(f, hooks)); const n = openingsOf(useFilm.getState().film).length - before; toast(n === 0 ? 'These openings are there already.' : n === 1 ? 'One opening added.' : `${n} openings added.`); return n; };
  const write = async () => { const c = new AbortController(); setBusy(c); try { add(await writeHooks(useFilm.getState().film, ask, c.signal)); } catch (e) { problem(e); } finally { setBusy(null); } };
  const close = () => ui({ dialog: null }), says = film.shots.map((s) => plainLine(s.line ?? '')).filter(Boolean);
  return (
    <DialogBox title="Openings" wide onClose={close} footer={<><Button onClick={() => { close(); seek(0); void setSound(true); }}>Watch</Button><Button kind="primary" onClick={() => ui({ dialog: 'export' })}>{all.length > 1 ? `Export all ${all.length}` : 'Export video'}</Button></>}>
      <div className="openings">
        <p>The first line decides who stays. Post the same video with different ones, and compare how many people are still watching after three seconds.</p>
        <ol>{all.map((o) => <Row key={o.shot.id} o={o} only={all.length < 2} />)}</ol>
        {room > 0 ? <div className="openings-more">
          <WriterPicker {...writing} />
          <div className="row">{chat ? <Button icon="copy" disabled={says.length < 2} onClick={() => void copyText(hooksPrompt(says, ask, undefined, true), 'Prompt')}>{ask === 1 ? 'Copy a prompt for one more' : `Copy a prompt for ${ask} more`}</Button> : <Button disabled={!!busy || says.length < 2} onClick={() => void write()}>{busy ? 'Writing' : ask === 1 ? 'Write one more' : `Write ${ask} more`}</Button>}{busy && <Button kind="quiet" onClick={() => busy.abort()}>Stop</Button>}</div>
          <form onSubmit={(e) => { e.preventDefault(); if (add(readHooks(text))) setText(''); }}><label className="field"><span>{chat ? 'Your own, or the answer from the chat, one per line' : 'Your own, one per line'}</span><textarea rows={3} value={text} maxLength={3000} placeholder="Nothing that fell in here ever landed." onChange={(e) => setText(e.target.value)} /></label><button type="submit" className="btn btn-plain" disabled={!text.trim()}>Add</button></form>
        </div> : <p className="fine">Six is the most. Delete one to add another.</p>}
      </div>
    </DialogBox>
  );
}
