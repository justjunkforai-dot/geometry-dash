import { edit, patchShot, useFilm, useShot } from '../state/film.ts';
import { useUi } from '../state/ui.ts';
import { addMusicFile, cutToBeat, SCORES, setMusic, useMusic } from '../play/music.ts';
import { setSound } from '../play/player.ts';
import { Button, clock, Slider, Toggle } from './controls.tsx';
import { FileButton } from './Pictures.tsx';

export function SoundPanel() {
  const music = useFilm((s) => s.film.music), info = useMusic(), sound = useUi((s) => s.sound), shot = useShot(), shots = useFilm((s) => s.film.shots), allOn = shots.every((s) => s.sound.on);
  const pick = (id: string, label: string) => { if (music?.file === `score:${id}`) edit((f) => ({ ...f, music: null })); else { setMusic(`score:${id}`, label); if (!sound) void setSound(true); } };
  const change = (patch: Partial<NonNullable<typeof music>>, tag: string) => edit((f) => (f.music ? { ...f, music: { ...f.music, ...patch } } : f), tag);
  return (
    <div className="library">
      <div className="panel-scroll">
        <section className="group"><header><h3>Music</h3>{music && <Button kind="quiet" icon="close" onClick={() => edit((f) => ({ ...f, music: null }))}>Remove</Button>}</header>
          <ul className="scores">{SCORES.map((s) => <li key={s.id}><button type="button" aria-pressed={music?.file === `score:${s.id}`} onClick={() => pick(s.id, s.label)}><b>{s.label}</b><span>{s.hint}</span><span className="num">{s.bpm}</span></button></li>)}</ul>
          <p className="fine">Composed on the spot for the length of your film. Yours to use anywhere.</p>
          <FileButton kind="plain" icon="music" accept="audio/*" multiple={false} onFiles={(f) => void addMusicFile(f[0]).then(() => { if (!sound) void setSound(true); })}>Use your own music</FileButton>
        </section>
        {music && (
          <section className="group"><header><h3>{music.name}</h3></header>
            <Slider label="Volume" value={music.volume} min={0} max={1} reset={0.7} show={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => change({ volume }, 'music-volume')} />
            {info && !music.file.startsWith('score:') && <Slider label="Start at" value={music.offset} min={0} max={Math.max(1, info.duration - 1)} step={0.05} reset={0} show={(v) => clock(v, 10)} onChange={(offset) => change({ offset }, 'music-offset')} />}
            {info && info.beats.length > 3 ? <><p className="fine">{info.sure ? `${Math.round(info.bpm)} beats per minute.` : 'The beat of this piece is hard to hear, so the cuts may drift.'}</p><Button kind="primary" icon="cut" onClick={() => cutToBeat(info)}>Cut to the beat</Button></> : <p className="fine">{info ? 'No steady beat in this one.' : 'Listening for the beat'}</p>}
          </section>
        )}
        <section className="group"><header><h3>Camera and effects</h3></header>
          <p className="fine">Whooshes, weather and impacts are built from the camera's real motion, so they land exactly when it does.</p>
          <Toggle label="In every shot" checked={allOn} onChange={(on) => edit((f) => ({ ...f, shots: f.shots.map((s) => ({ ...s, sound: { ...s.sound, on } })) }))} />
          {shot && <Slider label="Volume of this shot" value={shot.sound.volume} min={0} max={1.2} reset={0.8} disabled={!shot.sound.on} show={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => patchShot((s) => ({ sound: { ...s.sound, volume } }), 'volume')} />}
        </section>
      </div>
    </div>
  );
}
