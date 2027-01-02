import { type BufferGeometry, Color, type Material, Matrix4, Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { drawFilm, type Film, type Said } from '../src/engine/stage/film.ts';
import type { Lull } from '../src/engine/stage/lull.ts';

// Carries one moment of a film out of the browser: every visible surface of the people and the things they hold, where it stands, and the camera.
// Another renderer, one that follows the light itself, can then take the picture with the same acting.
const b64 = (a: ArrayBufferView) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const look = (m: Material) => { const p = m as MeshPhysicalMaterial, c = p.color instanceof Color ? p.color.toArray() : [0, 0, 0]; return { type: m.type, kind: m.name, colour: c, rough: p.roughness ?? 0.5, metal: p.metalness ?? 0, clear: p.clearcoat ?? 0, opacity: m.transparent ? m.opacity : 1, side: m.side, map: !!p.map, glow: p.emissive instanceof Color && !p.emissiveMap ? p.emissive.toArray().map((v) => v * p.emissiveIntensity) : [0, 0, 0] }; };
const seen = (o: Object3D | null): boolean => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
/** Shapes that stay the same are only sent once: `known` holds the ones the other side already has. */
const known = new Map<string, number>();
export function carry(L: Lull, film: Film, T: number, said: Record<string, Said>, fresh = false) {
  if (fresh) known.clear(); let moment: unknown = null; const w = L.world as unknown as { passes: unknown }, was = w.passes; w.passes = (time: number, set: (t: number) => unknown) => { moment = set(time); return [][Symbol.iterator](); };
  try { drawFilm(L, film, T, said, { w: 90, h: 160, samples: 1, fps: 24 }); } finally { w.passes = was; }
  const out: Record<string, unknown>[] = [], shapes: Record<string, unknown> = {}, groups: [string, Object3D][] = [['hero', L.hero.root], ['nell', L.nell.root], ['um', L.um.root], ['tag', L.tag], ...L.folks.map((f, i): [string, Object3D] => [`folk${i}`, f.root]), ...L.fish.map((f, i): [string, Object3D] => [`fish${i}`, f])];
  for (const [who, root] of groups) { if (!seen(root)) continue; root.updateMatrixWorld(true); root.traverse((o) => { const m = o as Mesh; if (!m.isMesh || !seen(m)) return; const g = m.geometry as BufferGeometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv'), edge = g.getAttribute('aEdge'), v = (p as unknown as { version: number }).version, key = g.uuid; if (known.get(key) !== v) { known.set(key, v); shapes[key] = { p: b64(new Float32Array(p.array)), n: n && b64(new Float32Array(n.array)), uv: uv && b64(new Float32Array(uv.array)), e: edge && b64(new Float32Array(edge.array)), i: g.index && b64(new Uint32Array(g.index.array)) }; } out.push({ who, name: m.name, part: m.parent?.name ?? '', shape: key, at: m.matrixWorld.toArray(), look: look(Array.isArray(m.material) ? m.material[0] : m.material) }); }); }
  const M = moment as { aim: { eye: { toArray(): number[] }; at: { toArray(): number[] }; fov: number; roll?: number; focus?: number; lens: number }; mood: unknown; flash?: number; lights?: { at: { toArray(): number[] }; colour: string; power: number }[] } | null;
  const face = (f: typeof L.hero) => ({ head: f.head.matrixWorld.toArray(), chest: f.chest.matrixWorld.toArray(), face: f.face.canvas.toDataURL('image/png').split(',')[1] });
  return { T, aim: M && { ...M.aim, eye: M.aim.eye.toArray(), at: M.aim.at.toArray() }, flash: M?.flash ?? 0, lights: (M?.lights ?? []).map((l) => ({ ...l, at: l.at.toArray() })), shapes, things: out, hero: seen(L.hero.root) ? face(L.hero) : null, nell: seen(L.nell.root) ? face(L.nell) : null, um: seen(L.um.root) ? L.um.root.matrixWorld.toArray() : null, one: new Matrix4().toArray() };
}
