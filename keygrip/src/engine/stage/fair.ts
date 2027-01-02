import { type Mesh, PointLight, type Vector3 } from 'three';
import { Bank, bottom, Crumbs, Giant, hem, Hole, Inside, moon, Moth, Needle } from './above.ts';
import { Figure } from './figure.ts';
import type { Lull } from './lull.ts';
import { BOY, CALLER, CAPTAIN, CASS, JUNO, NELL, ROOK, TEEN } from './nell.ts';
import { noise } from './poses.ts';
import { bolt } from './sky.ts';
import { basket, Candle, Doll, Glow, Goose, loaf, Meadow, Patch, PEOPLE, Stage } from './things.ts';

/** The day of the pockets: the stage on the square, everybody who came, and what was above them the whole time. */
export class Fair {
  readonly L: Lull; readonly stage = new Stage(); readonly dolls = PEOPLE.map((p, i) => new Doll(p, i + 1)); readonly boy = new Figure(BOY, 2); readonly juno = new Figure(JUNO, 5); readonly cass = new Figure(CASS, 6); readonly captain = new Figure(CAPTAIN, 7); readonly caller = new Figure(CALLER, 8); readonly teen = new Figure(TEEN, 1);
  readonly candle = new Candle(); readonly goose = new Goose(); readonly loaf = loaf(); readonly basket = basket(); readonly meadow: Meadow; readonly crumbs = new Crumbs(); readonly patch = { nell: new Patch(NELL.top, '#c8372f', 0.1, 'rubber'), teen: new Patch(TEEN.top, '#c8372f', 0.105, 'rubber'), boy: new Patch('#b9a98a', '#e0262c', 0.11), rook: new Patch('#1d2028', '#e0262c', 0.11), juno: new Patch('#f0784f', '#f6d27a', 0.1), cass: new Patch('#3a61b5', '#e9e4d6', 0.1), captain: new Patch('#2a4b61', '#c8d6da', 0.11), grandpa: new Patch('#4a6d8a', '#e6dcc4', 0.11) };
  readonly moon = moon(); readonly hem = hem(); readonly holes = [new Hole(1), new Hole(2.3), new Hole(4.1)]; readonly moth = new Moth(); readonly hand = new Giant({ skin: ROOK.skin, rings: true, sleeve: '#1d2028', kind: 'cloth', trim: '#cfd4dc' }); readonly young = new Giant({ skin: BOY.skin, sleeve: BOY.top, kind: 'knit' }); readonly hers = new Giant({ skin: TEEN.skin, sleeve: TEEN.top, kind: 'rubber' }); readonly needle = new Needle(); readonly bank = new Bank(); readonly inside = new Inside(); /** The inside of his. */ readonly lining = new Inside('#7d5a2c', '#e0262c', true); readonly floor = bottom('#7d5a2c'); readonly glows = [new Glow(), new Glow('#9fd8ff'), new Glow('#fff1c4'), new Glow()]; readonly spark = new PointLight('#ffd27a', 0, 30, 1.6);
private bolts: { m: Mesh; key: string }[] = [];
  constructor(L: Lull) {
    this.L = L; const c = L.world.content, spots: { x: number; z: number }[] = []; for (let i = 0; i < 330; i++) { const a = noise(i * 2.3) * 6.283, r = 1.1 + 8.4 * noise(i * 4.1) ** 0.7, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) < 6.4 && z > -2.6) spots.push({ x, z }); } this.meadow = new Meadow(spots); const p = this.patch; p.nell.wear(L.nell, -0.105, 0.5); p.teen.wear(this.teen, -0.105, 0.52); p.boy.wear(this.boy, 0.07, 0.56); p.rook.wear(L.hero, 0.1, 0.5); p.juno.wear(this.juno); p.cass.wear(this.cass, -0.12, 0.6); p.captain.wear(this.captain, 0.12); p.grandpa.wear(L.folks[0], 0.12);
    const all = [this.stage.root, ...this.dolls.map((d) => d.root), this.boy.root, this.juno.root, this.cass.root, this.captain.root, this.caller.root, this.teen.root, this.candle.root, this.goose.root, this.loaf, this.basket, this.meadow.root, this.crumbs.mesh, this.moon.root, this.hem, ...this.holes.map((h) => h.root), this.moth.root, this.hand.root, this.young.root, this.hers.root, this.needle.root, this.needle.thread, this.bank.mesh, this.inside.root, this.lining.root, this.floor, ...this.glows.map((g) => g.mesh), this.spark]; c.add(...all); L.extra.push(...all);
  }
  /** Lightning between two points. It takes another way twelve times a second. */
  zap(a: Vector3, b: Vector3, power: number, t: number, i = 0, wide = 0.14) { const key = `${Math.floor(t * 12)} ${a.x.toFixed(1)} ${b.y.toFixed(1)} ${i}`; let q = this.bolts[i]; if (!q || q.key !== key) { const m = bolt(Math.floor(t * 12) + i * 7 + 2, a, b, wide); if (q) { this.L.world.content.remove(q.m); q.m.geometry.dispose(); this.L.extra.splice(this.L.extra.indexOf(q.m), 1); } q = this.bolts[i] = { m, key }; this.L.world.content.add(m); this.L.extra.push(m); } q.m.visible = power > 0.01; (q.m.userData.power as { value: number }).value = power; }
}
const fairs = new WeakMap<Lull, Fair>();
export const fair = (L: Lull): Fair => { let f = fairs.get(L); if (!f) { f = new Fair(L); fairs.set(L, f); } return f; };
