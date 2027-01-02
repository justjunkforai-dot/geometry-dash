# The people of the film, carried over from the browser with their acting, in materials that take light the way skin, leather and steel do; and hair that is sculpted lock by lock.
import bpy, numpy as np, math, json, base64
from mathutils import Matrix, Vector
import kit
from kit import node, calc
Y = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
arr = lambda s, t=np.float32: s if isinstance(s, np.ndarray) else np.frombuffer(base64.b64decode(s), t) if s else None
M4 = lambda a: Matrix(np.array(a, float).reshape(4, 4).T.tolist())
made = {}
def grain(t, b, scale, strength, dist=.002, coords='Object', stretch=None, rough=None, detail=5.):
    L = t.links.new; n = node(t, 'ShaderNodeTexNoise', i_Scale=scale, i_Detail=detail, i_Roughness=.6); o = node(t, 'ShaderNodeTexCoord'); src = o.outputs[coords]
    if stretch: mp = node(t, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; L(src, mp.inputs[0]); src = mp.outputs[0]
    L(src, n.inputs['Vector']); q = node(t, 'ShaderNodeBump', i_Distance=dist, i_Strength=strength); L(n.outputs[0], q.inputs['Height']); L(q.outputs[0], b.inputs['Normal'])
    if rough: L(calc(t, 'ADD', rough[0], calc(t, 'MULTIPLY', n.outputs[0], rough[1])), b.inputs['Roughness'])
    return n
def principled(name, **k):
    m, t, b = kit.mat(name)
    for a, v in k.items(): b.inputs[a.replace('_', ' ')].default_value = (*v, 1) if isinstance(v, (tuple, list, np.ndarray)) and len(v) == 3 and 'Radius' not in a else v
    return m, t, b
def skin(c):
    m, t, b = principled('skin', Base_Color=tuple(c), Roughness=.46, Subsurface_Weight=.4, Subsurface_Scale=.022, Coat_Weight=.12, Coat_Roughness=.3); b.inputs['Subsurface Radius'].default_value = (1., .32, .16); grain(t, b, 420., .16, .0012, rough=(.34, .26)); return m
SHINE = 1.   # how much of the sky the coat gives back: black leather turns grey under a bright one
def leather(c=(.012, .012, .015), edge=False, wet=.5):
    m, t, b = principled('leather', Base_Color=(.006, .006, .0075), Roughness=.42, Specular_IOR_Level=.30 * SHINE, Coat_Weight=wet * .3 * SHINE ** 2, Coat_Roughness=.2); L = t.links.new; o = node(t, 'ShaderNodeTexCoord'); v = node(t, 'ShaderNodeTexVoronoi', i_Scale=520., feature='DISTANCE_TO_EDGE'); L(o.outputs['Object'], v.inputs['Vector']); n = node(t, 'ShaderNodeTexNoise', i_Scale=16., i_Detail=6.); L(o.outputs['Object'], n.inputs['Vector']); mp = node(t, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (5., 2.6, 5.); L(o.outputs['Object'], mp.inputs[0]); f = node(t, 'ShaderNodeTexNoise', i_Scale=1., i_Detail=3.5, i_Roughness=.5, i_Distortion=1.1); L(mp.outputs[0], f.inputs['Vector']); fold = calc(t, 'SUBTRACT', 1., calc(t, 'ABSOLUTE', calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', f.outputs[0], .5), 3.4), clamp=True)); big = node(t, 'ShaderNodeBump', i_Distance=.022, i_Strength=.30); L(fold, big.inputs['Height']); h = calc(t, 'ADD', calc(t, 'MULTIPLY', calc(t, 'MINIMUM', v.outputs[0], .1), 1.1), calc(t, 'MULTIPLY', n.outputs[0], 2.6)); q = node(t, 'ShaderNodeBump', i_Distance=.003, i_Strength=.5); L(big.outputs[0], q.inputs['Normal']); L(h, q.inputs['Height']); L(q.outputs[0], b.inputs['Normal']); L(calc(t, 'ADD', .32, calc(t, 'MULTIPLY', n.outputs[0], .3)), b.inputs['Roughness'])
    if edge:
        a = node(t, 'ShaderNodeAttribute', attribute_name='edge'); k = calc(t, 'GREATER_THAN', a.outputs['Fac'], .5); mx = node(t, 'ShaderNodeMix', data_type='RGBA'); L(k, mx.inputs[0]); mx.inputs[6].default_value = (*c, 1); mx.inputs[7].default_value = (.75, .77, .8, 1); L(mx.outputs[2], b.inputs['Base Color']); L(k, b.inputs['Metallic'])
    return m
def knit(c, rib=True):
    m, t, b = principled('knit', Base_Color=tuple(c), Roughness=.9, Sheen_Weight=.35, Sheen_Roughness=.5); L = t.links.new; u = node(t, 'ShaderNodeTexCoord'); x = node(t, 'ShaderNodeSeparateXYZ'); L(u.outputs['Object'], x.inputs[0]); w = calc(t, 'ADD', calc(t, 'MULTIPLY', calc(t, 'SINE', calc(t, 'MULTIPLY', calc(t, 'ARCTAN2', x.outputs[0], x.outputs[2]), 92. if rib else 60.)), .5), .5); n = node(t, 'ShaderNodeTexNoise', i_Scale=300.); L(u.outputs['Object'], n.inputs['Vector']); q = node(t, 'ShaderNodeBump', i_Distance=.004, i_Strength=.8); L(calc(t, 'ADD', w, calc(t, 'MULTIPLY', n.outputs[0], .5)), q.inputs['Height']); L(q.outputs[0], b.inputs['Normal']); return m
def metal(c, rough): m, t, b = principled('metal', Base_Color=tuple(np.clip(np.array(c) * 1.25, 0, 1)), Roughness=max(.14, rough), Metallic=1.); grain(t, b, 90., .12, .001, rough=(max(.1, rough - .06), .16)); return m
def silk(c): m, t, b = principled('silk', Base_Color=tuple(c), Roughness=.42, Sheen_Weight=.5, Sheen_Roughness=.35, Coat_Weight=.3, Coat_Roughness=.18); b.inputs['Sheen Tint'].default_value = (1, .5, .45, 1); grain(t, b, 900., .25, .0008); return m
def galaxy(power=1.):
    m, t, b = principled('galaxy', Base_Color=(.002, .002, .008), Roughness=.6, Specular_IOR_Level=.15); L = t.links.new; o = node(t, 'ShaderNodeTexCoord'); n = node(t, 'ShaderNodeTexNoise', i_Scale=4.2, i_Detail=8., i_Roughness=.62, i_Distortion=1.2); L(o.outputs['Object'], n.inputs['Vector']); r = node(t, 'ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position, e[0].color = .44, (.001, .002, .018, 1); e[1].position, e[1].color = .80, (1., .36, .70, 1); q = e.new(.57); q.color = (.012, .03, .34, 1); q = e.new(.67); q.color = (.20, .07, .80, 1); L(n.outputs[0], r.inputs[0]); stars = None
    for s, k, p in ((55., .09, 26.), (120., .075, 9.)):
        v = node(t, 'ShaderNodeTexVoronoi', i_Scale=s); L(o.outputs['Object'], v.inputs['Vector']); sp = node(t, 'ShaderNodeSeparateColor'); L(v.outputs['Color'], sp.inputs[0]); q = calc(t, 'MULTIPLY', calc(t, 'MULTIPLY', calc(t, 'LESS_THAN', v.outputs['Distance'], k), calc(t, 'GREATER_THAN', sp.outputs[0], .62)), p); stars = q if stars is None else calc(t, 'ADD', stars, q)
    mx = node(t, 'ShaderNodeMix', data_type='RGBA', blend_type='ADD', clamp_result=False); mx.inputs[0].default_value = 1; L(r.outputs[0], mx.inputs[6]); c = node(t, 'ShaderNodeCombineColor'); [L(calc(t, 'MULTIPLY', stars, w), c.inputs[i]) for i, w in enumerate((.8, .9, 1.))]; L(c.outputs[0], mx.inputs[7]); L(mx.outputs[2], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = power; return m
def picture(png, name, glow=0.):
    p = __import__('os').path.dirname(__import__('os').path.abspath(__file__)) + f'/tmp-{name}-{__import__("os").getpid()}.png'; open(p, 'wb').write(png if isinstance(png, bytes) else base64.b64decode(png)); im = bpy.data.images.load(p); im.pack(); m, t, b = principled(name, Roughness=.4, Coat_Weight=.25); i = node(t, 'ShaderNodeTexImage', image=im); L = t.links.new; L(i.outputs[0], b.inputs['Base Color']); L(i.outputs[1], b.inputs['Alpha'])
    if glow: s = node(t, 'ShaderNodeSeparateColor'); L(i.outputs[0], s.inputs[0]); k = calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', s.outputs[2], calc(t, 'MULTIPLY', s.outputs[0], 1.05), clamp=True), glow); L(i.outputs[0], b.inputs['Emission Color']); L(k, b.inputs['Emission Strength'])
    return m
def hair_material(c=(.80, .82, .87)):
    m, t, b = principled('hair', Base_Color=c, Roughness=.36, Coat_Weight=.12, Coat_Roughness=.2, Sheen_Weight=.15, Anisotropic=.55, Subsurface_Weight=.12, Subsurface_Scale=.01); L = t.links.new; u = node(t, 'ShaderNodeTexCoord'); n = node(t, 'ShaderNodeTexNoise', i_Scale=1., i_Detail=5., i_Roughness=.65); mp = node(t, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (30., 1.1, 1.); L(u.outputs['UV'], mp.inputs[0]); L(mp.outputs[0], n.inputs['Vector']); q = node(t, 'ShaderNodeBump', i_Distance=.006, i_Strength=.8); L(n.outputs[0], q.inputs['Height']); L(q.outputs[0], b.inputs['Normal'])
    s = node(t, 'ShaderNodeSeparateXYZ'); L(u.outputs['UV'], s.inputs[0]); a = node(t, 'ShaderNodeVertexColor', layer_name='tint'); mx = node(t, 'ShaderNodeMix', data_type='RGBA'); L(calc(t, 'MULTIPLY', calc(t, 'SUBTRACT', 1., calc(t, 'MULTIPLY', s.outputs[1], 2.4), clamp=True), .65), mx.inputs[0]); L(a.outputs[0], mx.inputs[6]); mx.inputs[7].default_value = (.30, .33, .42, 1); L(mx.outputs[2], b.inputs['Base Color']); return m
def material(q, glowing):
    l = q['look']; key = (l['type'], l['kind'], tuple(round(c, 3) for c in l['colour']), round(l['rough'], 2), l['metal'], round(l['opacity'], 2), q['who'] == 'um', q['who'].startswith('folk'), (q.get('edge') is not None), q.get('face'))
    if key in made: return made[key]
    c, k = l['colour'], l['kind']
    if 'Basic' in l['type']: m, t, b = principled('thread', Base_Color=(.7, .74, .82), Roughness=.35, Metallic=.6, Emission_Color=tuple(np.clip(np.array(c) * 8, .02, 1)), Emission_Strength=1.2 + 14 * max(c))
    elif 'Shader' in l['type']: m = galaxy(1.5 if q['who'] == 'um' else .8)
    elif k == 'skin': m = skin(np.array(c) * (1.0, .92, .86))
    elif l['metal'] >= .4: m = metal(c, l['rough'])
    elif k == 'cloth' and q['who'] == 'um': m = silk((.50, .012, .014))
    elif k == 'cloth' and max(c) < .05: m = leather()
    elif k in ('rib', 'knit'): m = knit(c, k == 'rib')
    elif k == 'wood': m, t, b = principled('wood', Base_Color=(.20, .075, .025), Roughness=.35, Coat_Weight=.8, Coat_Roughness=.06); grain(t, b, 30., .3, .002, stretch=(8, 8, 1))
    elif max(c) < .003: m, t, b = principled('glass', Base_Color=(.004, .005, .008), Roughness=.03, Coat_Weight=1., IOR=1.7)
    elif q['who'].startswith('folk') and k in ('', 'cloth') and l['metal'] < .4 and max(c) > .004 and max(l['glow']) == 0:
        m, t, b = principled('wool', Base_Color=tuple(c), Roughness=.9, Specular_IOR_Level=.2, Sheen_Weight=.35, Sheen_Roughness=.4); grain(t, b, 210., .55, .0022, stretch=(1, 1, 2.2))
    else: m, t, b = principled(k or 'plain', Base_Color=tuple(c), Roughness=l['rough'], Coat_Weight=l['clear'], Emission_Color=tuple(min(1, g) for g in l['glow']), Emission_Strength=1. if max(l['glow']) else 0.)
    if q.get('face') is not None: oneside(m, q['face'])
    m.use_fake_user = True; made[key] = m; return m
def oneside(m, back):
    """Two cloths sewn onto each other share one surface: each is only there for who looks at its own side."""
    t = m.node_tree; out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); g = node(t, 'ShaderNodeNewGeometry'); x = node(t, 'ShaderNodeMixShader'); k = node(t, 'ShaderNodeBsdfTransparent'); t.links.new(calc(t, 'SUBTRACT', 1., g.outputs['Backfacing']) if back else g.outputs['Backfacing'], x.inputs[0]); t.links.new(b.outputs[0], x.inputs[1]); t.links.new(k.outputs[0], x.inputs[2]); t.links.new(x.outputs[0], out.inputs[0])
def lock(out, pts, width, thick, seg=10, steps=16, tone=1., up=(0, 0, 0)):
    """One lock: wide and flat with a ridge, running out into a point."""
    P = np.array(pts, float); n = len(P); T = np.linspace(0, n - 1, steps); E = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); C = []
    for t in T: i = min(int(t), n - 2); u = t - i; a, b, c, d = E[i:i + 4]; C.append(.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
    C = np.array(C); D = np.gradient(C, axis=0); D /= np.linalg.norm(D, axis=1)[:, None]; mid = C - np.array(up); V, F, U = [], [], []; base = len(out['v'])
    for j in range(steps):
        k = j / (steps - 1); nrm = mid[j] - D[j] * (mid[j] @ D[j]); nrm /= np.linalg.norm(nrm) + 1e-9; side = np.cross(D[j], nrm); w = width * min(1., .55 + 2.2 * k) * (1 - k ** 2.1) ** .85 + .0006; h = thick * min(1., .6 + 1.5 * k) * (1 - k ** 1.8) + .0004
        for s in range(seg): a = 2 * math.pi * s / seg; x, y = math.cos(a), math.sin(a); ridge = (1 - abs(x)) ** .8 if y > 0 else .55 * (1 - abs(x)); out['v'].append(C[j] + side * x * w + nrm * (np.sign(y) * ridge * h)); U.append((s / seg, k))
    for j in range(steps - 1):
        for s in range(seg): a, b = base + j * seg + s, base + j * seg + (s + 1) % seg; out['f'].append((a, b, b + seg, a + seg)); out['uv'] += [(s / seg, j / (steps - 1)), ((s + 1) / seg, j / (steps - 1)), ((s + 1) / seg, (j + 1) / (steps - 1)), (s / seg, (j + 1) / (steps - 1))]
    out['c'] += [tone] * (steps * seg)
def hair(w=.37, h=.40, d=.35, wind=(0, 0, 0), seed=3):
    """In the head's own space: x to his left, y up, z out of the face; the head stands on y = 0."""
    r = np.random.default_rng(seed); O = dict(v=[], f=[], uv=[], c=[]); mid = (0, h * .55, 0); W = np.array(wind, float); ell = lambda a, e, k=1.: np.array([math.sin(a) * math.cos(e) * w * .5 * k, h * .56 + math.sin(e) * h * .5 * k, math.cos(a) * math.cos(e) * d * .5 * k])
    def add(a, e, a1, e1, out, drop, width, thick, curl=0., tone=1., lift=1.1):
        p0 = ell(a, e, 1.0); p1 = ell(a + (a1 - a) * .45, e + (e1 - e) * .35, 1.16 * lift); p2 = ell(a + (a1 - a) * .9, e1 + .12, 1.18 * lift + out * .5); p3 = ell(a1 + curl, e1, 1.12 + out) + np.array([0, -drop, 0]) + W * .5; lock(O, [p0, p1, p2 + W * .25, p3], width, thick, tone=tone * r.uniform(.93, 1.03), up=mid)
    for i in range(22):  # the back and the sides, close to the head
        a = .95 + (i + r.uniform(-.2, .2)) / 21 * (2 * math.pi - 1.9); back = (1 - math.cos(a)) / 2; add(a, .95, a + r.uniform(-.15, .15), -.45 - .45 * back + r.uniform(-.15, .1), .10 + .1 * r.random(), .02 + .05 * back, .043, .018, r.uniform(-.2, .2), .9)
    for i in range(18):  # a second layer that stands away in points
        a = .85 + (i + r.uniform(-.25, .25)) / 17 * (2 * math.pi - 1.7); back = (1 - math.cos(a)) / 2; add(a, 1.15, a + r.uniform(-.25, .25), -.02 - .3 * back + r.uniform(-.2, .15), .34 + .22 * r.random(), .03 * r.random(), .041, .019, r.uniform(-.25, .25), 1.)
    for i in range(15):  # and a third, higher, wilder
        a = .7 + (i + r.uniform(-.3, .3)) / 14 * (2 * math.pi - 1.4); add(a, 1.35, a + r.uniform(-.35, .35), .45 + r.uniform(-.2, .25), .42 + .25 * r.random(), -.02, .038, .02, r.uniform(-.3, .3), 1.02, 1.14)
    for a, l, t in ((.3, .15, .5), (-.5, .17, .9), (1.2, .14, .4), (2.4, .18, .6), (-1.7, .16, .5), (3.3, .2, .7), (-2.5, .15, .8), (.9, .11, .2)):  # tufts on the crown
        b = ell(a, 1.25, 1.02); u = np.array([math.sin(a) * t, 1., math.cos(a) * t - .15]); u /= np.linalg.norm(u); lock(O, [b, b + u * l * .4, b + u * l * .8 + np.array([math.sin(a) * .02, -.005, 0]), b + u * l * 1.05 + np.array([math.sin(a) * .06, -.03, math.cos(a) * .03])], .036, .02, up=mid)
    for i in range(34):  # thin ones that go their own way
        a = r.uniform(.55, 2 * math.pi - .55); e = r.uniform(.5, 1.45); add(a, e, a + r.uniform(-.5, .5), e - r.uniform(.5, 1.3), .30 + .34 * r.random(), r.uniform(-.03, .04), .016, .009, r.uniform(-.5, .5), 1.05, 1.12)
    F = [(-.06, -.52, .43, .05, .040), (-.05, -.37, .50, .075, .044), (-.03, -.235, .585, .085, .043), (-.01, -.11, .60, .095, .041), (.01, .02, .655, .10, .039), (.03, .13, .57, .095, .043), (.05, .27, .55, .085, .044), (.07, .40, .47, .07, .043), (.09, .53, .38, .045, .040)]
    for i, (x0, x1, y1, z, wd) in enumerate(F):  # the fringe: points that stop at the brows, longer towards the temples
        k = abs(x1) ** 1.6; p = [(x0 * w, h * 1.02, d * .12), (x1 * w * .55, h * 1.14, d * .47), (x1 * w * .96, h * (.60 * y1 + .44), d * (.56 - .25 * k) + z * .55), (x1 * w * 1.02 + .02 * (1 if i % 2 else -1), h * y1, d * (.515 - .3 * k) + z * .35)]; lock(O, np.array(p) + np.array([0, 0, 0]) + np.outer([0, .1, .35, .8], W), wd, .017, up=mid, tone=1.03)
    for x0, x1, y1, z in ((-.02, -.30, .68, .125), (.02, .07, .76, .14), (.05, .33, .70, .12), (0, -.16, .74, .14)): lock(O, [(x0 * w, h * 1.06, d * .1), (x1 * w * .5, h * 1.19, d * .48), (x1 * w * .95, h * (.6 * y1 + .46), d * .55 + z * .5), (x1 * w * 1.15, h * y1, d * .5 + z * .5)], .027, .015, up=mid, tone=1.06)
    O['v'] = [v if v[1] > .19 or abs(v[0]) < .1 and v[2] > 0 else (v[0], .19 - (.19 - v[1]) * .22, v[2]) for v in O['v']]; me = bpy.data.meshes.new('hair'); me.from_pydata([tuple(v) for v in O['v']], [], O['f']); uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', np.array(O['uv']).ravel()); a = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); c = np.array(O['c'])[:, None] * np.array([[.80, .82, .87]]); a.data.foreach_set('color', np.concatenate([np.clip(c, 0, 1), np.ones((len(c), 1))], 1).ravel()); me.materials.append(hair_material()); me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool)); me.update(); return me
import weather
HAIR = []
def locks():
    if not HAIR: HAIR.append(hair()); HAIR[0].use_fake_user = True; HAIR[0].materials[0].use_fake_user = True
    return HAIR[0]
def bring(path, parent=None, skip=(), two=None):
    d = path if isinstance(path, dict) else json.load(open(path)); faces = {k: picture(d[k]['face'], k + '-face', 3.2) for k in ('hero', 'nell') if d.get(k)}; out = []; count = {}; pair = None if not two else {q['id']: q for q in two['things']} if two['things'] and 'id' in two['things'][0] else dict(enumerate(two['things'])) if len(two['things']) == len(d['things']) else None
    for q in d['things']: count[q['shape']] = count.get(q['shape'], 0) + 1
    for qi, q in enumerate(d['things']):
        if q['name'] in ('mane', 'nose') or q['who'] in skip or ('Basic' in q['look']['type'] and q['who'] != 'hero'): continue
        s = d['shapes'][q['shape']]; P = arr(s['p']).reshape(-1, 3); P = P * np.where(P[:, 2:3] < 0, (1., 1., .70), 1.).astype(np.float32) if q['who'] == 'hero' and q['look']['kind'] == 'rib' and len(P) > 900 else P; I = arr(s.get('i'), np.uint32); I = (I if I is not None else np.arange(len(P), dtype=np.uint32)).reshape(-1, 3); q['edge'] = s.get('e'); q['face'] = q['look']['side'] if count[q['shape']] == 2 and q['look']['side'] in (0, 1) and q['who'] in ('hero', 'um') and max(len(P), 0) > 200 else None; P = P if q['face'] is None or s.get('n') is None else P + arr(s['n']).reshape(-1, 3) * (-.0011 if q['face'] else .0011); me = bpy.data.meshes.new(q['who']); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.ravel()); me.loops.add(I.size); me.loops.foreach_set('vertex_index', I.ravel().astype(np.int32)); me.polygons.add(len(I)); me.polygons.foreach_set('loop_start', np.arange(0, I.size, 3)); flat = q['look']['map'] and not q['look']['kind'] and q['who'] in faces
        if s.get('uv') is not None: uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', arr(s['uv']).reshape(-1, 2)[I.ravel()].ravel())
        if s.get('e') is not None: me.attributes.new('edge', 'FLOAT', 'POINT').data.foreach_set('value', arr(s['e']))
        me.materials.append(faces[q['who']] if flat else picture(q['picture'], 'label') if q.get('picture') else material(q, False)); me.update(); me.validate()
        if s.get('n') is not None: me.normals_split_custom_set_from_vertices(arr(s['n']).reshape(-1, 3).tolist())
        o = bpy.data.objects.new(q['who'], me); o.matrix_world = Y @ M4(q['at']); bpy.context.scene.collection.objects.link(o); out.append(o)
        nx = (pair or {}).get(q.get('id', qi))
        if nx and nx['who'] == q['who']:
            s2 = two['shapes'].get(nx['shape']); weather.drive(o, Y @ M4(q['at']), Y @ M4(nx['at']))
            if s2 and len(s2['p']) == len(s['p']) and not np.array_equal(s2['p'], s['p']): P2 = arr(s2['p']).reshape(-1, 3); P1 = arr(s['p']).reshape(-1, 3); weather.moving(o, P + P2 - P1)
        if flat: o.visible_shadow = False; o.location += (o.matrix_world.to_3x3() @ Vector((0, 0, .0012)))
    if d.get('hero') and 'hero' not in skip: o = bpy.data.objects.new('hair', locks()); bpy.context.scene.collection.objects.link(o); weather.drive(o, Y @ M4(d['hero']['head']), Y @ M4((two if two and two.get('hero') else d)['hero']['head'])); out.append(o)
    return d, out
