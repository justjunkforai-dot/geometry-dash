import { drawFilm, lengthOf, lines, type Said, starts } from '../src/engine/stage/film.ts';
import { EMPTY } from '../src/engine/stage/films/empty.ts';
import { HEAVY_RAIN, RAIN } from '../src/engine/stage/films/rook.ts';
import { carry } from './carry.ts';
import { Lull } from '../src/engine/stage/lull.ts';
import { World } from '../src/engine/stage/world.ts';
import { drawTitles } from '../src/engine/stage/titles.ts';
const canvas = document.querySelector('canvas')!, world = new World(canvas), lull = new Lull(world), api = window as unknown as Record<string, unknown>;
let said: Record<string, Said> = {};
api.said = (v: Record<string, Said>) => { said = v; };
const film = { empty: EMPTY, heavy: HEAVY_RAIN }[new URLSearchParams(location.search).get('film') ?? ''] ?? RAIN;
api.shots = () => starts(film).map(({ shot, from }) => ({ id: shot.id, d: shot.d, from, lines: lines(shot) }));
api.length = lengthOf(film);
/** Draws the second `T` and gives the picture back as a file. */
api.frame = async (T: number, w: number, h: number, samples: number, fps = 24, type = 'image/jpeg', q = 0.95) => { drawFilm(lull, film, T, said, { w, h, samples, fps }); const b = await new Promise<Blob>((ok) => canvas.toBlob((v) => ok(v!), type, q)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
const words = document.createElement('canvas'), blob = async (c: HTMLCanvasElement) => { const b = await new Promise<Blob>((ok) => c.toBlob((v) => ok(v!), 'image/png')), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
/** The words alone, on nothing. An empty answer means there are none. */
api.titles = async (T: number, w: number, h: number) => { words.width = w; words.height = h; const g = words.getContext('2d')!; return drawTitles(g, film, said, T, w, h) ? blob(words) : ''; };
/** One moment as geometry, for a renderer outside the browser. */
api.carry = (T: number, fresh = false) => JSON.stringify(carry(lull, film, T, said, fresh));
api.world = world; api.lull = lull; api.ready = true;
