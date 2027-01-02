import { FOLEY, foley, type FoleyId } from '../src/engine/sound/foley.ts';
import { random } from '../src/engine/sound/random.ts';
import { lines, starts, type Film, type Said } from '../src/engine/stage/film.ts';
import { EMPTY } from '../src/engine/stage/films/empty.ts';
import { HEAVY_RAIN, rain, RAIN } from '../src/engine/stage/films/rook.ts';
import { soundtrack } from '../src/engine/stage/soundtrack.ts';
const api = window as unknown as Record<string, unknown>, FILMS: Record<string, Film> = { rain: RAIN, empty: EMPTY, heavy: HEAVY_RAIN };
/** Both channels as 16 bit, one sample after the other, in base64. */
const pack = (c: readonly Float32Array[]) => { const n = c[0].length, a = new Int16Array(n * 2); for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) a[i * 2 + k] = Math.max(-1, Math.min(1, c[k][i])) * 32767; const b = new Uint8Array(a.buffer); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const unpack = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
api.film = async (id: string, voices: Record<string, string>, said: Record<string, Said>, only?: 'voice' | 'foley' | 'music', bpm?: number, bare?: boolean, song?: [string, string]) => pack(await soundtrack(bpm && id === 'rain' ? rain(bpm) : FILMS[id], Object.fromEntries(Object.entries(voices).map(([k, v]) => [k, unpack(v)])), said, { only, bare, song: song && [unpack(song[0]), unpack(song[1])] }));
api.one = (id: FoleyId, d: number, k: number) => pack(foley(id, 48000, random(3), { d, k })); api.shots = (id: string) => starts(FILMS[id]).map(({ shot, from }) => ({ id: shot.id, d: shot.d, from, lines: lines(shot) })); api.names = Object.keys(FOLEY); api.ready = true;
