import { useEffect, useRef } from 'react';
import { layout } from '../../engine/film.ts';
import { useFilm } from '../state/film.ts';
import { ui, useUi } from '../state/ui.ts';
import { now, onTime, setSound, toggle, usePlayer } from '../play/player.ts';
import { Button, clock } from './controls.tsx';
import { FilmFrame } from './Inspector.tsx';
import { Icon } from './icons.tsx';

export function Transport() {
  const { playing, waiting } = usePlayer(), sound = useUi((s) => s.sound), loop = useUi((s) => s.loop), film = useFilm((s) => s.film), time = useRef<HTMLSpanElement>(null), { total } = layout(film), many = film.shots.length > 1;
  useEffect(() => onTime((t) => { if (time.current) time.current.textContent = clock(t, film.fps); }), [film.fps]);
  return (
    <div className="transport">
      <div className="row">
        <Button kind="quiet" className="play" icon={playing ? 'pause' : 'play'} aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (space)`} onClick={toggle} disabled={!film.shots.length} />
        <span className="time"><span ref={time}>{clock(now(), film.fps)}</span><span>{clock(total, film.fps)}</span></span>
        {waiting && <span className="fine" role="status">Loading</span>}
      </div>
      <div className="row">
        {many && <Button kind="quiet" icon={loop === 'shot' ? 'loop' : 'film'} aria-pressed={loop === 'film'} title={loop === 'shot' ? 'Repeating the selected shot' : 'Playing the whole film'} onClick={() => ui({ loop: loop === 'shot' ? 'film' : 'shot', join: null })}>{loop === 'shot' ? 'This shot' : 'Whole film'}</Button>}
        <button type="button" className="btn btn-quiet" aria-pressed={sound} title={sound ? 'Turn sound off' : 'Turn sound on'} onClick={() => void setSound(!sound)}><Icon name={sound ? 'sound' : 'mute'} /><span className="wide-only">{sound ? 'Sound on' : 'Sound off'}</span></button>
      </div>
      <FilmFrame />
    </div>
  );
}
