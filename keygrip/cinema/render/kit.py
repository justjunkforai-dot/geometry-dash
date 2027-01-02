# The block world: cubes with real edges, sixteen-pixel tiles with real depth, materials that take light the way the real thing does.
import bpy, numpy as np, math
from mathutils import Vector
rng = np.random.default_rng(7)
TILE = 128  # pixels of one block face in the atlas

# ---------- tiles: sixteen by sixteen, every pixel with a colour, a height and a shine ----------
def grow(a): return np.repeat(np.repeat(a, TILE // 16, 0), TILE // 16, 1)
def soft(h, n=1):
    for _ in range(n): h = (h + np.roll(h, 1, 0) + np.roll(h, -1, 0) + np.roll(h, 1, 1) + np.roll(h, -1, 1)) / 5
    return h
def fine(seed, n=TILE):
    r = np.random.default_rng(seed); a = np.zeros((n, n))
    for o, k in ((4, .5), (8, .35), (16, .3), (32, .25), (64, .2), (128, .15)):
        g = r.random((o, o)); i = np.arange(n) * o / n; i0 = i.astype(int); f = i - i0; f = f * f * (3 - 2 * f); i1 = (i0 + 1) % o
        a += k * ((g[i0][:, i0] * (1 - f)[:, None] + g[i1][:, i0] * f[:, None]) * (1 - f)[None] + (g[i0][:, i1] * (1 - f)[:, None] + g[i1][:, i1] * f[:, None]) * f[None])
    return (a - a.mean()) / a.std()
def tile(seed, colours, groups, mortar=None, var=.16, rough=.7, deep=1., grain=None):
    """groups: 16x16 of stone numbers, -1 is the gap between them."""
    r = np.random.default_rng(seed); G = groups.astype(int); c = np.zeros((16, 16, 3)); h = np.zeros((16, 16)); n = G.max() + 1; tone = r.normal(1, var, n); pick = r.integers(0, len(colours), n); lift = r.uniform(.6, 1, n)
    for g in range(n): c[G == g] = np.array(colours[pick[g]]) * tone[g]; h[G == g] = lift[g]
    c *= r.normal(1, var * .55, (16, 16, 1)); h += r.normal(0, .07, (16, 16)) * (G >= 0)
    if grain is not None: q = r.normal(1, .13, 16); c *= q[:, None, None] if grain == 'x' else q[None, :, None]
    c[G < 0] = np.array(mortar if mortar is not None else colours[0]) * r.normal(1, .12, (int((G < 0).sum()), 1)); h[G < 0] = .05
    f = fine(seed + 100); C = grow(c) * (1 + .1 * f[..., None]); H = soft(grow(h), 3) * deep + .035 * f; R = np.clip(rough + .08 * fine(seed + 200) - .12 * grow(h), .12, 1); return np.clip(C, 0, 1), H, R
def voronoi(seed, k=9):
    r = np.random.default_rng(seed); P = r.random((k, 2)) * 16; y, x = np.mgrid[0:16, 0:16] + .5; d = np.stack([np.hypot((x - p[0] + 8) % 16 - 8, (y - p[1] + 8) % 16 - 8) for p in P]); s = np.sort(d, 0); g = d.argmin(0); g[s[1] - s[0] < .85] = -1; return g
def bricks(h, w, off):
    y, x = np.mgrid[0:16, 0:16]; row = y // h; xx = (x + (row % 2) * off) % 16; g = row * 8 + xx // w; g[(y % h == 0) | (xx % w == 0)] = -1; u = {v: i for i, v in enumerate(sorted(set(g.ravel()) - {-1}))}; return np.vectorize(lambda v: u.get(v, -1))(g)
def boards(h):
    y, x = np.mgrid[0:16, 0:16]; row = y // h; cut = np.array([3, 11, 6, 13])[row % 4]; g = row * 2 + (x > cut); g[(y % h == 0) | (x == cut)] = -1; return g
flat = np.zeros((16, 16), int)
S = lambda r, g, b: (np.array([r, g, b]) / 255) ** 2.2
T = {
 'cobble': tile(1, [S(122, 120, 118), S(104, 103, 106), S(138, 132, 124), S(92, 94, 100)], voronoi(3, 11), S(44, 42, 42), .14, .62, 1.3),
 'dirt': tile(41, [S(92, 64, 44), S(112, 80, 55), S(76, 53, 38), S(124, 92, 66)], voronoi(21, 30), S(60, 42, 30), .22, .9, 1.2),
 'rock': tile(42, [S(70, 72, 80), S(84, 86, 94), S(58, 60, 68), S(96, 97, 104)], voronoi(22, 6), S(36, 37, 43), .18, .7, 1.5),
 'cobble2': tile(2, [S(118, 117, 116), S(100, 100, 104), S(134, 129, 122), S(88, 91, 97)], voronoi(8, 12), S(42, 41, 42), .14, .62, 1.3),
 'moss': tile(3, [S(96, 112, 66), S(112, 112, 104), S(78, 98, 54), S(108, 106, 100)], voronoi(5, 11), S(40, 48, 30), .16, .8, 1.2),
 'brick': tile(4, [S(126, 122, 118), S(112, 110, 108), S(138, 133, 126)], bricks(8, 8, 4), S(58, 56, 54), .1, .7, 1.),
 'plank': tile(5, [S(128, 90, 54), S(112, 76, 44), S(142, 103, 64)], boards(4), S(40, 25, 14), .1, .55, .9, 'y'),
 'dark': tile(6, [S(66, 44, 28), S(56, 37, 24), S(76, 52, 34)], boards(4), S(22, 14, 9), .1, .55, .9, 'y'),
 'beam': tile(7, [S(70, 47, 30), S(60, 40, 25)], np.tile((np.arange(16) // 4)[None], (16, 1)), S(24, 15, 9), .12, .6, .8, 'y'),
 'plaster': tile(8, [S(214, 190, 150)], flat, None, .05, .85, .35),
 'rose': tile(9, [S(186, 120, 92)], flat, None, .05, .85, .35),
 'sage': tile(10, [S(128, 142, 118)], flat, None, .05, .85, .35),
 'roof': tile(11, [S(70, 78, 98), S(58, 66, 86), S(84, 90, 108)], bricks(4, 8, 4), S(22, 25, 34), .13, .45, 1.2),
 'roof2': tile(12, [S(132, 58, 46), S(114, 48, 40), S(150, 70, 54)], bricks(4, 8, 4), S(40, 16, 13), .13, .5, 1.2),
 'wool': tile(13, [S(176, 40, 36)], flat, None, .06, .95, .5), 'cream': tile(14, [S(226, 214, 188)], flat, None, .05, .95, .5),
 'iron': tile(15, [S(64, 66, 70)], flat, None, .1, .4, .4), 'leaf': tile(16, [S(58, 92, 40), S(44, 76, 32), S(76, 110, 50)], voronoi(21, 26), S(18, 30, 12), .2, .7, 1.6),
}
NAMES = list(T); SIDE = math.ceil(math.sqrt(len(NAMES)))
def atlas():
    n = SIDE * TILE; C = np.ones((n, n, 4), np.float32); H = np.zeros((n, n, 4), np.float32)
    for i, k in enumerate(NAMES): y, x = divmod(i, SIDE); s = np.s_[y * TILE:(y + 1) * TILE, x * TILE:(x + 1) * TILE]; c, h, r = T[k]; C[s][..., :3] = c; H[s][..., 0] = h / 1.6; H[s][..., 1] = r; H[s][..., 3] = 1
    out = []
    for nm, A in (('colour', C), ('depth', H)): im = bpy.data.images.new(nm, n, n, alpha=False, float_buffer=True, is_data=True); im.pixels.foreach_set(A.ravel()); im.pack() if False else None; out.append(im)
    return out

# ---------- cubes ----------
K = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]); ix = lambda x, y, z: (x > 0) * 4 + (y > 0) * 2 + (z > 0)
def proto():
    faces = []; sgn = (-1, 1); fix = lambda f, n: f if np.dot(np.cross(V0[f[1]] - V0[f[0]], V0[f[2]] - V0[f[0]]), n) > 0 else f[::-1]
    V0 = np.array([[k[j] * (1 if j == a else .8) for j in range(3)] for k in K for a in range(3)], float)
    for a in range(3):
        b, c = [q for q in range(3) if q != a]
        for s in sgn:
            f = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)): k = [0] * 3; k[a], k[b], k[c] = s, u, v; f.append(ix(*k) * 3 + a)
            n = [0] * 3; n[a] = s; faces.append(fix(f, n))
    for a in range(3):  # edges that run along a
        b, c = [q for q in range(3) if q != a]
        for u in sgn:
            for v in sgn:
                k0 = [0] * 3; k1 = [0] * 3; k0[a], k0[b], k0[c] = -1, u, v; k1[a], k1[b], k1[c] = 1, u, v; n = [0] * 3; n[b], n[c] = u, v; faces.append(fix([ix(*k0) * 3 + b, ix(*k1) * 3 + b, ix(*k1) * 3 + c, ix(*k0) * 3 + c], n))
    for k in K: i = ix(*k) * 3; faces.append(fix([i, i + 1, i + 2], k))
    return faces
PF = proto(); PL = np.array([v for f in PF for v in f]); PN = np.array([len(f) for f in PF]); PC = np.repeat(K, 3, 0).astype(float); PA = np.tile(np.arange(3), 8)
def mesh(name, P, size, bevel, mats, mat, colour=None, tiles=None, part=None):
    """P: middles (n,3). size: number or (n,3). mat: index per cube. colour: (n,3) linear. tiles: index per cube for the atlas."""
    P = np.asarray(P, float); n = len(P); h = np.broadcast_to(np.asarray(size, float) / 2, (n, 3)) if np.ndim(size) else np.full((n, 3), size / 2); ins = np.where(np.arange(3)[None] == PA[:, None], 0., bevel)
    V = P[:, None] + PC[None] * (h[:, None] - ins[None]); L = (PL[None] + np.arange(n)[:, None] * 24).ravel(); N = np.tile(PN, n); me = bpy.data.meshes.new(name); me.vertices.add(n * 24); me.vertices.foreach_set('co', V.ravel()); me.loops.add(len(L)); me.loops.foreach_set('vertex_index', L); me.polygons.add(len(N)); me.polygons.foreach_set('loop_start', np.concatenate([[0], np.cumsum(N)[:-1]])); me.polygons.foreach_set('material_index', np.repeat(np.asarray(mat, int), len(PN)))
    if colour is not None: a = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([np.repeat(np.asarray(colour, float), 24, 0), np.ones((n * 24, 1))], 1).ravel())
    if tiles is not None:
        uv = me.uv_layers.new(name='UVMap'); W = V.reshape(-1, 3)[L]; nf = len(PN); dom = np.array([0, 0, 1, 1, 2, 2] + [1] * 4 + [0] * 4 + [0] * 4 + [0] * 8); d = np.tile(np.repeat(dom, PN), n); w = W - np.repeat(P - h - (0 if part is None else np.asarray(part, float)), len(PL), 0); U = np.where(d[:, None] == 0, w[:, [1, 2]], np.where(d[:, None] == 1, w[:, [0, 2]], w[:, [0, 1]])); U = np.clip(U, .004, .996); t = np.repeat(np.asarray(tiles), len(PL)); uv.data.foreach_set('uv', ((U + np.stack([t % SIDE, t // SIDE], 1)) / SIDE).ravel())
    for m in mats: me.materials.append(m)
    me.attributes.new('sharp_face', 'BOOLEAN', 'FACE').data.foreach_set('value', np.ones(len(N), bool))
    me.update(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o
def shell(d):
    """Leaves only the cubes that can be seen."""
    return {p: v for p, v in d.items() if any((p[0] + x, p[1] + y, p[2] + z) not in d for x, y, z in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)))}

# ---------- materials ----------
def mat(name): m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; return m, t, next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
def node(t, kind, **k):
    n = t.nodes.new(kind)
    for a, v in k.items():
        if a.startswith('i_'): n.inputs[int(a[2:]) if a[2:].isdigit() else a[2:].replace('_', ' ')].default_value = v
        else: setattr(n, a, v)
    return n
def calc(t, op, a, b=None, c=None, clamp=False):
    n = node(t, 'ShaderNodeMath', operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if hasattr(v, 'is_output'): t.links.new(v, n.inputs[i])
        else: n.inputs[i].default_value = v
    return n.outputs[0]
def block_material(images, wet=1., rain=True):
    """Stone, wood and plaster from the atlas. Rain lies on it as a film, and in the hollows of the street as puddles."""
    m, t, b = mat('blocks'); L = t.links.new; col = node(t, 'ShaderNodeTexImage', image=images[0], interpolation='Linear'); dep = node(t, 'ShaderNodeTexImage', image=images[1], interpolation='Linear'); sp = node(t, 'ShaderNodeSeparateColor'); L(dep.outputs[0], sp.inputs[0]); geo = node(t, 'ShaderNodeNewGeometry'); sn = node(t, 'ShaderNodeSeparateXYZ'); L(geo.outputs['True Normal'], sn.inputs[0]); up = calc(t, 'GREATER_THAN', sn.outputs[2], .7)
    noise = node(t, 'ShaderNodeTexNoise', i_Scale=.55, i_Detail=3., i_Roughness=.55); L(geo.outputs['Position'], noise.inputs['Vector']); low = calc(t, 'SUBTRACT', noise.outputs[0], calc(t, 'MULTIPLY', sp.outputs[0], .16)); pud = calc(t, 'MULTIPLY', calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', low, .40), 14., clamp=True), calc(t, 'MULTIPLY', up, wet), clamp=True)
    film = calc(t, 'MAXIMUM', pud, calc(t, 'MULTIPLY', up, .75 * wet)); film = calc(t, 'MAXIMUM', film, .35 * wet)
    dark = node(t, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); L(film, dark.inputs[0]); L(col.outputs[0], dark.inputs[6]); dark.inputs[7].default_value = (.5, .5, .53, 1); L(dark.outputs[2], b.inputs['Base Color'])
    L(calc(t, 'SUBTRACT', sp.outputs[1], calc(t, 'MULTIPLY', film, .25), clamp=True), b.inputs['Roughness']); bump = node(t, 'ShaderNodeBump', i_Distance=.05, i_Strength=1.); L(sp.outputs[0], bump.inputs['Height']); L(bump.outputs[0], b.inputs['Normal'])
    # The water is a layer of its own on top: still in a puddle, following the stones everywhere else, ringed by drops.
    b.inputs['Coat IOR'].default_value = 1.33; L(calc(t, 'MULTIPLY', film, 1.), b.inputs['Coat Weight']); L(calc(t, 'SUBTRACT', .2, calc(t, 'MULTIPLY', pud, .185)), b.inputs['Coat Roughness'])
    rings = node(t, 'ShaderNodeTexVoronoi', i_Scale=3.4); L(geo.outputs['Position'], rings.inputs['Vector']); dd = rings.outputs['Distance']; wave = calc(t, 'MULTIPLY', calc(t, 'SINE', calc(t, 'MULTIPLY', dd, 62.)), calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', .42, dd, clamp=True), .05)); wn = node(t, 'ShaderNodeBump', i_Distance=.05, i_Strength=.5); L(calc(t, 'ADD', calc(t, 'MULTIPLY', wave, 1. if rain else 0.), calc(t, 'MULTIPLY', sp.outputs[0], calc(t, 'SUBTRACT', .5, calc(t, 'MULTIPLY', pud, .5)))), wn.inputs['Height']); L(wn.outputs[0], b.inputs['Coat Normal']); return m
def tinted(name, rough=.6, metal=0., coat=0., sss=0., sheen=0., trans=0., bump=.0, scale=180., ior=1.45, tangle=False):
    """A material that takes its colour from every small cube."""
    m, t, b = mat(name); L = t.links.new; a = node(t, 'ShaderNodeVertexColor', layer_name='tint'); L(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .08; b.inputs['IOR'].default_value = ior; b.inputs['Transmission Weight'].default_value = trans; b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Sheen Roughness'].default_value = .4
    if sss: b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (1, .35, .2); b.inputs['Subsurface Scale'].default_value = .02
    if bump: n = node(t, 'ShaderNodeTexNoise', i_Scale=scale, i_Detail=4.); g = node(t, 'ShaderNodeNewGeometry'); o = node(t, 'ShaderNodeTexCoord'); L(o.outputs['Object'], n.inputs['Vector']); q = node(t, 'ShaderNodeBump', i_Distance=.004, i_Strength=bump); L(n.outputs[0], q.inputs['Height']); L(q.outputs[0], b.inputs['Normal']); r = calc(t, 'ADD', rough - .12, calc(t, 'MULTIPLY', n.outputs[0], .24)); L(r, b.inputs['Roughness'])
    return m
def glow(name, colour=None, power=1.):
    m, t, b = mat(name); b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Roughness'].default_value = .3; b.inputs['Emission Strength'].default_value = power
    if colour is None: a = node(t, 'ShaderNodeVertexColor', layer_name='tint'); t.links.new(a.outputs[0], b.inputs['Emission Color'])
    else: b.inputs['Emission Color'].default_value = (*colour, 1)
    return m
