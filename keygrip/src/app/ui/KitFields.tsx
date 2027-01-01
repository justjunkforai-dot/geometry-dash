import { LOOKS } from '../../engine/looks/catalog.ts';
import { CAPTION_STYLES } from '../../engine/captions.ts';
import { SCORES } from '../../engine/sound/score.ts';
import type { Kit } from '../../engine/types.ts';
import { VOICES } from '../../engine/voice/voices.ts';
import { SILENT } from '../play/voice.ts';
import { useLibrary } from '../state/library.ts';
import { Button, Choice } from './controls.tsx';
import { hearVoice, useRemoteVoices } from './Script.tsx';
import { problem } from '../state/ui.ts';
import { useState } from 'react';

const LENGTHS = [20, 30, 45, 60, 90].map((value) => ({ value, label: value < 60 ? `${value} s` : value === 60 ? '1 min' : '1½ min' }));
const SHAPES = [{ value: '9:16', label: 'Tall 9:16' }, { value: '1:1', label: 'Square' }, { value: '16:9', label: 'Wide 16:9' }] as { value: Kit['shape']; label: string }[];

export function Picker({ label, value, onChange, children, action }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="picker"><label><span>{label}</span><span className="select select-wide"><select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></span></label>{action}</div>;
}

/** Everything that stays the same from one video of a channel to the next. */
export function KitFields({ kit, onChange, length = true }: { kit: Kit; onChange: (k: Kit) => void; length?: boolean }) {
  const others = useRemoteVoices(), { mode, status } = useLibrary(), set = (p: Partial<Kit>) => onChange({ ...kit, ...p }), [busy, setBusy] = useState(false);
  return (
    <div className="kit">
      {length && <Choice label="Length" value={kit.seconds} options={LENGTHS} onChange={(seconds) => set({ seconds })} />}
      <Choice label="Frame" value={kit.shape} options={SHAPES} onChange={(shape) => set({ shape, captions: { ...kit.captions, y: shape === '9:16' ? 0.66 : shape === '1:1' ? 0.78 : 0.84 } })} />
      <div className="pickers">
        <Picker label="Voice" value={kit.narration.voice} onChange={(voice) => set({ narration: { ...kit.narration, voice } })} action={kit.narration.voice !== SILENT && <Button icon="play" aria-label="Hear this voice" title="Hear it" disabled={busy} onClick={() => { setBusy(true); hearVoice(kit.narration).catch(problem).finally(() => setBusy(false)); }} />}>
          {VOICES.map((v) => <option key={v.id} value={`local:${v.id}`}>{v.name}, {v.accent}</option>)}{others.length > 0 && <optgroup label="ElevenLabs">{others.map((v) => <option key={v.id} value={`eleven:${v.id}`}>{v.name}</option>)}</optgroup>}<option value={SILENT}>No voice, captions only</option>
        </Picker>
        <Picker label="Captions" value={kit.captions.on ? kit.captions.style : ''} onChange={(v) => set({ captions: v ? { ...kit.captions, on: true, style: v as Kit['captions']['style'] } : { ...kit.captions, on: false } })}>{CAPTION_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="">None</option></Picker>
        <Picker label="Pictures" value={mode === 'server' ? kit.pictures : 'mine'} onChange={(v) => set({ pictures: v as Kit['pictures'] })}>{mode === 'server' && <option value="stock">Find free photos</option>}{status?.fal && <option value="make">Make them, paid to fal</option>}<option value="mine">Use my own</option></Picker>
        <Picker label="Music" value={kit.music ?? ''} onChange={(v) => set({ music: v || null })}><option value="auto">Whatever fits</option>{SCORES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="">None</option></Picker>
        <Picker label="Look" value={kit.look} onChange={(look) => set({ look })}><option value="auto">Whatever fits</option>{LOOKS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Picker>
        <Picker label="Cuts" value={kit.cuts} onChange={(v) => set({ cuts: v as Kit['cuts'] })}><option value="hard">Hard cuts</option><option value="soft">Dissolves</option><option value="mixed">A mix, with some flair</option></Picker>
      </div>
    </div>
  );
}
