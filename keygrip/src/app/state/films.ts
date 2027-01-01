import { create } from 'zustand';
import { newFilm } from '../../engine/film.ts';
import type { Film, Project } from '../../engine/types.ts';
import { newId } from '../../engine/shot.ts';
import { db, prefs } from './db.ts';
import { blankShot, openFilm, readFilm, useFilm } from './film.ts';
import { api, useLibrary } from './library.ts';
import { problem } from './ui.ts';

/** Films save themselves a moment after every change: to the server when there is one, otherwise in the browser. */
export const useFilms = create<{ films: Film[]; saved: 'yes' | 'waiting' | 'no' }>(() => ({ films: [], saved: 'yes' }));
const server = () => useLibrary.getState().mode === 'server';

export async function loadFilms() {
  const raw = server() ? (await api<{ projects: Project[] }>('api/projects')).projects.map((p) => p.data) : await db.all<unknown>('films').catch(() => []);
  const films = raw.map(readFilm).filter((f): f is Film => !!f).sort((a, b) => b.updatedAt - a.updatedAt);
  useFilms.setState({ films });
  return films;
}
async function save(film: Film) {
  try {
    if (server()) await api(`api/projects/${film.id}`, { method: 'PUT', json: { name: film.name, data: film } }); else await db.put('films', film.id, film);
    useFilms.setState((s) => ({ saved: 'yes', films: [film, ...s.films.filter((f) => f.id !== film.id)] }));
    prefs.set('film', film.id);
  } catch (e) { if (useFilms.getState().saved !== 'no') problem(e); useFilms.setState({ saved: 'no' }); }
}
/** Saves a film that is not open, for videos made in the background. */
export async function storeFilm(film: Film) {
  if (server()) await api(`api/projects/${film.id}`, { method: 'PUT', json: { name: film.name, data: film } }); else await db.put('films', film.id, film);
  useFilms.setState((s) => ({ films: [film, ...s.films.filter((f) => f.id !== film.id)] }));
}
export async function deleteFilm(id: string) {
  if (server()) await api(`api/projects/${id}`, { method: 'DELETE' }); else await db.remove('films', id);
  useFilms.setState((s) => ({ films: s.films.filter((f) => f.id !== id) }));
}
export const copyOf = (f: Film): Film => { const ids = new Map(f.shots.map((s) => [s.id, newId()])); return { ...structuredClone(f), id: newId(), name: `${f.name} copy`, shots: f.shots.map((s) => ({ ...structuredClone(s), id: ids.get(s.id)! })), joins: Object.fromEntries(Object.entries(f.joins).map(([k, v]) => [ids.get(k) ?? k, v])), updatedAt: Date.now() }; };

/** What a new visitor sees first: a finished shot that is already moving. */
export function starter(): Film { const s = blankShot('sample:highland'); return { ...newFilm(), shots: [{ ...s, moves: [{ id: 'arc-left', amount: 1 }], duration: 5, seed: 7 }] }; }

export async function startFilms() {
  let films: Film[] = [];
  try { films = await loadFilms(); } catch (e) { problem(e); }
  const last = films.find((f) => f.id === prefs.get('film', '')) ?? films[0];
  if (last?.shots.length) openFilm(last); else { const f = starter(); useFilm.setState({ film: f, shotId: f.shots[0].id, past: [], future: [], untouched: true }); }
  let timer = 0;
  useFilm.subscribe((s, old) => {
    if (s.film === old.film || s.untouched) return;
    useFilms.setState({ saved: 'waiting' }); clearTimeout(timer);
    timer = window.setTimeout(() => void save(useFilm.getState().film), 700);
  });
  addEventListener('pagehide', () => { if (useFilms.getState().saved === 'waiting') void save(useFilm.getState().film); });
}
