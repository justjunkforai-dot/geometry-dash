import { Color, Group, Mesh, Vector3 } from 'three';
import { CloudBeing } from '../src/engine/stage/cloud.ts';
import { Figure } from '../src/engine/stage/figure.ts';
import { NELL } from '../src/engine/stage/nell.ts';
import { poseOf } from '../src/engine/stage/poses.ts';
import { Rain, Sea, Splashes, Wave } from '../src/engine/stage/sky.ts';
import { LampLights, town } from '../src/engine/stage/town.ts';
import { Umbrella } from '../src/engine/stage/umbrella.ts';
import { AFTER, STORM, World, blend } from '../src/engine/stage/world.ts';
const canvas = document.querySelector('canvas')!, w = new World(canvas), T = town(), sea = new Sea(), wave = new Wave(), rain = new Rain(), splash = new Splashes(), lights = new LampLights(4), nell = new Figure(NELL, 1), storm = new CloudBeing(), um = new Umbrella(); void Group; void Mesh;
w.content.add(T.root, sea.mesh, wave.mesh, rain.mesh, splash.mesh, lights.root, nell.root, storm.mesh, um.root); w.flat.push(T.ground, sea.mesh, wave.mesh);
interface Job { w: number; h: number; n: number; eye: number[]; at: number[]; fov: number; lens: number; focus?: number; act?: string; t: number; clear?: number; yaw?: number; up?: number; reach?: number; storm?: { at: number[]; k: number; ry?: number; u?: Record<string, number>; c?: Record<string, string> }; flash?: number; wave?: number; rain?: number; um?: number; umAt?: number[]; umRx?: number; feel?: object; nell?: number[]; lights?: [number, number, number, string, number][] }
const api = window as unknown as Record<string, unknown>;
api.show = (o: Job) => {
  const t0 = performance.now(), mood = blend(STORM, AFTER, o.clear ?? 0), at = new Vector3(...o.at), eye = new Vector3(...o.eye); storm.mesh.visible = !!o.storm; if (o.storm) { storm.mesh.position.set(...(o.storm.at as [number, number, number])); storm.mesh.scale.setScalar(o.storm.k); storm.mesh.rotation.y = o.storm.ry ?? 0; storm.set(o.storm.u ?? {}); for (const k in o.storm.c ?? {}) (storm.u[k].value as Color).set(o.storm.c![k]); } wave.mesh.visible = !!o.wave; wave.u.uRise.value = o.wave ?? 0; rain.mesh.visible = splash.mesh.visible = (o.rain ?? 1) > 0; T.glow(mood.lamps); sea.u.uRough.value = mood.clear > 0.5 ? 0.25 : 1; sea.u.uFoam.value = mood.clear > 0.5 ? 0.35 : 1; um.root.visible = o.um !== undefined; um.open(o.um ?? 0); um.root.position.set(...((o.umAt ?? [0.3, 0.6, 0.3]) as [number, number, number])); um.root.rotation.x = o.umRx ?? 0; nell.root.position.set(...((o.nell ?? [0, 0, 0]) as [number, number, number]));
  w.render(o.t, (t) => { T.move(t, 0.6, 1); nell.pose(poseOf(o.act ?? 'stand', t, 4, 1), t, 0.4); nell.feel(o.feel ?? {}, t); nell.root.rotation.y = o.yaw ?? 0; rain.u.uFall.value = t * 9; rain.u.uAt.value.copy(at.clone().lerp(eye, 0.5)); splash.u.uClock.value = t; splash.u.uAt.value.copy(at); lights.place(T.lamps, at, mood.lamps); rain.u.uLampK.value = mood.lamps; T.lamps.slice().sort((a, b) => a.distanceTo(at) - b.distanceTo(at)).slice(0, 3).forEach((l, i) => rain.u.uLamp.value[i].copy(l)); return { aim: { eye, at, fov: o.fov, lens: o.lens, focus: o.focus, up: o.up }, mood, reach: o.reach ?? 6, flash: o.flash ?? 0, lights: o.lights?.map((l) => ({ at: new Vector3(l[0], l[1], l[2]), colour: l[3], power: l[4] })) }; }, { w: o.w, h: o.h, samples: o.n, fps: 24 });
  const px = new Uint8Array(4); w.r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px); return [Math.round(performance.now() - t0), w.r.info.render.calls, w.r.info.render.triangles];
};
api.world = w; api.ready = true;
