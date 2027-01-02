# The whole film in one place: which world a shot plays in, what moves in it, and how it is lit.
import sys, os, json, math, time; D = os.path.dirname(os.path.abspath(__file__)) + '/'; sys.path.insert(0, D)
import bpy, numpy as np; from mathutils import Vector, Matrix, Quaternion; import kit, people, town, ruin, cloud, weather as W, moves, show; from reel import Reel; from kit import node, calc
B = lambda p: Vector((p[0], -p[2], p[1])); MOUTH = np.array((-.20, -1.02, .50)); SCALE = .82
DAY = {'street', 'umbrella', 'never', 'last', 'shut', 'hat', 'hiccup', 'tiny', 'idont', 'tag', 'tears', 'again'}; VOID = {'earth', 'jupiter', 'sun', 'galaxy', 'nothing'}; BROKEN = {'pour', 'witness', 'bend', 'waitwait', 'cling'}
SINCE = dict(pour=(1.5, 2.1), witness=(3.9, 1.2), bend=(7.4, 1.), waitwait=(11., 1.), cling=(9.5, 1.))  # how long the street has been coming apart when the shot starts
loc = lambda v: np.array((-v[0] / SCALE, -(v[1] - 2.2) / SCALE, v[2] / SCALE)); glob = lambda v: Vector((-v[0] * SCALE, 2.2 - v[1] * SCALE, v[2] * SCALE))
CARD = []
def card():
    """The graphics card, by the fastest way it knows. Never together with the processor: that would only draw more power."""
    p = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL'):
        try: p.compute_device_type = kind
        except TypeError: continue
        p.get_devices(); mine = [d for d in p.devices if d.type == kind]
        if mine:
            for d in p.devices: d.use = d.type == kind
            CARD[:] = [kind, mine[0].name]; return 'GPU'
    raise SystemExit('NO CARD: Blender found no graphics card that it can render with.')
def start(w, h, samples, device='CPU'):
    bpy.ops.wm.read_factory_settings(use_empty=True); people.made.clear(); people.HAIR.clear(); s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles; c.device = card() if device == 'GPU' else 'CPU'; c.samples = samples; c.use_denoising = True;
    if device == 'GPU' and hasattr(c, 'denoising_use_gpu'): c.denoising_use_gpu = True
    c.adaptive_threshold = .02; c.max_bounces = 6; c.diffuse_bounces = 3; c.volume_bounces = 2; c.transparent_max_bounces = 16; c.sample_clamp_indirect = 4; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = .5
    s.render.resolution_x, s.render.resolution_y = w, h; s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.render.image_settings.file_format = 'PNG'; s.render.use_motion_blur = True; s.render.motion_blur_shutter = .4; s.render.motion_blur_position = 'START'; s.frame_set(1); return s
def under(objs, scene):
    """The town was built for itself; here it finds its place in the film."""
    r = bpy.data.objects.new('town-place', None); scene.collection.objects.link(r); [setattr(o, 'parent', r) for o in objs if o.parent is None]; r.rotation_euler.z = math.pi; r.location = (0, 2.2, 0); r.scale = (SCALE,) * 3; return r
def sun(towards, power, colour, angle=.01, only=None):
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = power; l.color = colour; l.angle = angle; o = W.put(bpy.data.objects.new('sun', l)); o.rotation_euler = Vector(towards).to_track_quat('-Z', 'Y').to_euler()
    if only: k = bpy.data.collections.new('lit'); [k.objects.link(q) for q in only]; o.light_linking.receiver_collection = k
    return o
GLOW = 1.   # the bowl lights a whole street; next to a face it has to burn lower
def point(at, power, colour, size): l = bpy.data.lights.new('p', 'POINT'); l.energy = power * GLOW; l.color = colour; l.shadow_soft_size = size; o = W.put(bpy.data.objects.new('p', l)); o.location = at; return o
def bunting():
    """Little flags across the street, on strings that sag."""
    V, F, C = [], [], []; r = np.random.default_rng(4); cols = [(.62, .05, .04), (.80, .52, .06), (.05, .30, .22), (.82, .76, .62), (.06, .16, .40)]
    for y, z, q in ((1.5, 4.0, .5), (4.8, 4.5, -.7), (8.2, 4.1, .6), (12.5, 4.7, -.4), (17, 4.4, .5)):
        P = [np.array((-4.3 + 8.6 * k, y + q * (k - .5) * 2, z - 3.0 * k * (1 - k) * .55)) for k in np.linspace(0, 1, 40)]; [W_line.append((a, b)) for a, b in zip(P[:-1], P[1:])]
        for i in range(1, 38, 2): a, b = P[i], P[i + 1] * .75 + P[i] * .25; n = len(V); V += [a, b, (a + b) / 2 + (0, r.normal(0, .05), -.27)]; F.append((n, n + 1, n + 2)); C += [cols[(i // 2) % 5]] * 3
    me = bpy.data.meshes.new('flags'); me.from_pydata([tuple(v) for v in V], [], F); a = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([np.array(C), np.ones((len(C), 1))], 1).ravel()); m = kit.tinted('flag', .8); b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Transmission Weight'].default_value = 0; b.inputs['Subsurface Weight'].default_value = .3; me.materials.append(m); W.put(bpy.data.objects.new('flags', me)); A = np.array([q[0] for q in W_line]); Z = np.array([q[1] for q in W_line]); W.drops('strings', A, Z, np.full(len(A), .006), kit.glow('string', (.01, .01, .012), .1))
W_line = []
def deep(images, seed=1):
    """What the street stood on: earth, then rock, torn open around the one pillar that he still stands on."""
    r = np.random.default_rng(seed); P = np.array([(x, y, -z - .5) for z in range(1, 11) for x in range(-13, 14) for y in range(-9, 22)], float); far = np.hypot(P[:, 0] - .2, P[:, 1] + .6); crater = 2.2 + 1.35 * np.maximum(0, 8 + P[:, 2]) ** .9 + r.normal(0, .45, len(P)); P = P[(far < .75 + .10 * -P[:, 2] + r.random(len(P)) * .5) | (far > crater + 1.5)]; return kit.mesh('deep', P, 1., .014, [kit.block_material(images, .4)], np.zeros(len(P), int), tiles=np.array([kit.NAMES.index('dirt' if -z < 2.6 + r.random() else 'rock') for z in P[:, 2]]))
def pillar(images):
    """All that is left of the world: what he stands on."""
    r = np.random.default_rng(1); P, t = [], []
    for x in range(-6, 7):
        for y in range(-7, 6):
            q = math.hypot(x * .5 - .1, y * .5 + .55)
            for z in range(0, 16):
                w = 1.32 - .055 * z + .18 * math.sin(z * 1.3 + math.atan2(y, x) * 2) + r.normal(0, .08)
                if q < w: P.append((x * .5, y * .5, -.25 - z * .5)); t.append('cobble' if z < 2 else 'dirt' if z < 5 + r.random() * 2 else 'rock')
    P = np.array(P); k = kit.NAMES; loose = r.random((70, 4)); a = loose[:, 0] * 6.28; Q = np.stack([np.cos(a) * (1.3 + loose[:, 1] * 1.6), np.sin(a) * (1.3 + loose[:, 1] * 1.6) - .5, -1. - loose[:, 2] * 6], 1); return kit.mesh('pillar', np.concatenate([P, Q]), np.concatenate([np.full((len(P), 3), .5), np.repeat(.08 + .22 * loose[:, 3:4], 3, 1)]), .01, [kit.block_material(images, .35)], np.zeros(len(P) + len(Q), int), tiles=np.array([k.index(q) for q in t] + [k.index('rock')] * len(Q)))
def lighthouse(images, t, night=True):
    c = np.array((12.6, 41.)); P, T = [], []
    for z in range(-2, 11):
        R = 1.9 - .07 * z
        for x in range(-3, 4):
            for y in range(-3, 4):
                q = math.hypot(x, y)
                if R - 1.1 < q <= R + .2: P.append((c[0] + x, c[1] + y, z + .5)); T.append('wool' if z % 4 < 2 and z > 0 else 'cream')
    for x in range(-5, 6):
        for y in range(-5, 6):
            for z in range(-3, 0):
                if math.hypot(x, y) < 5.4 + z * -.6 - (z == -1) * 1.5: P.append((c[0] + x, c[1] + y, z + .3)); T.append('rock')
    for x in range(-2, 3):
        for y in range(-2, 3): P.append((c[0] + x, c[1] + y, 13.4 - .0)); T.append('roof2')
    kit.mesh('lighthouse', P, 1., .02, [kit.block_material(images, .6)], np.zeros(len(P), int), tiles=np.array([kit.NAMES.index(q) for q in T])); kit.mesh('lamp', [(c[0], c[1], 12.)], np.array([[1.8, 1.8, 1.5]]), .05, [kit.glow('lamp', (1., .80, .48), 30. if night else 1.)], [0])
    if night:
        a = t * .9 + 3.4; n = 24; L_, R1 = 70., 5.2; d = Vector((math.cos(a), math.sin(a), -.05)).normalized(); u = d.cross(Vector((0, 0, 1))).normalized(); v = u.cross(d); o = Vector((c[0], c[1], 12.)); V = [o + (u * math.cos(k * math.tau / n) + v * math.sin(k * math.tau / n)) * .5 for k in range(n)] + [o + d * L_ + (u * math.cos(k * math.tau / n) + v * math.sin(k * math.tau / n)) * R1 for k in range(n)]; F = [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)]; me = bpy.data.meshes.new('beam'); me.from_pydata([tuple(p) for p in V], [], F); me.attributes.new('far', 'FLOAT', 'POINT').data.foreach_set('value', [0.] * n + [1.] * n); me.polygons.foreach_set('use_smooth', [True] * len(F)); m = bpy.data.materials.new('beam'); m.use_nodes = True; q = m.node_tree; q.nodes.clear(); out = node(q, 'ShaderNodeOutputMaterial'); e = node(q, 'ShaderNodeEmission'); e.inputs[0].default_value = (1., .84, .58, 1); tr = node(q, 'ShaderNodeBsdfTransparent'); ad = node(q, 'ShaderNodeAddShader'); f = node(q, 'ShaderNodeAttribute', attribute_name='far'); lw = node(q, 'ShaderNodeLayerWeight'); lw.inputs[0].default_value = .5; q.links.new(calc(q, 'MULTIPLY', calc(q, 'POWER', calc(q, 'SUBTRACT', 1., lw.outputs[1], clamp=True), 2.), calc(q, 'MULTIPLY', calc(q, 'POWER', calc(q, 'SUBTRACT', 1., f.outputs['Fac'], clamp=True), 1.6), .55)), e.inputs[1]); q.links.new(e.outputs[0], ad.inputs[0]); q.links.new(tr.outputs[0], ad.inputs[1]); q.links.new(ad.outputs[0], out.inputs[0]); me.materials.append(m); b = W.put(bpy.data.objects.new('beam', me)); b.visible_shadow = False
# ---------- what hangs in the sky when the sky is gone ----------
def globe(n):
    """The outer two layers of a ball made of cubes, as directions times a radius of one."""
    g = np.arange(-n, n + 1); P = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1).reshape(-1, 3).astype(float); r = np.linalg.norm(P, axis=1); return P[(r <= n + .3) & (r > n - 1.9)] / n
def noise3(P, f, seed): T = cloud.puffs(); return cloud.look(T, P[:, 0] * f + seed, P[:, 1] * f + seed * .7, P[:, 2] * f)
def body(kind, n):
    P = globe(n); u = P / np.linalg.norm(P, axis=1)[:, None]; c = np.zeros((len(P), 3)); g = np.zeros(len(P)); r = np.random.default_rng(2)
    if kind == 'earth':
        e = noise3(u, .17, .31) * .7 + noise3(u, .42, .1) * .3; at = lambda q: np.quantile(e, q); c[:] = (.004, .060, .34); c[e > at(.48)] = (.008, .19, .50); land = e > at(.56); c[land] = (.035, .24, .025); c[land & (noise3(u, .33, .55) > .66)] = (.42, .27, .07); c[e > at(.93)] = (.16, .12, .07); c[np.abs(u[:, 2]) > .90] = (.85, .90, .95); k = noise3(u * (1, 1, 2.2), .34, .77); c[k > np.quantile(k, .86)] = (.88, .91, .95)
    elif kind == 'jupiter': q = u[:, 2] + .05 * (noise3(u * (1, 1, 2.5), .45, .2) - .6) * 2; k = np.sin(q * 17) * .5 + .5 + .3 * np.sin(q * 41); A, Z, M = np.array((.66, .40, .18)), np.array((.34, .095, .025)), np.array((.84, .70, .50)); c = np.where((k > .55)[:, None], M * .8 + A * .2, Z * np.clip(1 - k, 0, 1)[:, None] + A * np.clip(k, 0, 1)[:, None]); s = ((u[:, 0] - .35) / .26) ** 2 + ((u[:, 2] + .32) / .14) ** 2; f = u[:, 1] > 0; c[(s < 1) & f] = (.62, .06, .015); c[(s >= 1) & (s < 1.6) & f] = (.80, .70, .58)
    else: e = noise3(u, .5, .4); c = np.stack([np.full(len(P), 1.), .10 + .34 * e ** 1.5, .004 + .10 * e ** 4], 1); g = .35 + 1.5 * e ** 2.5
    return P, c * r.normal(1, .08, (len(P), 1)).clip(.75, 1.25), g, u
def along(P0, mid, end, k): return ((1 - k) ** 2)[:, None] * P0 + (2 * k * (1 - k))[:, None] * mid + (k ** 2)[:, None] * end
def devour(P, size, centre, mouth, t, seed=1, wave=1.0, turns=1.25, own=None):
    """Whatever it is made of runs down one thread into the bowl. t from 0 to 1."""
    r = np.random.default_rng(seed); R = r.random((len(P), 4)); d = P - centre; q = np.linalg.norm(d, axis=1); axis = (mouth - centre) / np.linalg.norm(mouth - centre); h = (d @ axis) / q; low = (d @ np.array((0, .30, -.954))) / q; gate = (1 - low) * .5 if own is None else own; wait = gate * .95 * wave + R[:, 0] * .10; k = np.clip((t * 1.75 - wait) / .62, 0, 1); e = k ** 1.55; side = np.cross(axis, (0, 0, 1.)); side /= np.linalg.norm(side); up = np.cross(side, axis); a = np.arctan2(d @ up, d @ side); rad = np.hypot(d @ up, d @ side); mid = mouth * .8 + centre * .2 + np.array((0, 0, 4.5)); line = along(centre + axis * (d @ axis)[:, None], mid, mouth, e); ang = a + turns * 2 * math.pi * k ** 1.3; rr = (rad * (1 - k) ** 1.7 + (1.1 * (1 - e) ** 1.1 + .02) * np.sin(math.pi * np.clip(k * 1.02, 0, 1)) ** .5 * (.45 + .9 * R[:, 1])); Q = line + (side * np.cos(ang)[:, None] + up * np.sin(ang)[:, None]) * rr[:, None]; Q = np.where((k <= 0)[:, None], P + axis * (np.clip(t * 1.75 - wait + .12, 0, .12) * size * 4)[:, None], Q); s = size * np.where(k > 0, np.clip((1 - e) * 1.15, .018 / size * 3, 1) * (.55 + .45 * R[:, 2]), 1.); return Q, np.where(k >= .995, 0, s), k, R
def spun(name, Q, s, mats, colour, k, R, two=None):
    """Cubes that tumble once they fly."""
    o = kit.mesh(name, Q, np.repeat(np.maximum(s, 1e-4)[:, None], 3, 1), .0, mats, np.zeros(len(Q), int), np.clip(colour, 0, None)); me = o.data; v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', v); n = len(Q); off = v.reshape(n, 24, 3) - Q[:, None]; ax = R[:, :3] - .5; ax /= np.linalg.norm(ax, axis=1)[:, None]; M = ruin.turn(ax, k * (3 + 9 * R[:, 3])); me.vertices.foreach_set('co', (np.einsum('nij,nkj->nki', M, off) + Q[:, None]).ravel()); me.update()
    if two: Q2, s2, k2, _ = two; M = ruin.turn(ax, k2 * (3 + 9 * R[:, 3])); W.moving(o, np.einsum('nij,nkj->nki', M, off) * (s2 / np.maximum(s, 1e-4))[:, None, None] + Q2[:, None])
    return o
def heavens(shot, t, d, mouth, step=0.):
    """Earth, Jupiter, the sun, the galaxy: behind him, and on their way in. t runs from 0 to 1."""
    mouth = np.array(mouth); W.sky_space(.9 * (1 - t * .6)); ease = lambda t: .96 * min(1., max(0., t)) ** (1.25 if shot == 'earth' else 1.1); u, u2 = ease(t), ease(t + step)
    if shot == 'galaxy':
        r = np.random.default_rng(8); n = 30000; arm = r.integers(0, 4, n); q = r.random(n) ** .62; a = arm * math.pi / 2 + 4.6 * np.log(q * 9 + 1) + r.normal(0, .17 + .25 * (1 - q), n); C = np.array((-5.6, -46., 14.5)); tilt = Matrix.Rotation(math.radians(62), 3, 'X') @ Matrix.Rotation(.5, 3, 'Y'); X = np.stack([np.cos(a) * q, np.sin(a) * q, r.normal(0, .035, n) * (1.3 - q)], 1); m = r.random(n) < .22; X[m] = r.normal(0, .11, (int(m.sum()), 3)) * (1, 1, .7); P = X @ np.array(tilt).T * 15.5 + C; warm = np.exp(-np.linalg.norm(X, axis=1) * 3.2)[:, None]; col = warm * np.array((1., .50, .16)) + (1 - warm) * np.array(((.05, .22, 1.), (.34, .06, 1.), (1., .05, .42), (.04, .62, 1.)))[((np.clip(np.linalg.norm(X, axis=1), 0, .999) * 3.1 + arm * .9 + r.normal(0, .42, n)) % 4).astype(int)]; Q, s, k, R = devour(P, .085, C, mouth, u, 3, .9, 1.6, own=np.clip(np.linalg.norm(X, axis=1), 0, 1) * .9); Q2, s2, k2, _ = devour(P, .085, C, mouth, u2, 3, .9, 1.6, own=np.clip(np.linalg.norm(X, axis=1), 0, 1) * .9); big = .5 + 1.6 * r.random(n) ** 4; s = s * big; s2 = s2 * big; heat = (.42 + 3.2 * r.random(n) ** 7)[:, None] * (1 + 1.3 * np.exp(-np.linalg.norm(X, axis=1) * 5))[:, None] * (1 + .8 * k[:, None]); spun('stars', Q, s, [kit.glow('stars', None, 1.)], col * heat * .9, k, R, (Q2, s2, k2, R)); point(Vector(mouth) + Vector((0, 0, .5)), 60, (.55, .6, 1.), .3); return
    n, C, rad = {'earth': (36, (-4.9, -40., 11.5), 11.6), 'jupiter': (40, (-6.4, -52., 15.5), 15.6), 'sun': (40, (-7.4, -60., 19.), 19.5)}[shot]; C = np.array(C); P, col, g, _ = body(shot, n); cell = rad / n; Q, s, k, R = devour(P * rad + C, cell * (.985 if shot != 'sun' else 1.), C, mouth, u); two = devour(P * rad + C, cell * (.985 if shot != 'sun' else 1.), C, mouth, u2)
    if shot == 'sun': o = spun('sun', Q, s, [kit.glow('sunny', None, 1.)], col ** np.array((1., 1.22, 2.6)) * (g * 1.5)[:, None], k, R, two); point(C + np.array((0, rad * 1.3, 0)), 90000, (1., .58, .22), rad * .5)
    else: o = spun(shot, Q, s, [kit.tinted(shot, .55, coat=.1)], col, k, R, two); sun((-.72, -.62, -.30), 7.5, (1., .95, .88)); sun((.8, .9, -.1), .5, (.35, .5, 1.))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=rad * .925 * max(.004, 1 - max(0., (t - .42) / .58) ** 1.9), location=C + (mouth - C) * max(0., (t - .62) / .38) ** 2.4 * .8); q = bpy.context.object; m, tr, bs = kit.mat('core'); bs.inputs['Base Color'].default_value = (.01, .006, .005, 1); ns = node(tr, 'ShaderNodeTexNoise', i_Scale=7., i_Detail=10., i_Roughness=.68, i_Distortion=.6); tc = node(tr, 'ShaderNodeTexCoord'); tr.links.new(tc.outputs['Generated'], ns.inputs['Vector']); rp = W.ramp(tr, ns.outputs[0], {'earth': [(.40, (.02, .0015, 0.)), (.50, (.55, .035, .004)), (.57, (1.6, .30, .03)), (.66, (4., 1.9, .5))], 'jupiter': [(.40, (.001, .002, .02)), (.50, (.02, .06, .55)), (.57, (.10, .45, 1.9)), (.66, (1.2, 2.6, 4.5))], 'sun': [(.38, (.9, .05, .002)), (.52, (2.4, .34, .02)), (.68, (8., 4., .9))]}[shot]); tr.links.new(rp, bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = {'earth': 3.2, 'jupiter': 2.6, 'sun': .8}[shot]; q.data.materials.append(m); point(Vector(mouth) + Vector((0, 0, .4)), 40, {'earth': (.4, .7, 1.), 'jupiter': (1., .7, .45), 'sun': (1., .6, .25)}[shot], .25)
# ---------- one picture ----------
def focus_on(shot, eye, hero, at, focus): return focus if shot == 'click' and focus else (at - eye).length if shot in ('hat', 'tiny', 'tag', 'umbrella') or shot in moves.AIR else max(.12, (hero + Vector((0, .12, 0)) - eye).length)
class Stage:
    """The part of a shot that stands still is built once, everything else for every picture."""
    def __init__(self, shot, w, h, samples, device='CPU'):
        self.s = start(w, h, samples, device); self.shot = shot; self.im = kit.atlas(); self.parts = None; self.day = shot in DAY; self.shutter = .18 if shot in BROKEN else .2 if shot in VOID else .25; W_line.clear()
        if shot in VOID: under([pillar(self.im)], self.s); self.fixed = set(bpy.data.objects); return
        before = set(self.s.objects)
        if shot in BROKEN: P = town.street(self.im, broken=lambda P: P[:, 1] < 13, quay=-3); self.parts = {k: ruin.Apart(o, p, 1) for k, (o, p) in P.items()}; deep(self.im)
        else: town.street(self.im, wet=.16 if shot in ('street', 'umbrella', 'never', 'last', 'again') else .9 if self.day else 1., lit=.12 if self.day and shot != 'shut' else 1., quay=-3)
        lamps = ((2.9, 2.2, 2.9, 70, 1), (-2.9, 4.5, 2.9, 90, -1), (2.9, 9, 3.0, 110, 1), (-2.9, 14, 3.0, 110, -1), (-6.5, -5.2, 2.9, 90, 0), (7.5, -5.4, 2.9, 90, 0)) if shot not in BROKEN else ((2.9, 9.5, 2.9, 110, 1), (-2.9, 12, 2.9, 130, -1), (2.9, 15, 3.0, 130, 1))
        for x, y, z, e, a in lamps:
            town.lantern((x, y, z), e * (.02 if self.day else 1), arm=a)
            if not a: kit.mesh('post', [(x, y, z / 2 - .1)], np.array([[.12, .12, z]]), .01, [kit.tinted('blackiron', .35, .8)], [0], np.full((1, 3), .03))
        if shot not in BROKEN: bunting()
        elif shot == 'witness': kit.mesh('post', [(-4.51, 10.24, 1.5)], np.array([[.10, .10, 3.4]]), .01, [kit.tinted('blackiron', .35, .8)], [0], np.full((1, 3), .03)); town.lantern((-4.51, 10.24, 3.4), 120)
        under([o for o in set(self.s.objects) - before], self.s); self.fixed = set(bpy.data.objects)
    def clear(self): [bpy.data.objects.remove(o, do_unlink=True) for o in set(bpy.data.objects) - self.fixed]; bpy.data.orphans_purge(do_recursive=True)
    def frame(self, d, t, d2=None, whole=1.):
        global GLOW; GLOW = .28 if self.shot == 'cling' else 1.
        """d: the moment from the browser, t: seconds into the shot, whole: how long the shot is."""
        self.clear(); s, shot = self.s, self.shot; self.t = t; a = d['aim']; w = d['weather']; eye, at, fov, lens, focus = B(a['eye']), B(a['at']), a['fov'], a['lens'], a.get('focus'); a2 = (d2 or d)['aim']; eye2, at2 = B(a2['eye']), B(a2['at']); mouth = glob(MOUTH) if not d.get('um') or shot not in VOID else B(np.array(d['um'][12:15]) + np.array(d['um'][4:7]) * .74); self.mouth = mouth; s.view_settings.exposure = .25; flash = d.get('flash') or 0.; hero = B([d['hero']['head'][i] for i in (12, 13, 14)]) if d.get('hero') else Vector((0, 2.2, 1.2)); um = d.get('um')
        base, base2 = (eye, at, fov, a.get('roll')), (eye2, at2, a2['fov'], a2.get('roll')); moves.NEXT or moves.chain(list(json.load(open(D + 'beats.json')))); step = 1 / 24 if d2 else 0; hero2 = B([d2['hero']['head'][i] for i in (12, 13, 14)]) if d2 and d2.get('hero') else hero
        eye, at, fov, roll, fast = moves.view(shot, t, whole, hero, base); eye2, at2, fov2, roll2, _ = moves.view(shot, t + step, whole, hero2, base2); s.render.motion_blur_shutter = max(self.shutter, .40 * fast); aimed = base[1] - base[0]; film = np.array([eye.x, eye.z, -eye.y])
        people.SHINE = .45 if self.day else 1.; W.DAY = self.day; people.bring(d, two=d2); v = aimed.normalized(); r = v.cross(Vector((0, 0, 1))).normalized(); P = lambda x, y, z: hero + r * x + Vector((0, 0, y)) - v * z; A = town.area; near = (hero - base[0]).length < 6.5 and bool(d.get('hero')); facing = near and (hero - base[0]).normalized().dot(Vector((0, -1, 0))) > .2
        if shot in VOID:
            if shot == 'nothing': W.sky_black(); A(P(-1.9, 1.3, 1.2), hero, 95, (.80, .88, 1.), .8); A(P(1.7, 1.4, -1.8), hero, 260, (.60, .55, 1.), .5); A(P(-1.6, .9, -1.9), hero, 200, (.50, .66, 1.), .4); point(Vector(mouth) + Vector((0, 0, .15)), 26, (.45, .36, 1.), .15)
            else: heavens(shot, t / whole, d, mouth, 1 / 24 / whole if d2 else 0.); c = {'earth': (.55, .75, 1.), 'jupiter': (1., .78, .55), 'sun': (1., .62, .28), 'galaxy': (.62, .62, 1.)}[shot]; A(P(-1.7, .9, 1.5), hero, 24, (.8, .88, 1.), .9); A(P(1.6, 1.7, -1.7), hero, 80, c, .35); A(P(-1.6, 1.7, -1.7), hero, 80, c, .35)
        elif self.day:
            black = shot == 'shut' and t < .5; dim = {'last': min(1., t / 1.6)}.get(shot, 0.); tears = shot == 'tears'
            if black: W.sky_black(); [setattr(o, 'hide_render', True) for o in self.fixed if o.type != 'EMPTY' and o.type != 'CAMERA']; A(P(-.6, .5, 2.2), hero, 34, (1., .92, .84), 1.2); A(P(-1.9, 1.3, 1.2), hero, 260, (.80, .88, 1.), .8); A(P(1.7, 1.4, -1.8), hero, 420, (.60, .55, 1.), .5)
            else:
                [setattr(o, 'hide_render', False) for o in self.fixed]; W.sky_day(1.15 * (1 - .82 * dim), dim); sun((.36, -.66, -.72), 7.5 * (1 - .95 * dim), (1., .82, .58), .012); s.view_settings.exposure = 1.15 - .5 * dim
                if near: A(P(-1.3, .5, 1.3), hero, 16 if facing else 5, (1., .93, .84), .9); A(P(1.5, 1.1, -1.6), hero, 26 + 60 * dim, (1., .78, .50) if dim < .5 else (.5, .68, 1.), .8)
                if eye.y < at.y: self.coast(d, t, False)
                u = w.get('drip')
                if u: W.rain(dict(u, uSize=.30), 760, eye=film); W.crowns((u['uAt'][0], 0, u['uAt'][2]), u['uBox'][0] * .45, d['T'], 1., 60)
                if w.get('rain'): W.rain(w['rain'], 7000, eye=film)
                if d.get('tiny'): cloud.being(d['tiny'], 'tiny', d['T'], power=.7, body_colour=(.97, .98, 1.), glow_colour=(.80, .90, 1.))
                town.fog(.0035, (1., .86, .68))
        else:
            broken = shot in BROKEN; sea = eye.y < at.y - 1; whirl = broken and not sea
            if shot == 'snap': sea = (at - eye).normalized().y > -.35; self.back = getattr(self, 'back', None) or Reel('open').moment(20); d = dict(d, storm=self.back['storm']); w = dict(w, wave=self.back['weather']['wave']); d['weather'] = w
            if whirl: W.sky_whirl(.85, -d['T'] * .5); s.view_settings.exposure = .45
            else: W.sky_storm(flash, .75)
            if broken: self.ruins(shot, t, eye, hero, bool(d2)); W.sky_whirl(.8, -d['T'] * .5) if shot == 'cling' else None; point(mouth + Vector((0, 0, .16)), 170, (.34, .30, 1.), .18); point(mouth + Vector((0, 0, 1.5)), 150, (.42, .40, 1.), .3); point(mouth + Vector((0, -4, 7.5)), 4600, (.50, .66, 1.), .8); point(mouth + Vector((-.3, -.6, -3.2)), 420, (.36, .30, 1.), .5); point(mouth + Vector((3.4, .2, 3.2)), 700, (1., .55, .24), .5)
            if near and not facing: A(P(-1.9, 1.5, -1.2), hero, 150, (.52, .72, 1.), .5); A(P(1.6, 1.3, -1.6), hero, 12, (1., .62, .34), .4)
            elif near: A(P(-1.5, .9, 1.9), hero, 62, (.84, .91, 1.), 1.1); A(P(1.5, 1.2, -1.9), hero, 190, (.52, .70, 1.), 1.2); A(P(-1.5, .7, -1.5), hero, 90, (1., .60, .30), .7); A(P(1.5, .1, 1.3), hero, 16, (1., .62, .34), .7)
            elif d.get('nell'): q = B([d['nell']['head'][i] for i in (12, 13, 14)]); A(q + Vector((-1.4, 1.5, .8)), q, 40, (.55, .62, 1.), .8); A(q + Vector((1.2, .9, .9)), q, 24, (1., .66, .36), .6)
            if sea: self.coast(d, t, True, flash)
            if d.get('storm') and not sea: k = np.array(d['storm']['at']); k[:12] *= .5; k[13] += .17; cloud.being(dict(d['storm'], at=k.tolist()), 'storm', d['T'], voxel=.05, power=.5)
            u = w.get('rain')
            if u and not broken: W.rain(u, 9000, eye=film, clear=((0, -2.2), 1.15, 2.05) if shot in ('snap', 'turn', 'upside', 'iknow') else None); W.crowns((eye.x, 0, -(eye.y * .4 + hero.y * .6)), 5., d['T'], 1. if u['uSpeed'] > 0 else 0., 420)
            if w.get('ring'): W.ring(w['ring']['u']['uR'] * 1.0, w['ring']['u']['uPower'])
            if flash > .02: sun((.3, -.5, -.9), 9 * flash, (.66, .80, 1.), .05)
            town.fog(.0035 if broken else .006, (.55, .60, 1.) if broken else (.62, .74, 1.))
        show.bring(shot, t, step, hero)
        cam = bpy.data.cameras.new('cam'); co = W.put(bpy.data.objects.new('cam', cam)); s.camera = co; cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24; put = lambda e, g, roll: Matrix.Translation(e) @ ((g - e).to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), -(roll or 0))).to_matrix().to_4x4(); W.drive(co, put(eye, at, roll), put(eye2, at2, roll2)); cam.lens = 12 / math.tan(math.radians(fov) / 2)
        if abs(fov2 - fov) > .02:
            for f, q in ((1, fov), (2, fov2)): cam.lens = 12 / math.tan(math.radians(q) / 2); cam.keyframe_insert('lens', frame=f)
            W.straight(cam)
        cam.clip_end = 900; cam.clip_start = .03
        if lens: cam.dof.use_dof = True; cam.dof.focus_distance = focus_on(shot, eye, hero, at, focus); cam.dof.aperture_fstop = max(.8, cam.lens / 1000 / (2 * lens)) * (1.5 if shot in ('hat', 'tiny', 'tag', 'umbrella', 'click') else 2.3)
    def coast(self, d, t, night, flash=0.):
        w = d['weather']; T = d['T']; u = w.get('wave'); W.sea(T, 1. if night else .35, 1. if night else .2); lighthouse(self.im, T, night and self.shot != 'bend')
        if self.shot == 'bend': W.rope(T, self.mouth, tail=.34 * max(0, self.t - .3))
        elif u and u['uRise'] > .02:
            o = W.wave(u, T)
            if self.shot == 'wave': sun((.25, .84, -.45), 5.5, (.46, .84, 1.), .03, [o]); sun((-.55, -.60, -.30), 3., (.60, .82, 1.), .03, [o]); self.s.view_settings.exposure = .75; h = B([d['hero']['head'][i] for i in (12, 13, 14)]); A = town.area; A(h + Vector((1.6, 2.2, 1.6)), h, 420, (.55, .80, 1.), .7); A(h + Vector((-1.8, 1.6, 1.2)), h, 260, (.55, .80, 1.), .7); point(Vector((0, 6.2, .9)), 260, (.50, .78, 1.), .6)
        if not night: return
        if d.get('storm'):
            o = cloud.being(d['storm'], 'storm', T, voxel=.05, flash=flash, power=1.); k = d['storm']; only = [o]; sun((.35, -.62, -.60), 4.5, (.70, .83, 1.), .02, only); sun((.85, .40, -.35), 2.3, (.52, .74, 1.), .05, only); sun((-.5, .6, .35), .5, (.25, .9, 1.), .2, only); c = B(k['at'][12:15]); m = k['u']['uInner'] * (1 + k['u']['uMouth'] * 2); point(c + Vector((0, -9, -5)), 2600 * m, (.35, .80, 1.), 2.)
        sun((.25, -.80, -.38), .55, (.60, .76, 1.), .03)
        if flash > .12: W.bolt(int(T * 3), (-7 + (T * 7) % 13, 30 + (T * 3) % 7, -52), (-9 + (T * 5) % 17, 0, -50), min(1.5, flash * 2), .09)
    def ruins(self, shot, t, eye, hero, blur=False):
        q = SINCE[shot][0] + SINCE[shot][1] * t; m = MOUTH
        for k, o in self.parts.items(): far = np.hypot(o.P[:, 0] - .2, o.P[:, 1] + .6); hold = (far < 1.15) * (o.P[:, 2] < 0) * 99. + (k != 'town') * .15; hold = hold + ((np.hypot(o.P[:, 0] + 4.5, o.P[:, 1] - 10.3) < 3.) * 99. if shot == 'witness' else 0.); o.o.shape_key_clear(); go = lambda q: o.drain(q, m, thin={'bend': .62, 'waitwait': .86, 'cling': .7}.get(shot, 0.), hold=hold, eye=loc(eye), mark=loc(hero if shot != 'witness' else eye + Vector((1.2, -2., 0)))); V2 = (go(q + SINCE[shot][1] / 24), co_of(o.o))[1] if blur else None; go(q); blur and W.moving(o.o, V2)
        n = {'cling': 500, 'waitwait': 900, 'bend': 1100, 'witness': 2000}.get(shot, 3400); P, z = ruin.ribbons(m, q, n); Z, _ = ruin.ribbons(m, q - .034, n); ok = np.linalg.norm(P - Z, axis=1) < 1.2; G, H = [np.stack([-X[:, 0] * SCALE, 2.2 - X[:, 1] * SCALE, X[:, 2] * SCALE], 1)[ok] for X in (P, Z)]; W.drops('ribbons', G, H, z[ok] * .15, town.water())
def co_of(o): v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); return v
if __name__ == '__main__':
    # env/bin/python stage.py <w> <h> <samples> <out folder> <shot@second> ...
    w, h, n, out = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]; os.makedirs(D + out, exist_ok=True); beats = json.load(open(D + 'beats.json'))
    for a in sys.argv[5:]:
        shot, t = a.split('@'); d = json.load(open(f'{D}m/m-{shot}.json')); t0 = time.time(); S = Stage(shot, w, h, n); two = f'{D}m/b-{shot}.json'; S.frame(d, float(t), json.load(open(two)) if os.path.exists(two) and '-' not in out else None, whole=beats[shot] * 60 / 115.83); t1 = time.time(); S.s.render.filepath = f'{D}{out}/{shot}.png'; bpy.ops.render.render(write_still=True); print('DONE', shot, 'build', round(t1 - t0, 1), 'render', round(time.time() - t1, 1), flush=True)
