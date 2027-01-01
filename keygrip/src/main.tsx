import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/standard.css';
import './app/styles.css';
import { App } from './app/App.tsx';
import { connect } from './app/state/library.ts';
import { startFilms } from './app/state/films.ts';
import { play, redraw, startPlayer } from './app/play/player.ts';
import { fontReady } from './app/play/titles.ts';
import { warmHost } from './app/host.ts';
import { problem } from './app/state/ui.ts';

const root = createRoot(document.getElementById('root')!);
warmHost();
await connect().catch(problem);
await startFilms().catch(problem);
root.render(<App />);
startPlayer();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
void fontReady().then(redraw);
