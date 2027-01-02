# Beings made of weather, as real clouds: the same bodies as in the browser, filled with mist that light travels through.
import bpy, numpy as np, math, os; from mathutils import Matrix; import kit; from kit import node, calc; from people import Y, M4
bpy.utils.expose_bundled_modules(); import openvdb as vdb
D = os.path.dirname(os.path.abspath(__file__)) + '/'; NOISE = D + 'puffs.npy'; TILE = 128
def puffs():
    """A tile of billows that repeats without a seam: round heaps of four sizes on top of each other."""
    if os.path.exists(NOISE): return np.load(NOISE)
    r = np.random.default_rng(5); g = (np.arange(TILE, dtype=np.float32) + .5) / TILE; out = np.zeros((TILE,) * 3, np.float32); total = 0
    for cells, w in ((4, 1.), (8, .5), (16, .27), (32, .13)):
        c = r.random((cells,) * 3 + (3,)).astype(np.float32); u = g * cells; i = np.floor(u).astype(int); f = u - i; best = np.full((TILE,) * 3, 9., np.float32)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for e in (-1, 0, 1): q = c[np.ix_((i + a) % cells, (i + b) % cells, (i + e) % cells)]; best = np.minimum(best, (q[..., 0] + a - f[:, None, None]) ** 2 + (q[..., 1] + b - f[None, :, None]) ** 2 + (q[..., 2] + e - f[None, None, :]) ** 2)
        out += w * (1 - np.minimum(best, 1.32) * .75); total += w
    out /= total; lo, hi = np.percentile(out, [1, 99.5]); out = np.clip((out - lo) / (hi - lo), 0, 1).astype(np.float32); np.save(NOISE, out); return out
def look(T, x, y, z):
    """Reads the tile between its points."""
    X = [np.mod(v, 1) * TILE for v in (x, y, z)]; i = [np.floor(v).astype(np.int32) for v in X]; f = [(v - j).astype(np.float32) for v, j in zip(X, i)]; i = [j % TILE for j in i]; k = [(j + 1) % TILE for j in i]; L = lambda a, b, t: a + (b - a) * t
    c = [[L(T[i[0], b, c_], T[k[0], b, c_], f[0]) for c_ in (i[2], k[2])] for b in (i[1], k[1])]; return L(L(c[0][0], c[1][0], f[1]), L(c[0][1], c[1][1], f[1]), f[2])
ln = lambda x, y, z: np.sqrt(x * x + y * y + z * z)
def rbox(p, c, b, r): q = [np.abs(p[i] - c[i]) - b[i] + r for i in range(3)]; return ln(*[np.maximum(v, 0) for v in q]) + np.minimum(np.maximum(q[0], np.maximum(q[1], q[2])), 0) - r
def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def cap(p, a, b, r1, r2): a, b = np.array(a, np.float32), np.array(b, np.float32); ba = b - a; h = np.clip(sum((p[i] - a[i]) * ba[i] for i in range(3)) / (ba @ ba), 0, 1); return ln(*[p[i] - a[i] - ba[i] * h for i in range(3)]) - (r1 + (r2 - r1) * h)
ball = lambda p, c, r: ln(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r
def hand(p, c, side, grip):
    d = rbox(p, c, (.46, .5, .3), .28); c = np.array(c)
    for i in range(4): f = (i - 1.5) * .27; a = c + (f * .8, .38, 0); m = a + (f * .35, .42 * (1 - grip * .5), .1 + grip * .3); e = m + (f * .15, .36 * (1 - grip * 1.7), grip * .34); d = smin(d, np.minimum(cap(p, a, m, .15, .14), cap(p, m, e, .14, .12)), .14)
    t = c + (-side * .42, -.1, .12); return smin(d, cap(p, t, t + (-side * .32, .34, .14 + grip * .25), .16, .12), .16)
def body(p, u):
    if u['uBig'] < .01:
        d = ln(p[0] * .94, (p[1] + .02) * 1.02, p[2]) - .80
        for c, r, k in (((.86, -.26, -.04), .44, .16), ((-.88, -.24, -.06), .47, .16), ((-.44, .50, -.06), .44, .14), ((.34, .60, -.05), .50, .14), ((1.26, -.42, -.08), .24, .12), ((-1.3, -.40, -.1), .25, .12)): d = smin(d, ball(p, c, r), k)
        return np.maximum(d, -(p[1] + .74) * .9)
    d = rbox(p, (0, 0, 0), (1.04, .86, .84), .46); d = smin(d, rbox(p, (0, 1., -.12), (1.62, .25, 1.2), .25), .34); d = smin(d, ball(p, (-.3, 1.24, -.1), .44), .3); d = smin(d, ball(p, (.42, 1.2, -.25), .36), .3)
    d = smin(d, rbox(p, (0, -1., -.35), (.85, .6, .7), .5), .6); d = smin(d, rbox(p, (0, -1.62, -.45), (2.45, .62, .95), .58), .6); d = smin(d, np.minimum(ball(p, (-2.15, -1.35, -.4), .82), ball(p, (2.15, -1.35, -.4), .82)), .5); d = smin(d, rbox(p, (0, -3.3, -.6), (1.9, 1.7, .9), .7), .7)
    for s, h in ((-1, u['uHandL']), (1, u['uHandR'])): h = np.array(h); a = np.array((s * 2.3, -1.5, -.3)); e = (a + h) / 2 + (s * .55, -.45, -.1); d = smin(d, hand(p, h, s, u['uGrip']), .3); d = smin(d, np.minimum(cap(p, a, e, .66, .52), cap(p, e, h - (0, .45, 0), .52, .36)), .35)
    return d
def face(p, d, u):
    """What has to stay readable: brows that act, hollows for the eyes, and a mouth that goes all the way in."""
    b, m = u['uBrow'], u['uMouth']
    if u['uBig'] < .01: return d
    for s in (-1, 1): d = smin(d, cap(p, (s * .14, .46 - b * .17, .86), (s * .82, .47 + b * .13, .70), .15, .12), .08); d = np.maximum(d, -(ln((p[0] - s * .42) / .28, (p[1] - .12) / .19, (p[2] - 1.05) / .46) - 1) * .19)
    y = p[1] + .44 + p[0] ** 2 * .42 * (1 - m * .6); return np.maximum(d, -(ln(p[0] / (.44 - .05 * m), y / (.05 + .27 * m), (p[2] - .95) / .75) - 1) * (.05 + .2 * m))
def being(c, name, t, voxel=.055, power=1., body_colour=(.80, .86, .93), glow_colour=(.35, .78, 1.), flash=0., seed=0.):
    u, M = c['u'], Y @ M4(c['at']); big = u['uBig'] > .01; size = M.to_scale()[0]; half = (4.3, 5.1, 2.5) if big else (1.75, 1.35, 1.25); voxel = voxel if big else .03; n = [int(2 * h / voxel) for h in half]; ax = [np.linspace(-h, h, k, dtype=np.float32) for h, k in zip(half, n)]; p = np.meshgrid(*ax, indexing='ij', sparse=False); T = puffs(); f = (.21 if big else .42); amp = (.62 if big else .34) * max(.5, u['uRough'])
    d = body(p, u); near = np.abs(p[0]) < 1.05; mask = d < .5; q = [v[mask] for v in p]; w = np.array((.02, -.03, .012)) * t; e = look(T, q[0] * f + w[0] + seed, q[1] * f + w[1], q[2] * f + w[2]); k = np.ones_like(q[0]); fine = .34 if big else .13; e = (e + fine * look(T, q[0] * f * 3.1 + seed, q[1] * f * 3.1 + w[1] * 2, q[2] * f * 3.1)) / (1 + .7 * fine)
    if big: k = np.where(q[2] > .2, 1 - .55 * np.exp(-((q[0] / .95) ** 2 + ((q[1] + .1) / .75) ** 2) ** 2), 1.)
    else: k = np.where(q[2] > .1, 1 - .45 * np.exp(-((q[0] / .7) ** 2 + ((q[1] + .05) / .5) ** 2) ** 2), 1.)
    dd = d[mask] + amp * (.62 - e) * 1.5 * k; dd = face(q, dd, u); rho = np.clip(-dd / (.06 if big else .035), 0, 1); ragged = np.clip((q[1] + 4.6) / 1.9, 0, 1) if big else 1.; rho = (rho * ragged).astype(np.float32); A = np.zeros(n, np.float32); A[mask] = rho
    L = np.zeros(n, np.float32); inner = u['uInner'];
    if big: L[mask] = rho * (np.exp(-ln(q[0] * .9, (q[1] + .45) * 1.3, q[2] - .45) * 4.) * inner * 2.6 + flash * (1.3 * np.exp(-((q[0] - 1.3) ** 2 + (q[1] - .9) ** 2 + (q[2] + .3) ** 2) * .9) + .9 * np.exp(-((q[0] + 1.6) ** 2 + (q[1] + 1.9) ** 2 + (q[2] + .1) ** 2) * .8) + .04))
    gs = []; X = vdb.createLinearTransform(voxelSize=voxel); X.postTranslate([-h for h in half])
    for nm, a in (('density', A), ('light', L)): g = vdb.FloatGrid(); g.copyFromArray(a, tolerance=.004); g.name = nm; g.transform = X; g.gridClass = vdb.GridClass.FOG_VOLUME; gs.append(g)
    path = f'{D}tmp-{name}-{os.getpid()}.vdb'; vdb.write(path, grids=gs); v = bpy.data.volumes.new(name); v.filepath = path; o = bpy.data.objects.new(name, v); o.matrix_world = M; bpy.context.scene.collection.objects.link(o)
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; [nt.nodes.remove(x) for x in list(nt.nodes)]; out = node(nt, 'ShaderNodeOutputMaterial'); pv = node(nt, 'ShaderNodeVolumePrincipled'); nt.links.new(pv.outputs[0], out.inputs['Volume']); pv.inputs['Color'].default_value = (*body_colour, 1); pv.inputs['Density Attribute'].default_value = ''; pv.inputs['Anisotropy'].default_value = .25 if big else .55
    a = node(nt, 'ShaderNodeAttribute', attribute_name='density'); nt.links.new(calc(nt, 'MULTIPLY', a.outputs['Fac'], (60. if big else 8.) / size), pv.inputs['Density']); a = node(nt, 'ShaderNodeAttribute', attribute_name='light'); nt.links.new(calc(nt, 'MULTIPLY', a.outputs['Fac'], power * 9. / size), pv.inputs['Emission Strength']); pv.inputs['Emission Color'].default_value = (*glow_colour, 1); v.materials.append(m)
    eyes(u, M, name, glow_colour, power, big); return o
def eyes(u, M, name, colour, power, big):
    """Angry slits for the giant, drawn discs for the small one. They are lamps, so the mist around them lights up too."""
    N = 90; g = np.linspace(-.42, .42, N); V, F = [], []
    for s in (-1, 1):
        X_, Y_ = np.meshgrid(g, g, indexing='ij'); q = X_, Y_ / max(u['uOpen'], .05); b = np.abs(q[0]) - .2, np.abs(q[1]) - .1; slit = np.maximum(np.hypot(np.maximum(b[0], 0), np.maximum(b[1], 0)) + np.minimum(np.maximum(b[0], b[1]), 0) - .035, (q[1] - .06 - s * q[0] * u['uBrow'] * .75) * .9) / .14; rd = np.hypot(q[0] / .17, q[1] / .185) - 1; d = slit + (rd - slit) * u['uShape']; k = len(V); zz = (.97 if big else .86) - .22 * X_ ** 2 * (1 if big else 2.5) - (0 if big else .3) * Y_ ** 2; cx, cy, sc = (.42, .12, 1.) if big else (.34, .06, 1 / 1.3 * 1.0); V += list(zip((X_ / (1 if big else 1.) * sc + s * cx).ravel(), (Y_ * sc + cy).ravel(), (zz - (0 if big else .10 * np.abs(X_ + s * cx))).ravel())); ok = d < 0; F += [(k + i * N + j, k + (i + 1) * N + j, k + (i + 1) * N + j + 1, k + i * N + j + 1) for i in range(N - 1) for j in range(N - 1) if ok[i, j] and ok[i + 1, j + 1]]
    me = bpy.data.meshes.new(name + '-eyes'); me.from_pydata(V, [], F); o = bpy.data.objects.new(name + '-eyes', me); o.matrix_world = M; bpy.context.scene.collection.objects.link(o); m, t, b = kit.mat(name + '-eyes'); b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Emission Color'].default_value = (.62, .90, 1., 1); b.inputs['Emission Strength'].default_value = 34. * power; me.materials.append(m)
