import type { Shot } from '../../engine/types.ts';
import type { Scene } from '../../engine/scene.ts';
import { moveById } from '../../engine/moves/catalog.ts';
import { LENS, NO_ADJUST } from '../../engine/shot.ts';
import { blankShot, currentShot, useFilm } from '../state/film.ts';
import { peek, useScenes } from '../state/scenes.ts';
import { glCanvas, gpu, QUALITY, rigFor, room } from './frame.ts';

/** Every tile of the chart is the person's own picture, filmed with that one move, effect or look. */
export type TileSpec = { kind: 'move' | 'effect' | 'look'; id: string } | { kind: 'frame'; shot: Shot; t: number };
interface Tile { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; spec: TileSpec; visible: boolean; hot: boolean; key: string; drawn: number }

const tiles = new Set<Tile>(), byCanvas = new WeakMap<Element, Tile>();
const SHAPE = 3 / 2, TRAVEL = 3000, REST = 700;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let seen: IntersectionObserver | null = null, share = 4, pace = 16, hotSince = 0;

export function addTile(canvas: HTMLCanvasElement, spec: TileSpec) {
  seen ??= new IntersectionObserver((es) => { for (const e of es) { const t = byCanvas.get(e.target); if (t) t.visible = e.isIntersecting; } }, { rootMargin: '80px' });
  const tile: Tile = { canvas, g: canvas.getContext('2d', { alpha: false })!, spec, visible: false, hot: false, key: '', drawn: 0 };
  tiles.add(tile); byCanvas.set(canvas, tile); seen.observe(canvas);
  return {
    update(next: TileSpec) { tile.spec = next; },
    hover(on: boolean) { tile.hot = on; if (on) hotSince = performance.now(); },
    remove() { tiles.delete(tile); seen?.unobserve(canvas); },
  };
}

const shots = new Map<string, Shot>(), broken = new Set<string>();
/** The demonstration shot for a tile. Cached, so its rig is too. */
function shotOf(spec: TileSpec, base: Shot): Shot {
  if (spec.kind === 'frame') return spec.shot;
  const key = `${spec.kind}:${spec.id}:${base.source}:${base.focus.x},${base.focus.y}:${base.relief}`;
  let s = shots.get(key);
  if (!s) {
    s = { ...blankShot(base.source, base.focus), id: key, relief: base.relief, seed: 7, moves: [], lens: { ...LENS }, adjust: { ...NO_ADJUST } };
    if (spec.kind === 'move') { const m = moveById.get(spec.id)!; s = { ...s, moves: [{ id: spec.id, amount: 1 }], speed: m.speed, duration: m.duration, lens: { ...s.lens, ...m.lens } }; }
    else if (spec.kind === 'effect') s = { ...s, effects: [{ id: spec.id, amount: 1 }], moves: [{ id: 'creep', amount: 0.8 }], speed: 'linear' };
    else s = { ...s, look: { id: spec.id, amount: 1 } };
    shots.set(key, s);
    if (shots.size > 400) shots.delete(shots.keys().next().value!);
  }
  return s;
}

/** Called once per animation frame after the stage is drawn. Draws the few tiles that need it most. */
export function stepTiles(now: number, ms: number, stageBusy: boolean) {
  if (ms < 400) pace += (ms - pace) * 0.1;
  const slow = pace > 45, strained = pace > 22;
  share = strained ? Math.max(1, share - 0.05) : Math.min(8, share + 0.04);
  const base = currentShot(useFilm.getState());
  const scene = base && !base.clip ? peek(base.source) : null, phase = Math.min(1, (now % (TRAVEL + REST)) / TRAVEL);
  const jobs: { tile: Tile; scene: Scene; shot: Shot; t: number; key: string; rank: number }[] = [];
  for (const tile of tiles) {
    if (!tile.visible || !tile.canvas.clientWidth) continue;
    const { spec } = tile, s = spec.kind === 'frame' ? (spec.shot.clip ? null : peek(spec.shot.source)) : scene;
    if (!s || (!base && spec.kind !== 'frame')) continue;
    const shot = shotOf(spec, base!);
    if (broken.has(shot.id)) continue;
    const fixed = spec.kind === 'frame' || spec.kind === 'look';
    const key = `${shot.id}|${spec.kind === 'frame' ? JSON.stringify([spec.shot, spec.t]) : ''}|${tile.canvas.clientWidth}`;
    const fresh = tile.key !== key, moving = !fixed && (tile.hot || (!calm.matches && !slow));
    if (!fresh && !moving) continue;
    const t = spec.kind === 'frame' ? spec.t : spec.kind === 'look' ? 0.4 : tile.hot ? Math.min(1, ((now - hotSince) % (TRAVEL + REST)) / TRAVEL) : moving && !fresh ? phase : slow ? 0.55 : phase;
    jobs.push({ tile, scene: s, shot, t, key, rank: tile.hot ? 3e12 : fresh ? 2e12 - (tile.drawn || 0) : now - tile.drawn });
  }
  if (!jobs.length) return;
  jobs.sort((a, b) => b.rank - a.rank);
  const n = slow ? (stageBusy ? 1 : 2) : Math.round(share), batch = jobs.slice(0, n), dpr = Math.min(2, devicePixelRatio || 1);
  const first = batch[0].tile.canvas, w = Math.round(Math.min(first.clientWidth * dpr, 360) / 2) * 2, h = first.clientHeight && first.clientWidth ? Math.round((w * first.clientHeight) / first.clientWidth / 2) * 2 : Math.round(w / SHAPE / 2) * 2;
  // Tiles of one size are drawn next to each other, then copied out with a single hand-over from the GPU.
  const same = batch.filter((j) => j.tile.canvas.clientWidth === first.clientWidth && j.tile.canvas.clientHeight === first.clientHeight);
  let r;
  try { r = gpu(); } catch { return; }
  room(w * same.length, h);
  // One effect this graphics driver cannot run must not stop the others.
  const drawn = same.map((j, i) => { try { r.render({ scene: j.scene, shot: j.shot, rig: rigFor(j.scene, j.shot, w / h), t: j.t, width: w, height: h, quality: QUALITY.tile, frameTime: 1 / 24, at: [i * w, 0] }); return true; } catch (e) { console.error(e); broken.add(j.shot.id); return false; } });
  same.forEach((j, i) => {
    if (!drawn[i]) return;
    const { canvas, g } = j.tile;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.drawImage(glCanvas, i * w, glCanvas.height - h, w, h, 0, 0, w, h);
    j.tile.key = j.key; j.tile.drawn = now; canvas.dataset.ready = '';
  });
}
useScenes.subscribe((s, old) => { if (s.scenes !== old.scenes) for (const t of tiles) if (t.spec.kind === 'frame') t.key = ''; });
