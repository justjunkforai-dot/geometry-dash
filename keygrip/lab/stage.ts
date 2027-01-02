import { BackSide, Color, DirectionalLight, Group, Mesh, NoToneMapping, PCFShadowMap, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer } from 'three';
import { G, weather } from '../src/engine/stage/air.ts';
import { CloudBeing } from '../src/engine/stage/cloud.ts';
import { Figure } from '../src/engine/stage/figure.ts';
import { Lens, GRADE, halton } from '../src/engine/stage/lens.ts';
import { NELL, FOLKS } from '../src/engine/stage/nell.ts';
import { poseOf } from '../src/engine/stage/poses.ts';
import { stuff } from '../src/engine/stage/shape.ts';
const canvas = document.querySelector('canvas')!, r = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true }); r.toneMapping = NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
const scene = new Scene(), sky = new Mesh(new SphereGeometry(400, 32, 16), new ShaderMaterial({ side: BackSide, depthWrite: false, vertexShader: 'varying vec3 v; void main(){ v=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 v; void main(){ vec3 c=mix(vec3(.10,.14,.18),vec3(.2,.27,.34),smoothstep(-.1,.7,v.y)); gl_FragColor=vec4(c,1.); }' })); scene.add(sky);
scene.environment = new PMREMGenerator(r).fromScene(scene, 0.02).texture; G.uAmb.value = 0.5;
const sun = new DirectionalLight(0xbcd8ff, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = sc.bottom = -3; sc.right = sc.top = 3; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; scene.add(sun, sun.target);
const roof = new DirectionalLight(0x8fb2d6, 1.5); roof.castShadow = true; roof.shadow.mapSize.set(1024, 1024); const rc = roof.shadow.camera; rc.left = rc.bottom = -3; rc.right = rc.top = 3; roof.shadow.bias = -0.0006; roof.shadow.normalBias = 0.02; scene.add(roof, roof.target);
const floor = new Mesh(new PlaneGeometry(80, 80), weather(stuff('#6c7078', 'stone').clone(), { ground: true })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; const uv = floor.geometry.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 80, uv.getY(i) * 80); scene.add(floor);
const nell = new Figure(NELL, 1), folk = FOLKS.map((b, i) => new Figure(b, i + 2)); scene.add(nell.root); folk.forEach((f, i) => { f.root.position.set((i - 2) * 1.05, 0, -1.6); scene.add(f.root); });
const storm = new CloudBeing(); scene.add(storm.mesh); storm.mesh.visible = false; void Group; void Color;
const lens = new Lens(r), dir = new Vector3(-0.5, 0.75, 0.45).normalize();
interface Job { w: number; h: number; n: number; eye: number[]; at: number[]; fov: number; lens: number; act?: string; t: number; folk?: boolean; feel?: object; yaw?: number; up?: number; storm?: { at: number[]; k: number; ry?: number; u?: Record<string, number> }; flash?: number; nell?: boolean; grade?: object; cloudN?: number }
const api = window as unknown as Record<string, unknown>;
api.show = (o: Job) => {
  canvas.width = o.w; canvas.height = o.h; r.setSize(o.w, o.h, false); folk.forEach((f) => { f.root.visible = !!o.folk; }); nell.root.visible = o.nell !== false; storm.mesh.visible = !!o.storm; if (o.storm) { storm.mesh.position.set(...(o.storm.at as [number, number, number])); storm.mesh.scale.setScalar(o.storm.k); storm.mesh.rotation.y = o.storm.ry ?? 0; storm.set(o.storm.u ?? {}); } G.uFlash.value = o.flash ?? 0;
  const t0 = performance.now(); lens.render(scene, (t, i, n) => {
    const a = Math.PI * 2 * halton(i + 1, 2), q = Math.sqrt(halton(i + 1, 3)) * 0.05, s = dir.clone().add(new Vector3(Math.cos(a) * q, 0, Math.sin(a) * q)).normalize(); sun.position.copy(s).multiplyScalar(6); G.uSun.value.copy(dir); G.uSunCol.value.copy(sun.color).multiplyScalar(0.35 * sun.intensity);
    const b = Math.PI * 2 * halton(i + 1, 5), e = Math.sqrt(n > 1 ? halton(i + 1, 7) : 0.1); roof.position.set(Math.cos(b) * e, Math.sqrt(1 - e * e) + 0.05, Math.sin(b) * e).multiplyScalar(6);
    nell.pose(poseOf(o.act ?? 'stand', t, 4, 1), t); nell.feel(o.feel ?? {}, t); nell.root.rotation.y = o.yaw ?? 0; folk.forEach((f, k) => { f.pose(poseOf(['stand', 'talk', 'point', 'cheer', 'kneel'][k], t, 4, k), t); f.feel({ open: 1, smile: 0.4 }, t); });
    return { eye: new Vector3(...o.eye), at: new Vector3(...o.at), fov: o.fov, lens: o.lens, up: o.up };
  }, { time: o.t, shutter: 1 / 48, samples: o.n, w: o.w, h: o.h, grade: { ...GRADE, exposure: 1.5, ...o.grade }, before: () => lens.reflect(scene, [floor]) }); const px = new Uint8Array(4); r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px); return [Math.round(performance.now() - t0), r.info.render.calls, r.info.render.triangles];
};
api.ready = true;
