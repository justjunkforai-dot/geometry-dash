# Rain that can fall, hang and be pulled; the sea, the wave that parts, lightning, dust, and skies for day, storm and the end of everything.
import bpy, numpy as np, math; from mathutils import Vector, Matrix; import kit, cloud; from kit import node, calc
B3 = lambda P: np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)  # the browser has y up, Blender has z up
ease = lambda t: (lambda k: k * k * (3 - 2 * k))(np.clip(t, 0, 1))
def put(o): bpy.context.scene.collection.objects.link(o); return o
def raw(name, V, F, mat, smooth=True, attrs=None, sizes=None):
    """A mesh from arrays. F: (n,3) or (n,4)."""
    F = np.asarray(F, np.int32); me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set('co', np.asarray(V, np.float32).ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, F.shape[1], dtype=np.int32)); me.polygons.foreach_set('use_smooth', np.full(len(F), smooth))
    for k, a in (attrs or {}).items(): me.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(a, np.float32).ravel())
    me.materials.append(mat); me.update(); return put(bpy.data.objects.new(name, me))
def moving(o, V1, V0=None):
    """The same mesh a moment later, so that the open shutter smears it."""
    if V0 is not None: o.data.vertices.foreach_set('co', np.asarray(V0, np.float32).ravel())
    o.shape_key_add(name='a'); k = o.shape_key_add(name='b'); k.data.foreach_set('co', np.asarray(V1, np.float32).ravel()); k.value = 0; k.keyframe_insert('value', frame=1); k.value = 1; k.keyframe_insert('value', frame=2); straight(o.data.shape_keys); return o
def drive(o, M1, M2):
    """From one place to the next while the shutter is open."""
    o.rotation_mode = 'QUATERNION'; a, b = M1.decompose(), M2.decompose(); o.location, o.rotation_quaternion, o.scale = a
    if (a[0] - b[0]).length < 2e-4 and abs(a[1].dot(b[1])) > .9999995 and (a[2] - b[2]).length < 1e-4: return o
    q = b[1] if a[1].dot(b[1]) >= 0 else -b[1]
    for f, v in ((1, a), (2, (b[0], q, b[2]))):
        for n, x in zip(('location', 'rotation_quaternion', 'scale'), v): setattr(o, n, x); o.keyframe_insert(n, frame=f)
    straight(o); o.location, o.rotation_quaternion, o.scale = a; return o
def straight(owner):
    """Keys run in a straight line: one frame is too short for a curve."""
    a = owner.animation_data.action
    for layer in a.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for c in bag.fcurves:
                    for p in c.keyframe_points: p.interpolation = 'LINEAR'
S8 = None
def drops(name, A, Z, r, mat):
    """Streaks from A to Z, round beads where the two are the same."""
    n = len(A); ax = Z - A; ln = np.linalg.norm(ax, axis=1); d = np.where(ln[:, None] > 1e-4, ax / np.maximum(ln, 1e-6)[:, None], np.array([0, 0, 1.])); u = np.cross(d, np.array([.31, .95, .1])); u /= np.linalg.norm(u, axis=1)[:, None]; v = np.cross(d, u); rows = [(-1., .0), (-.72, .7), (0, 1.), (.72, .7), (1., .0)]; seg = 6; V = []
    mid = (A + Z) / 2
    for h, w in rows:
        for s in range(seg): a = 2 * math.pi * s / seg; V.append(mid + d * (h * (ln * .5 + r))[:, None] + (u * math.cos(a) + v * math.sin(a)) * (w * r)[:, None])
    V = np.stack(V, 1).reshape(-1, 3); F = [(k * seg + s, k * seg + (s + 1) % seg, (k + 1) * seg + (s + 1) % seg, (k + 1) * seg + s) for k in range(len(rows) - 1) for s in range(seg)]; F = (np.array(F)[None] + (np.arange(n) * seg * len(rows))[:, None, None]).reshape(-1, 4); return raw(name, V, F, mat)
DAY = False
def water(glass=False):
    name = 'bead' if glass else 'streak'; m = bpy.data.materials.get(name)
    if m: return m
    m, t, b = kit.mat(name); b.inputs['Base Color'].default_value = (.92, .97, 1, 1); b.inputs['Roughness'].default_value = .02; b.inputs['IOR'].default_value = 1.33
    if glass: b.inputs['Transmission Weight'].default_value = 1.; b.inputs['Emission Color'].default_value = (.5, .7, 1, 1); b.inputs['Emission Strength'].default_value = .06
    else: b.inputs['Alpha'].default_value = .62 if DAY else .42; b.inputs['Transmission Weight'].default_value = 1. if DAY else 0.; b.inputs['Emission Color'].default_value = (.55, .74, 1, 1); b.inputs['Emission Strength'].default_value = .10
    return m
def rain(u, n=9000, seed=5, clear=None, eye=None, day=False):
    """The same clock and pull as in the browser, as real drops."""
    r = np.random.default_rng(seed); R = r.random((n, 4)); R = R[R[:, 3] <= u['uAmount']]; b = np.array(u['uBox']); at0 = np.array(u['uAt']); S = np.array(u['uSlant']); to = np.array(u['uTo']); suck = u['uSuck']
    def at(f):
        if u['uOnly'] > .5: c = (R[:, [0, 2]] - .5) * 2; q = np.hypot(*c.T); c = c * (b[0] * .5 * np.sqrt(q) / np.maximum(q, .001) * .9)[:, None]; return at0 + np.stack([c[:, 0], np.mod(R[:, 1] * b[1] - f * (.9 + .2 * R[:, 3]), b[1]), c[:, 1]], 1)
        p = R[:, :3] * b; p = p + S * (p[:, 1:2] - b[1]); k = f * (.85 + .3 * R[:, 3]); p[:, 1] -= k; p[:, 0] += S[0] * k; p[:, 2] += S[2] * k; return np.mod(p - at0 + b * .5, b) + at0 - b * .5
    def drawn(p):
        if suck <= 0: return p, np.zeros(len(p))
        d = p - to; l = np.linalg.norm(d, axis=1); k = np.clip(suck * 1.6 - l * .055 - R[:, 3] * .35, 0, 1) ** 2; a = k * 3.5; c, s = np.cos(a), np.sin(a); d = np.stack([c * d[:, 0] + s * d[:, 2], d[:, 1], -s * d[:, 0] + c * d[:, 2]], 1) * (1 - k)[:, None]; d[:, 1] += np.sin(k * 3.1416) * .16 * l; return to + d, k
    f = u['uFall']; P, k = drawn(at(f)); Z, _ = drawn(at(f - max(u['uSpeed'], 0) * .026))
    if suck > 0: w = to - P; Z = P - w / (np.linalg.norm(w, axis=1)[:, None] + 1e-4) * .25 * min(suck * 2, 1) * (k > .002)[:, None]
    ln = np.linalg.norm(P - Z, axis=1); ok = (ln < 2) & (P[:, 1] > .01) & (k < .93)
    if clear is not None: c, rad, top = clear; ok &= ~((np.hypot(P[:, 0] - c[0], P[:, 2] - c[1]) < rad) & (P[:, 1] < top))
    still = np.clip((.12 - ln) / .12, 0, 1); rr = (.0026 + .0034 * R[:, 3]) * u['uSize'] * (1 + still * 2.2); glass = still > .5
    if eye is not None: E = np.array(eye); ax = Z - P; h = np.clip(((E - P) * ax).sum(1) / np.maximum((ax ** 2).sum(1), 1e-9), 0, 1); far = np.linalg.norm(P + ax * h[:, None] - E, axis=1); ok &= (far > .5) & (rr < far * (.0022 if DAY else .0042))
    for g in (False, True):
        q = ok & (glass == g)
        if q.any(): drops('beads' if g else 'streaks', B3(P[q]), B3(Z[q]), rr[q], water(g))
def crowns(at, reach, clock, amount, n=420, seed=9):
    """Little crowns where drops hit the stones."""
    r = np.random.default_rng(seed); R = r.random((n, 4)); R = R[R[:, 3] <= amount]; k = clock * (2.6 + R[:, 3] * 1.5) + R[:, 2] * 19; N = np.floor(k); a = k - N; h = lambda x: np.mod(np.sin(x * 91.345) * 47453.5, 1); x = at[0] + (h(N + R[:, 0] * 131) - .5) * 2 * reach; z = at[2] + (h(N * 1.7 + R[:, 1] * 217) - .5) * 2 * reach; s = (.018 + .03 * R[:, 3]) * (.5 + a); P, q = [], []
    for i in range(6): an = i * math.pi / 3 + R[:, 0] * 6; P.append(np.stack([x + np.cos(an) * s * (.3 + .9 * a), np.sin(a * math.pi) * s * 1.1 + .004, z + np.sin(an) * s * (.3 + .9 * a)], 1)); q.append(.0016 + .0022 * (1 - a))
    P = B3(np.concatenate(P)); drops('crowns', P, P, np.concatenate(q), water(False))
def sea_material():
    m = bpy.data.materials.get('sea')
    if m: return m
    m, t, b = kit.mat('sea'); L = t.links.new; b.inputs['Base Color'].default_value = (.006, .035, .05, 1); b.inputs['Roughness'].default_value = .07; b.inputs['IOR'].default_value = 1.33; g = node(t, 'ShaderNodeNewGeometry'); n = node(t, 'ShaderNodeTexNoise', i_Scale=1.1, i_Detail=9., i_Roughness=.62); L(g.outputs['Position'], n.inputs['Vector']); q = node(t, 'ShaderNodeBump', i_Distance=.16, i_Strength=.75); L(n.outputs[0], q.inputs['Height']); L(q.outputs[0], b.inputs['Normal'])
    a = node(t, 'ShaderNodeAttribute', attribute_name='foam'); f = node(t, 'ShaderNodeTexNoise', i_Scale=2.6, i_Detail=10., i_Roughness=.7); L(g.outputs['Position'], f.inputs['Vector']); k = calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', calc(t, 'ADD', a.outputs['Fac'], calc(t, 'MULTIPLY', f.outputs[0], .9)), .92), 4.5, clamp=True); mx = node(t, 'ShaderNodeMix', data_type='RGBA'); L(k, mx.inputs[0]); tn = node(t, 'ShaderNodeAttribute', attribute_name='thin'); th = node(t, 'ShaderNodeMix', data_type='RGBA'); L(tn.outputs['Fac'], th.inputs[0]); th.inputs[6].default_value = (.006, .035, .05, 1); th.inputs[7].default_value = (.03, .30, .30, 1); L(th.outputs[2], mx.inputs[6]); mx.inputs[7].default_value = (.80, .87, .90, 1); L(mx.outputs[2], b.inputs['Base Color']); L(calc(t, 'ADD', .07, calc(t, 'MULTIPLY', k, .6)), b.inputs['Roughness']); L(mx.outputs[2], b.inputs['Emission Color']); L(calc(t, 'ADD', calc(t, 'MULTIPLY', tn.outputs['Fac'], .16), calc(t, 'MULTIPLY', k, .025)), b.inputs['Emission Strength']); return m
def grid(n, m): i = np.arange((n - 1) * m).reshape(n - 1, m)[:, :-1].ravel(); return np.stack([i, i + m, i + m + 1, i + 1], 1)
def sea(t, rough=1., foam=1., edge=8.9, hole=None):
    n, m = 190, 170; kx = np.linspace(-1, 1, n); k = np.linspace(0, 1, m); K, X = np.meshgrid(k, kx); y = edge + K ** 2.2 * 190; x = X * (16 + 150 * K ** 1.3); h = (np.sin(x * .21 + y * .33 + t * 1.1) * .55 + np.sin(-x * .31 + y * .27 + t * 1.35 + 1) * .34 + np.sin(x * .62 + y * .48 + t * 1.9 + 2) * .17 + np.sin(-x * .85 + y * .9 + t * 2.6) * .09) * rough; z = -1.25 + h * np.clip((y - edge) / 2, .25, 1); f = np.clip(.18 + h * .24 * foam, 0, 1)
    if hole is not None: z = z - hole * 40 / (1 + ((y - edge) / 14) ** 2)
    return raw('sea', np.stack([x, y, z], -1).reshape(-1, 3), grid(n, m), sea_material(), attrs=dict(foam=f, thin=np.clip(h * .5, 0, 1)))
def wave(u, t):
    """One wave as high as the clock tower, by the same formula as in the browser."""
    T = cloud.puffs(); n, m = 300, 130; q = np.stack(np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, m), indexing='ij'), -1); qx, v = q[..., 0], q[..., 1]; rise, curl, suck = u['uRise'], u['uCurl'], u['uSuck']; x = (qx - .5) * 90; edge = np.exp(-(np.abs(qx - .5) * 2.1) ** 4); H = rise * (17.5 + 1.6 * np.sin(qx * 9 + t * .6) + .9 * np.sin(qx * 23 - t)) * (.35 + .65 * edge); a = v * (1.9 + 1.15 * curl); y = H * (1 - np.cos(np.minimum(a, 3.14159) * .92)) * .5 * (1 + .06 * curl); z = -H * .42 * (1 - v) ** 2 * 1.6 + H * curl * (v ** 3.2 * .62); y -= curl * H * .16 * ease((v - .86) / .14); nx = cloud.look(T, x * .011, v * .3 - t * .05, np.full_like(x, t * .01)) - .6; nf = cloud.look(T, x * .04, v * 1.1 - t * .16, np.full_like(x, .3)) - .6; y += nx * H * .12 * ease(v / .3) + nf * H * .035; z += nx * H * .13 + nf * H * .05; P = np.stack([x + nx * 1.3, y - 1.3, z - 16], -1)
    if suck > 0: to = np.array(u['uTo']) + (0, -1.3, 0); d = P - to; r = np.linalg.norm(d, axis=-1); k = ease(suck * 1.9 - (r - 10) / 46); an = k * 2.4; c, s = np.cos(an), np.sin(an); d = np.stack([c * d[..., 0] + s * d[..., 2], d[..., 1], -s * d[..., 0] + c * d[..., 2]], -1) * (1 - k)[..., None]; d[..., 1] += np.sin(k * 3.1416) * r * .22; P = to + d
    f = np.clip((v - .78) * 3.2, 0, 1) + np.clip(nf * 1.6, 0, .5) + np.clip(.14 - v, 0, 1) * 3; return raw('wave', B3(P.reshape(-1, 3)), grid(n, m)[:, ::-1], sea_material(), attrs=dict(foam=f, thin=v ** 2.4))
def parted(t, k=1., high=6.5, gap=1.35):
    """The same wave after it met him: two walls that rush past on both sides. k: how far they are up."""
    T = cloud.puffs()
    for s in (-1, 1):
        n, m = 220, 70; Y, v = np.meshgrid(np.linspace(11, -19, n), np.linspace(0, 1, m), indexing='ij'); dist = np.abs(Y - 2.2); g = gap + .9 * np.exp(-((Y - 2.9) / 1.5) ** 2) * 0 + np.clip((2.2 - Y) * .035, 0, .7) - np.clip(Y - 3.6, 0, 1.2) * 1.05; g = np.maximum(g, .02); H = high * k * (.75 + .25 * np.cos((Y - 2) * .16)) * (1 - .4 * ease((Y - 3.5) / 7)); n1 = cloud.look(T, Y * .05 + t * .75, v * .55 - t * .22, np.full_like(Y, .2 * s)) - .6; n2 = cloud.look(T, Y * .2 + t * 2.2, v * 1.7 - t * .5, np.full_like(Y, .5 + .2 * s)) - .6; out = g + .25 * v + 1.9 * v ** 3 + n1 * 1.1 * (.25 + v) + n2 * .28; z = H * np.sin(np.minimum(v * 1.75, 1.75)) + n1 * 1.3 * v + n2 * .3 - .1; f = np.clip((v - .66) * 2.6, 0, 1) + np.clip(.10 - v, 0, 1) * 5 + np.clip(n2 * 1.7, 0, .6); F = grid(n, m); raw('wall', np.stack([s * out, Y, z], -1).reshape(-1, 3), F if s > 0 else F[:, ::-1], sea_material(), attrs=dict(foam=f, thin=v ** 2))
    r = np.random.default_rng(int(t * 24)); m = 2600; s = r.choice([-1, 1], m); Y = r.uniform(7, -12, m); q = r.random(m); P = np.stack([s * (gap + .2 + 2.2 * q + r.normal(0, .25, m)), Y, high * k * (.8 + .35 * r.random(m)) * (.5 + .5 * q)], 1); Z = P + np.stack([-s * .02, .12 + .2 * r.random(m), .05 * r.random(m)], 1); drops('spray', P, Z, .004 + .012 * r.random(m) ** 3, water(False))
def rope(t, end, power=1., tail=0., start=(-3., 46., 0.), high=17., wide=8.):
    """The sea on its way to him: one rope of water, as thick as a house out there, as thin as a finger in the bowl. tail: how much of it is already gone."""
    T = cloud.puffs(); n, m = 230, 120; k = np.linspace(tail, 1, n); P0, E = np.array(start, float), np.array(end, float); M = E * .68 + P0 * .32; M[2] = high; C = ((1 - k) ** 2)[:, None] * P0 + (2 * k * (1 - k))[:, None] * M + (k ** 2)[:, None] * E; q = 1 - k; C[:, 0] += np.sin(k * 9 - t * 3) * q * 1.6; D = np.gradient(C, axis=0); D /= np.linalg.norm(D, axis=1)[:, None]; S = np.cross(D, (0, 0, 1.)); S /= np.linalg.norm(S, axis=1)[:, None]; U = np.cross(S, D); a = np.linspace(0, 2 * math.pi, m); K, A = np.meshgrid(k, a, indexing='ij'); tw = A * 5 + 15 * K ** .7 - t * 10; R = wide * (1 - K) ** 1.5 + .05; R = R * ease((K - tail) / .06 + .15); v = K * 2.2 - t * .55; n1 = cloud.look(T, np.cos(A + K * 5) * .32, np.sin(A + K * 5) * .32, v * .5) - .6; n2 = cloud.look(T, np.cos(A + K * 7) * 1.1, np.sin(A + K * 7) * 1.1, v * 1.8) - .6; R = R * (1 + .15 * np.abs(np.sin(tw * .5)) ** .7 + n1 * .55 + n2 * .16); V = C[:, None] + S[:, None] * (np.cos(A) * R)[..., None] + U[:, None] * (np.sin(A) * R)[..., None]; f = np.clip(np.abs(np.sin(tw * .5)) * .55 + n1 * 1.1 + n2 * 1.3 - .12, 0, 1); raw('rope', V.reshape(-1, 3), grid(n, m), sea_material(), attrs=dict(foam=f, thin=.5 + .5 * np.clip(n1 * 2, -1, 1)))
    r = np.random.default_rng(int(t * 24)); c = 3600; i = (r.random(c) ** .8 * (n - 1)).astype(int); b = r.uniform(0, 6.28, c); d = (wide * (1 - k[i]) ** 1.5 + .05) * (1.1 + .5 * r.random(c) ** 2); P = C[i] + S[i] * (np.cos(b) * d)[:, None] + U[i] * (np.sin(b) * d)[:, None]; Z = P + D[i] * (.05 + .5 * (1 - k[i]))[:, None]; drops('spray', P, Z, .006 + .03 * (1 - k[i]) * r.random(c) ** 2, water(False))
def bolt(seed, A, Z, power, width=.05):
    r = np.random.default_rng(seed); P, Q, W = [], [], []
    def run(a, b, w, deep):
        n = max(6, int(np.linalg.norm(b - a) * .9)); pts = [a]
        for i in range(1, n + 1):
            p = a + (b - a) * i / n + (r.normal(0, 1, 3) * (1, .6, 1) * np.linalg.norm(b - a) * .022 if i < n else 0); pts.append(p)
            if deep and r.random() > .78 and i < n - 1: e = p + (b - p) * r.uniform(.2, .5) + r.normal(0, 1, 3) * np.linalg.norm(b - a) * .10; run(p, e, w * .42, deep - 1)
        for i in range(n): P.append(pts[i]); Q.append(pts[i + 1]); W.append(w * (1 - .5 * i / n))
    run(np.array(A, float), np.array(Z, float), width, 2); m = bpy.data.materials.get('bolt') or kit.mat('bolt')[0]; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Emission Color'].default_value = (.62, .80, 1, 1); b.inputs['Emission Strength'].default_value = 60 * power; return drops('bolt', B3(np.array(P)), B3(np.array(Q)), np.array(W), m)
def ring(R, power, at=(0, 2.6, 1.5)):
    """The blow that runs out when the umbrella opens: a wall of drops thrown outwards, and the air that carries them."""
    r = np.random.default_rng(3); n = 5200; a = r.uniform(0, 2 * math.pi, n); q = r.normal(0, 1, n); d = np.stack([np.cos(a), np.sin(a)], 1); rad = R * (1 + q * .035); z = at[2] + r.normal(0, .16, n) * (1 + R * .22); A = np.stack([at[0] + d[:, 0] * rad, at[1] + d[:, 1] * rad, z], 1); l = .10 + .28 * r.random(n); Z = A + np.stack([d[:, 0] * l, d[:, 1] * l, r.normal(0, .03, n)], 1); ok = A[:, 2] > .02; drops('ring', A[ok], Z[ok], (.003 + .010 * r.random(n) ** 2)[ok] * min(1, power + .3), water(False))
def puff(name, at, size, density, colour=(.55, .52, .50), seed=0., t=0., flat=.6):
    """Dust or spray: a soft heap of the same billows."""
    T = cloud.puffs(); N = 72; ax = np.linspace(-1, 1, N, dtype=np.float32); x, y, z = np.meshgrid(ax, ax, ax, indexing='ij'); r = np.sqrt(x * x + y * y + (z / flat) ** 2); e = look = cloud.look(T, x * .42 + seed, y * .42 + seed * .7, z * .42 - t * .1); A = np.clip((1 - r) * 1.5 - (1 - e) * 1.5, 0, 1).astype(np.float32); v = cloud.vdb.FloatGrid(); v.copyFromArray(A, tolerance=.01); v.name = 'density'; X = cloud.vdb.createLinearTransform(voxelSize=2 / (N - 1)); X.postTranslate((-1, -1, -1)); v.transform = X; v.gridClass = cloud.vdb.GridClass.FOG_VOLUME; path = f'{cloud.D}tmp-{name}-{cloud.os.getpid()}.vdb'; cloud.vdb.write(path, grids=[v]); d = bpy.data.volumes.new(name); d.filepath = path; o = put(bpy.data.objects.new(name, d)); o.location = at; o.scale = size
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; [nt.nodes.remove(q) for q in list(nt.nodes)]; out = node(nt, 'ShaderNodeOutputMaterial'); p = node(nt, 'ShaderNodeVolumePrincipled'); nt.links.new(p.outputs[0], out.inputs['Volume']); p.inputs['Color'].default_value = (*colour, 1); p.inputs['Density Attribute'].default_value = ''; a = node(nt, 'ShaderNodeAttribute', attribute_name='density'); nt.links.new(calc(nt, 'MULTIPLY', a.outputs['Fac'], density), p.inputs['Density']); d.materials.append(m); return o
# ---------- skies ----------
def world():
    s = bpy.context.scene; w = s.world or bpy.data.worlds.new('sky'); s.world = w; w.use_nodes = True; t = w.node_tree; t.nodes.clear(); out = node(t, 'ShaderNodeOutputWorld'); bg = node(t, 'ShaderNodeBackground'); t.links.new(bg.outputs[0], out.inputs[0]); return t, bg, node(t, 'ShaderNodeTexCoord')
def ramp(t, f, stops):
    r = node(t, 'ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position, e[0].color = stops[0][0], (*stops[0][1], 1); e[1].position, e[1].color = stops[-1][0], (*stops[-1][1], 1)
    for p, c in stops[1:-1]: q = e.new(p); q.color = (*c, 1)
    t.links.new(f, r.inputs[0]); return r.outputs[0]
def sky_day(power=1., dim=0.):
    t, bg, g = world(); L = t.links.new; sp = node(t, 'ShaderNodeSeparateXYZ'); L(g.outputs['Generated'], sp.inputs[0]); up = calc(t, 'MAXIMUM', sp.outputs[2], 0.); base = ramp(t, up, [(0, (.72, .62, .52)), (.10, (.48, .62, .80)), (.35, (.13, .31, .68)), (1, (.05, .14, .44))]); v = node(t, 'ShaderNodeCombineXYZ'); k = calc(t, 'ADD', up, .16); L(calc(t, 'DIVIDE', sp.outputs[0], k), v.inputs[0]); L(calc(t, 'DIVIDE', sp.outputs[1], k), v.inputs[1]); n = node(t, 'ShaderNodeTexNoise', i_Scale=.75, i_Detail=10., i_Roughness=.56, i_Distortion=.15); L(v.outputs[0], n.inputs['Vector']); c = calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', n.outputs[0], .55 - .18 * dim), 7., clamp=True); m = node(t, 'ShaderNodeMix', data_type='RGBA'); L(calc(t, 'MULTIPLY', c, calc(t, 'MULTIPLY', up, 9., clamp=True)), m.inputs[0]); L(base, m.inputs[6]); m.inputs[7].default_value = (1.05, .98, .92, 1) if dim < .2 else (.20, .24, .32, 1); L(m.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = power
def sky_storm(flash=0., power=.75):
    t, bg, g = world(); L = t.links.new; sp = node(t, 'ShaderNodeSeparateXYZ'); L(g.outputs['Generated'], sp.inputs[0]); up = calc(t, 'MAXIMUM', sp.outputs[2], 0.); v = node(t, 'ShaderNodeCombineXYZ'); k = calc(t, 'ADD', up, .22); L(calc(t, 'DIVIDE', sp.outputs[0], k), v.inputs[0]); L(calc(t, 'DIVIDE', sp.outputs[1], k), v.inputs[1]); n = node(t, 'ShaderNodeTexNoise', i_Scale=.9, i_Detail=10., i_Roughness=.58, i_Distortion=.5); L(v.outputs[0], n.inputs['Vector']); f = 1 + flash * 5; c = ramp(t, n.outputs[0], [(.34, (.006 * f, .012 * f, .03 * f)), (.52, (.03 * f, .055 * f, .11 * f)), (.72, (.14 * f, .21 * f, .33 * f))]); L(c, bg.inputs[0]); bg.inputs[1].default_value = power
def sky_whirl(power=.85, turn=0., hole=.2):
    """Clouds that turn around a hole above him, and stars in the hole."""
    t, bg, g = world(); L = t.links.new; sp = node(t, 'ShaderNodeSeparateXYZ'); L(g.outputs['Generated'], sp.inputs[0]); x, y = calc(t, 'ADD', sp.outputs[0], .02), calc(t, 'ADD', sp.outputs[1], .55); r = calc(t, 'SQRT', calc(t, 'ADD', calc(t, 'MULTIPLY', x, x), calc(t, 'MULTIPLY', y, y))); a = calc(t, 'ADD', calc(t, 'ADD', calc(t, 'ARCTAN2', y, x), turn), calc(t, 'MULTIPLY', calc(t, 'LOGARITHM', calc(t, 'ADD', r, .06), math.e), 1.9)); v = node(t, 'ShaderNodeCombineXYZ'); L(calc(t, 'MULTIPLY', calc(t, 'COSINE', a), calc(t, 'ADD', r, .3)), v.inputs[0]); L(calc(t, 'MULTIPLY', calc(t, 'SINE', a), calc(t, 'ADD', r, .3)), v.inputs[1]); L(calc(t, 'MULTIPLY', r, .6), v.inputs[2]); n = node(t, 'ShaderNodeTexNoise', i_Scale=3.2, i_Detail=9., i_Roughness=.6); L(v.outputs[0], n.inputs['Vector']); R = ramp(t, n.outputs[0], [(.36, (.004, .006, .016)), (.54, (.035, .05, .11)), (.74, (.34, .40, .62))]); h = calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', hole, r, clamp=True), 9., clamp=True); m = node(t, 'ShaderNodeMix', data_type='RGBA'); L(h, m.inputs[0]); L(R, m.inputs[6]); stars(t, g, m.inputs[7]); L(m.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = power
def stars(t, g, into, blue=.35):
    L = t.links.new; out = None
    for sc, k, p in ((60., .085, 7.), (140., .08, 2.5)): vo = node(t, 'ShaderNodeTexVoronoi', i_Scale=sc); L(g.outputs['Generated'], vo.inputs['Vector']); q = node(t, 'ShaderNodeSeparateColor'); L(vo.outputs['Color'], q.inputs[0]); s = calc(t, 'MULTIPLY', calc(t, 'MULTIPLY', calc(t, 'LESS_THAN', vo.outputs['Distance'], k), calc(t, 'GREATER_THAN', q.outputs[0], .55)), calc(t, 'MULTIPLY', q.outputs[1], p)); out = s if out is None else calc(t, 'ADD', out, s)
    c = node(t, 'ShaderNodeCombineColor'); L(calc(t, 'ADD', out, .008), c.inputs[0]); L(calc(t, 'ADD', out, .010), c.inputs[1]); L(calc(t, 'ADD', calc(t, 'MULTIPLY', out, 1.15), .03 * blue), c.inputs[2]); L(c.outputs[0], into)
def sky_space(power=1.): t, bg, g = world(); stars(t, g, bg.inputs[0]); bg.inputs[1].default_value = power
def sky_black(): t, bg, g = world(); bg.inputs[0].default_value = (0, 0, 0, 1); bg.inputs[1].default_value = 0
