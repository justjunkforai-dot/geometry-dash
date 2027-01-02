import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/standard.css';
import '@fontsource-variable/noto-sans-devanagari/wght.css';
import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/newsreader/wght-italic.css';
import './app/styles.css';
import { App } from './app/App.tsx';
import { connect } from './app/state/library.ts';
import { startFilms } from './app/state/films.ts';
import { loadChannels } from './app/state/channels.ts';
import { play, redraw, startPlayer } from './app/play/player.ts';
import { fontReady, textOf } from './app/play/titles.ts';
import { TALL } from './engine/voice/languages.ts';
import { useFilm } from './app/state/film.ts';
import { startFilming } from './app/filming.ts';
import { warmHost } from './app/host.ts';
import { problem } from './app/state/ui.ts';

const root = createRoot(document.getElementById('root')!);
warmHost();
await connect().catch(problem);
await Promise.all([startFilms(), loadChannels()]).catch(problem);
root.render(<App />);
startPlayer();
startFilming();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
void fontReady().then(redraw);
// Other scripts bring their letters along when a film first uses them.
let tall = false; const letters = () => { if (!tall && TALL.test(textOf(useFilm.getState().film))) { tall = true; void fontReady('क').then(redraw); } }; letters(); useFilm.subscribe(letters);
