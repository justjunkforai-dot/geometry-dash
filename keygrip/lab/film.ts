import { draw, LENGTH, type Said, SHOTS } from '../src/engine/stage/films/rook.ts';
import { Lull } from '../src/engine/stage/lull.ts';
import { World } from '../src/engine/stage/world.ts';
const canvas = document.querySelector('canvas')!, world = new World(canvas), lull = new Lull(world), api = window as unknown as Record<string, unknown>;
let said: Record<string, Said> = {};
api.said = (v: Record<string, Said>) => { said = v; };
api.shots = () => { let from = 0; return SHOTS.map((s) => { const o = { id: s.id, d: s.d, from, say: s.say, also: s.also }; from += s.d; return o; }); };
api.length = LENGTH;
/** Draws the second `T` and gives the picture back as a file. */
api.frame = async (T: number, w: number, h: number, samples: number, fps = 24, type = 'image/jpeg', q = 0.95) => { draw(lull, T, said, { w, h, samples, fps }); const b = await new Promise<Blob>((ok) => canvas.toBlob((v) => ok(v!), type, q)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
api.world = world; api.lull = lull; api.ready = true;
