import { useState } from 'react';
import { CAPTION_STYLES } from '../../engine/captions.ts';
import { LOOKS } from '../../engine/looks/catalog.ts';
import { SCORES } from '../../engine/sound/score.ts';
import type { Kit } from '../../engine/types.ts';
import { VOICES } from '../../engine/voice/voices.ts';
import { SILENT } from '../play/voice.ts';
import { useLibrary } from '../state/library.ts';
import { canSearch } from '../state/stock.ts';
import { problem } from '../state/ui.ts';
import { Button, Choice, Toggle } from './controls.tsx';
import { EnergyFields } from './Formats.tsx';
import { LOOPS } from '../../engine/loops/list.ts';
import { FilmHint } from './Filming.tsx';
import { hearVoice, useRemoteVoices } from './Script.tsx';

const LENGTHS = [20, 30, 45, 60, 90].map((value) => ({ value, label: value < 60 ? `${value} s` : value === 60 ? '1 min' : '1½ min' }));
const SHAPES = [{ value: '9:16', label: 'Tall 9:16' }, { value: '1:1', label: 'Square' }, { value: '16:9', label: 'Wide 16:9' }] as { value: Kit['shape']; label: string }[];

export function Picker({ label, value, onChange, children, action }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="picker"><label><span>{label}</span><span className="select select-wide"><select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></span></label>{action}</div>;
}
/** Where pictures come from right now, whatever was chosen on another machine. */
export function sourceOf(kit: Kit): Kit['pictures'] { const { status } = useLibrary.getState(), want = kit.pictures; if (want === 'film') return status?.local?.filmer ? 'film' : canSearch() ? 'footage' : 'mine'; return want === 'make' ? (status?.fal || status?.local?.painter ? 'make' : canSearch() ? 'stock' : 'mine') : want === 'mine' || canSearch() ? want : 'mine'; }

/** Everything that stays the same from one video of a channel to the next. */
export function KitFields({ kit, onChange, length = true, more = true }: { kit: Kit; onChange: (k: Kit) => void; length?: boolean; /** Shows the finer settings of the edit as well. */ more?: boolean }) {
  const others = useRemoteVoices(), { status, assets } = useLibrary(), set = (p: Partial<Kit>) => onChange({ ...kit, ...p }), [busy, setBusy] = useState(false), painter = status?.local?.painter, clips = assets.filter((a) => a.kind === 'video' && a.duration);
  return (
    <div className="kit">
      {length && <Choice label="Length" value={kit.seconds} options={LENGTHS} onChange={(seconds) => set({ seconds })} />}
      <Choice label="Frame" value={kit.shape} options={SHAPES} onChange={(shape) => set({ shape, captions: { ...kit.captions, y: shape === '9:16' ? 0.66 : shape === '1:1' ? 0.78 : 0.84 } })} />
      <div className="pickers">
        <Picker label="Voice" value={kit.narration.voice} onChange={(voice) => set({ narration: { ...kit.narration, voice } })} action={kit.narration.voice !== SILENT && <Button icon="play" aria-label="Hear this voice" title="Hear it" disabled={busy} onClick={() => { setBusy(true); hearVoice(kit.narration).catch(problem).finally(() => setBusy(false)); }} />}>
          {[...new Set(VOICES.map((v) => v.accent))].map((a) => <optgroup key={a} label={a}>{VOICES.filter((v) => v.accent === a).map((v) => <option key={v.id} value={`local:${v.id}`}>{v.name}</option>)}</optgroup>)}{others.length > 0 && <optgroup label="ElevenLabs">{others.map((v) => <option key={v.id} value={`eleven:${v.id}`}>{v.name}</option>)}</optgroup>}<option value={SILENT}>No voice</option>
        </Picker>
        <Picker label="Captions" value={kit.captions.on ? kit.captions.style : ''} onChange={(v) => set({ captions: v ? { ...kit.captions, on: true, style: v as Kit['captions']['style'] } : { ...kit.captions, on: false } })}>{CAPTION_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="">None</option></Picker>
        <Picker label="Pictures" value={sourceOf(kit)} onChange={(v) => set({ pictures: v as Kit['pictures'] })}>{status?.local?.filmer && <option value="film">AI video, on your graphics card</option>}{canSearch() && <><option value="footage">Free footage and photos</option><option value="stock">Free photos</option></>}{(painter || status?.fal) && <option value="make">{painter ? 'Made on this computer' : 'Made by fal, paid'}</option>}<option value="mine">My own</option></Picker>
        <Picker label="Music" value={kit.music ?? ''} onChange={(v) => set({ music: v || null })}><option value="auto">Whatever fits</option>{SCORES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="">None</option></Picker>
        <Picker label="Look" value={kit.look} onChange={(look) => set({ look })}><option value="auto">Whatever fits</option>{LOOKS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Picker>
        <Picker label="Cuts" value={kit.cuts} onChange={(v) => set({ cuts: v as Kit['cuts'] })}><option value="hard">Hard cuts</option><option value="soft">Dissolves</option><option value="mixed">A mix, with some flair</option></Picker>
        <Picker label="Split screen" value={kit.split ?? ''} onChange={(v) => set({ split: v || null })}><option value="">None</option><optgroup label="Loops"><option value="loop:any">A different one each time</option>{LOOPS.map((l) => <option key={l.id} value={`loop:${l.id}`}>{l.label}</option>)}</optgroup>{clips.length > 0 && <optgroup label="Your videos">{clips.map((a) => <option key={a.id} value={`asset:${a.id}`}>{a.name}</option>)}</optgroup>}</Picker>
        <Picker label="Openings" value={`${kit.openings}`} onChange={(v) => set({ openings: Number(v) })}><option value="1">One</option><option value="2">Two to compare</option><option value="3">Three to compare</option><option value="4">Four to compare</option></Picker>
      </div>
      <FilmHint kit={kit} />
      {more && <><Toggle label="Big words in the scene" hint="Numbers, times and places, standing behind the subject" checked={kit.cards} onChange={(cards) => set({ cards })} /><EnergyFields edit={kit.edit} onEdit={(p) => set({ edit: { ...kit.edit, ...p } })} overlay={kit.overlay} onOverlay={(p) => set({ overlay: { ...kit.overlay, ...p } })} /></>}
    </div>
  );
}
