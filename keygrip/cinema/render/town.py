# One street of the old town at night. One block is one metre.
import bpy, numpy as np, math
from mathutils import Vector
import kit
def split(pos, size, tiles, want):
    """Whole blocks become eight small ones that still show the picture of the whole."""
    big = want & (size >= .99).all(1); O = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)]) * .5; P = (pos[big][:, None] - .25 + O[None]).reshape(-1, 3); part = np.tile(O, (int(big.sum()), 1)); return np.concatenate([pos[~big], P]), np.concatenate([size[~big], np.full((len(P), 3), .5)]), np.concatenate([tiles[~big], np.repeat(tiles[big], 8)]), np.concatenate([np.zeros((int((~big).sum()), 3)), part])
def street(images, wet=1., length=26, lit=1., broken=None, quay=None):
    r = np.random.default_rng(12); B = []; add = lambda p, t, s=(1, 1, 1): B.append((p, s, kit.NAMES.index(t))); panes, tint = [], []
    for y in range(-8, length):
        for x in range(-5, 6) if quay is None or y >= quay else range(-22, 23): add((x, y, -.5 + (r.random() < .12) * .02 - (abs(x) == 2) * .04), 'cobble' if r.random() < .55 else 'cobble2' if r.random() < .8 else 'moss')
        for x in (-4, 4):
            if quay is None or y >= quay: add((x, y, .0), 'brick', (1, 1, .3))
    def window(x, y, z, side, hot):
        s = -side; add((x + s * .02, y, z), 'dark', (.9, 1, 1)); panes.append((x + s * .485, y, z)); tint.append(np.array([1., .50, .17]) * hot * r.uniform(.6, 1.25))
        for dy, dz, wy, wz in ((0, .45, 1.06, .12), (0, -.45, 1.12, .12), (.45, 0, .12, 1), (-.45, 0, .12, 1), (0, 0, .07, .9), (0, .1, .9, .07)): add((x + s * .53, y + dy, z + dz), 'dark', (.12 if wz != .9 else .09, wy, wz))
        if r.random() < .6: add((x + s * .68, y, z - .55), 'plank', (.3, 1, .24)); [add((x + s * .68, y + q, z - .33 + r.random() * .05), 'leaf', (.28, .3, .26)) for q in (-.33, 0, .33)]
    for side in (-1, 1):
        y = -8 if quay is None else quay; n = 0
        while y < length:
            w = [5, 6, 5, 7][(n + (side > 0) * 2) % 4]; h = [6, 7, 5, 8][(n * 3 + (side > 0)) % 4]; wall = ['plaster', 'rose', 'sage', 'plaster'][(n + (side > 0)) % 4]; roof = ['roof', 'roof2'][(n + (side > 0)) % 2]; x = side * 5
            for j in range(w):
                for z in range(h):
                    Y = y + j; beam = j in (0, w - 1) or z in (3, h - 1); up = z >= 3; X = x - side * (.5 if up else 0)
                    if not beam and z in (1, 4, 5) and j % 2 == 1 and z < h - 1: window(X, Y, z + .5, side, lit * (1 if r.random() < .75 else .03)); continue
                    add((X, Y, z + .5), 'brick' if z == 0 else 'beam' if beam and up else 'dark' if beam else wall if up else ['brick', 'plank'][n % 2])
                    if beam and up: add((X - side * .5, Y, z + .5), 'dark', (.12, 1.0 if z in (3, h - 1) else .34, .34 if z in (3, h - 1) else 1.))
            for k in range(5):
                for j in range(-1, w + 1): add((x - side * (1.0 - k * .5), y + j if 0 <= j < w else y + j + (.25 if j < 0 else -.25), h + .25 + k * .5), roof, (.5, 1 if 0 <= j < w else .5, .5))
            n += 1; y += w
    if quay is not None:  # the edge of the harbour, and what stands around on it
        for x in range(-22, 23): [add((x, -8, -1.5 - z), 'brick') for z in range(3)]; add((x, -8.1, .06), 'brick', (1, .8, .14))
        for x in (-7, -2, 3, 8): add((x, -7.5, .3), 'iron', (.34, .34, .5)); add((x, -7.5, .6), 'iron', (.5, .5, .14))
        for side in (-1, 1):
            for x in range(6, 23): [add((side * x, quay + .2, z + .5), 'brick' if z == 0 else 'dark' if x % 5 == 0 else ['plank', 'plaster'][x // 5 % 2]) for z in range(3 + (x // 5 * 7) % 3)]
        for x, y, z, q in ((3.6, -3.6, .4, .8), (3.5, -4.5, .4, .8), (3.6, -4.0, 1.15, .7), (-3.7, -4.2, .45, .9), (-4.5, -3.9, .35, .7)): add((x, y, z), 'plank', (q, q, q)); [add((x + a * q * .47, y + b * q * .47, z), 'dark', (.1, .1, q * 1.03)) for a in (-1, 1) for b in (-1, 1)]
        for x, y in ((-3.5, 1.2), (-3.5, 2.0), (3.45, 5.3), (3.5, 9.6), (-3.5, 11.2)): add((x, y, .45), 'plank', (.66, .66, .9)); [add((x, y, z), 'iron', (.7, .7, .07)) for z in (.2, .7)]
        for side, y0 in ((1, 7), (-1, 5), (1, 13)):  # awnings of the shops, striped
            for k in range(6):
                for j in range(3): add((side * (4.25 - j * .36), y0 + k * .5, 3.05 - j * .17), ['wool', 'cream'][k % 2], (.4, .5, .08))
    cx = 0 if quay is None else 1.; L_ = length - 2
    for z in range(15):  # the clock tower closes the street
        for x in range(-2, 3): add((cx + x, L_ + (abs(x) == 2) * -.25, z + .5), 'brick' if z < 3 else 'beam' if abs(x) == 2 or z in (7, 14) else 'plaster')
    for k in range(6):
        for x in range(-3 + k, 4 - k) if k < 4 else (0,): add((cx + x, L_ - .3, 15.25 + k * .9), 'roof', (1, 1, .9))
    for side, w, h, wall, roof in ((-1, 7, 6, 'rose', 'roof2'), (1, 7, 5, 'sage', 'roof')):  # gables beside it
        for x in range(w):
            X = cx + side * (3 + x); g = min(x, w - 1 - x)
            for z in range(h + g + 1): beam = x in (0, w - 1) and z < h or z in (3, h - 1) or z == h + g; add((X, L_ + .6, z + .5), 'brick' if z == 0 else 'dark' if beam else wall); 
            add((X, L_ + .3, h + g + 1.2), roof, (1.1, 2, .5)); add((X + (.5 if x < w // 2 else -.5) * side, L_ + .3, h + g + .7), roof, (.5, 2, .5))
    pos = np.array([b[0] for b in B], float); size = np.array([b[1] for b in B], float); tl = np.array([b[2] for b in B]); part = None
    if broken is not None: pos, size, tl, part = split(pos, size, tl, broken(pos))
    o = kit.mesh('town', pos, size, .014, [kit.block_material(images, wet)], np.zeros(len(pos), int), tiles=tl, part=part); pn = kit.mesh('panes', panes, np.array([[.02, .88, .88]] * len(panes)), .002, [kit.glow('pane', None, 5.)], np.zeros(len(panes), int), np.array(tint))
    c = [(cx + x * .25, length - 2.56, 10.5 + z * .25) for x in range(-7, 8) for z in range(-7, 8) if math.hypot(x, z) < 7.3]; kit.mesh('clock', c, .25, .01, [kit.glow('clockface', (1., .78, .45), 3.5 * lit)], np.zeros(len(c), int)); hands = [(cx, length - 2.72, 10.5 + k * .25) for k in range(0, 6)] + [(cx + k * .25, length - 2.72, 10.5 + k * .12) for k in range(0, 4)]; kit.mesh('hands', hands, .2, .01, [kit.tinted('black', .5)], np.zeros(len(hands), int), np.full((len(hands), 3), .01)); return dict(town=(o, pos), panes=(pn, np.array(panes)))
def lantern(at, power=60., size=.3, arm=0):
    x, y, z = at; s = size; iron = []; [iron.append(((x + a * s * .5, y + b * s * .5, z), (.035, .035, s * 1.15))) for a in (-1, 1) for b in (-1, 1)]; iron += [((x, y, z + s * .62), (s * 1.3, s * 1.3, .05)), ((x, y, z + s * .78), (s * .8, s * .8, .07)), ((x, y, z - s * .6), (s * 1.2, s * 1.2, .05)), ((x, y, z + s * .78 + .25), (.03, .03, .5))]
    if arm: iron.append(((x + arm * .5, y, z + s * .78 + .5), (1.1, .07, .07)))
    kit.mesh('lantern', [i[0] for i in iron], np.array([i[1] for i in iron]), .006, [kit.tinted('blackiron', .35, .8)], np.zeros(len(iron), int), np.full((len(iron), 3), .03)); kit.mesh('flame', [(x, y, z)], s * .72, .01, [kit.glow('flame', (1., .47, .14), 26.)], [0]); l = bpy.data.lights.new('lamp', 'POINT'); l.energy = power; l.color = (1., .55, .22); l.shadow_soft_size = s * .55; o = bpy.data.objects.new('lamp', l); o.location = (x, y, z); bpy.context.scene.collection.objects.link(o)
def area(at, to, power, colour, size):
    l = bpy.data.lights.new('soft', 'AREA'); l.energy = power; l.color = colour; l.shape = 'DISK'; l.size = size; o = bpy.data.objects.new('soft', l); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False; bpy.context.scene.collection.objects.link(o); return o
def rain(n=1400, seed=5, clear=None, box=((-4, 4), (-3.4, 14), (0, 9)), long=.34, lean=.06):
    r = np.random.default_rng(seed); P = np.stack([r.uniform(*b, n) for b in box], 1)
    if clear is not None: c, R, top = clear; P = P[~((np.hypot(P[:, 0] - c[0], P[:, 1] - c[1]) < R) & (P[:, 2] < top))]
    o = kit.mesh('rain', P, np.stack([np.full(len(P), .0045), np.full(len(P), .0045), r.uniform(.6, 1.3, len(P)) * long], 1), .001, [water()], np.zeros(len(P), int)); return o
def splashes(n=420, seed=6, clear=None):
    r = np.random.default_rng(seed); P = []
    for _ in range(n):
        x, y = r.uniform(-3.4, 3.4), r.uniform(-3.2, 9)
        if clear is not None and math.hypot(x - clear[0][0], y - clear[0][1]) < clear[1]: continue
        k = r.integers(3, 7); a = r.uniform(0, 6.28, k); q = r.uniform(.02, .09, k); [P.append((x + math.cos(i) * j, y + math.sin(i) * j, .02 + r.uniform(0, .1))) for i, j in zip(a, q)]
    return kit.mesh('splash', P, .012, .002, [water()], np.zeros(len(P), int))
def water():
    m = bpy.data.materials.get('water')
    if m: return m
    m, t, b = kit.mat('water'); b.inputs['Base Color'].default_value = (.85, .93, 1, 1); b.inputs['Roughness'].default_value = .08; b.inputs['Alpha'].default_value = .5; b.inputs['Emission Color'].default_value = (.5, .7, 1, 1); b.inputs['Emission Strength'].default_value = .05; return m
def fog(density=.018, colour=(.62, .74, 1.)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 10, 9)); o = bpy.context.object; o.scale = (40, 44, 20); m = bpy.data.materials.new('fog'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); out = t.nodes.new('ShaderNodeOutputMaterial'); v = t.nodes.new('ShaderNodeVolumeScatter'); v.inputs['Density'].default_value = density; v.inputs['Color'].default_value = (*colour, 1); v.inputs['Anisotropy'].default_value = .45; t.links.new(v.outputs[0], out.inputs['Volume']); o.data.materials.append(m); return o
