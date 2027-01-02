// A place to try things: code from outside puts the world into any state and gets a picture back.
import * as THREE from 'three';
import * as worlds from '../src/engine/stage/world.ts';
import * as poses from '../src/engine/stage/poses.ts';
import { Lull, V } from '../src/engine/stage/lull.ts';
import { fair } from '../src/engine/stage/fair.ts';
const canvas = document.querySelector('canvas')!, world = new worlds.World(canvas), L = new Lull(world), api = window as unknown as Record<string, unknown>, F = fair(L);
api.draw = async (code: string, t: number, w: number, h: number, samples: number) => { const f = new Function('L', 'F', 'V', 'P', 'W', 'T', 't', code), at = performance.now(); L.faces = true; world.render(t, (time) => { L.clear(); const m = f(L, F, V, poses, worlds, THREE, time); L.faces = false; return m; }, { w, h, samples, fps: 24 }); const b = await new Promise<Blob>((ok) => canvas.toBlob((v) => ok(v!), 'image/jpeg', 0.94)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return { b: btoa(s), ms: performance.now() - at }; };
Object.assign(api, { L, F, world, ready: true });
