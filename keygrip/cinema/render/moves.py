# How the camera moves. The world loses its mind, he never does: before every dry line of his the camera stops dead.
# Blender's axes: he stands at (0, 2.2), the sea is at +y, the town at -y. Time runs in beats of the song.
import math; from mathutils import Vector, noise
BEAT = 60 / 115.83; R = math.radians
# around him:  beat, angle (0 in front of him, + to his left), height angle, distance, aim beside his head (x, y, z), field of view, roll, how it gets there
# through the air:  beat, eye, aim, field of view, roll, how it gets there
AROUND = {
    'street': [(0, 8, 84, 8.6, (0, 0, -.5), 52, 40, 'l'), (1.15, 14, 30, 3.3, (0, 0, -.30), 48, 7, 'i'), (1.9, 12, -5, 2.7, (.0, 0, -.22), 50, -3, 'o'), (3.1, 4, -6, 3.5, (.02, 0, .22), 45, 0, 'c'), (5, -7, -5, 3.3, (.02, 0, .24), 44, 0, 'l')],
    'umbrella': [(0, 62, -14, 1.25, (.15, .1, -.55), 50, 14, 'l'), (1.1, 30, 2, 1.22, (.20, 0, -.22), 44, 3, 'o'), (3, 14, 6, 1.22, (.20, 0, .12), 38, -2, 'c')],
    'never': [(0, -62, -9, 2.1, (0, 0, .02), 44, -9, 'l'), (1.6, -18, 0, 2.0, (0, 0, .12), 38, 2, 'o'), (4, 10, 4, 1.62, (0, 0, .18), 36, 0, 'c')],
    'last': [(0, 2, 3, 2.3, (0, 0, .18), 34, 0, 'l'), (2.7, 2, 2, 1.0, (.02, 0, .18), 38, 2, 's'), (4, 3, 2, .36, (.08, 0, .20), 42, 9, 'i')],
    'me': [(0, 9, 2, 2.15, (0, 0, .06), 36, 0, 'l'), (2, 9, 2, 2.10, (0, 0, .06), 36, 0, 'l')],
    'okay': [(0, -32, -4, 2.15, (.02, 0, .05), 37, 0, 'l'), (3, -32, -4, 2.08, (.02, 0, .05), 37, 0, 'l')],
    'notfor': [(0, 15, 0, 2.05, (.07, 0, .06), 38, 0, 'l'), (3, 15, 0, 1.98, (.07, 0, .06), 38, 0, 'l')],
    'sure': [(0, 3, -4, 1.9, (0, 0, .16), 38, 0, 'l'), (2.45, 3, -2, 1.22, (0, 0, .17), 34, 0, 's'), (3, 3, -1, .62, (.13, 0, .19), 24, -10, 'i')],
    'snap': [(0, 4, -14, 1.5, (.05, 0, .15), 74, 0, 'l'), (.55, 0, -7, 3.9, (0, 0, .12), 52, 0, 'o'), (1.35, -128, -6, 4.1, (0, 0, .55), 60, -7, 'i'), (2.5, -190, -9, 4.3, (0, 0, 1.0), 70, 4, 'l'), (3.5, -350, -6, 3.6, (0, 0, .12), 48, 0, 'c'), (4, -360, -6, 3.3, (0, 0, .08), 45, 0, 'l')],
    'turn': [(0, 20, 4, 3.7, (-.1, 0, -.05), 46, 0, 'l'), (.55, 24, 4, 3.8, (-.12, 0, -.12), 48, -6, 'c'), (3.1, 38, 9, 3.5, (-.18, .1, -.30), 52, 168, 'c'), (3.55, 38, 4, 3.0, (-.2, .1, -.42), 55, 180, 'o'), (5, 30, 3, 2.85, (-.2, .1, -.40), 54, 180, 'l')],
    'iknow': [(0, -12, -1, 2.05, (-.06, 0, .10), 37, 0, 'l'), (2.3, -12, -1, 1.98, (-.06, 0, .10), 37, 0, 'l'), (3, -5, 0, .60, (0, 0, .17), 34, 24, 'i')],
    'pour': [(0, 78, 56, 7.6, (-.3, -.3, .6), 74, 34, 'l'), (.8, 24, 18, 4.5, (-.25, 0, .30), 68, 12, 'o'), (2.35, -26, -4, 3.3, (-.25, 0, .30), 66, -9, 'c'), (3, -46, -7, 2.9, (-.25, 0, .38), 72, -20, 'i')],
    'cling': [(0, -36, 18, 3.3, (-.35, 0, -.05), 56, -16, 'l'), (2, -14, 4, 2.2, (-.35, 0, -.20), 46, 5, 'o')],
    'earth': [(0, 3, 0, 8.6, (-.45, -.4, .75), 34, 0, 'l'), (.35, 4, -1, 7.2, (-.45, -.4, .72), 40, -5, 'o'), (2, 9, -6, 3.5, (-.34, -.3, .42), 72, 9, 's')],
    'jupiter': [(0, 10, -4, 8.4, (-.45, -.4, .78), 36, 12, 'l'), (1, 3, -7, 3.7, (-.34, -.3, .46), 72, -7, 's')],
    'sun': [(0, 0, 3, 8.8, (-.45, -.4, .75), 36, -13, 'l'), (1, 8, -7, 3.6, (-.34, -.3, .44), 74, 8, 's')],
    'galaxy': [(0, 9, -3, 9.0, (-.45, -.4, .78), 37, 22, 'l'), (1, 4, -8, 3.6, (-.34, -.3, .48), 76, -14, 's')],
    'nothing': [(0, 2, 0, 3.0, (-.15, 0, -.15), 36, 0, 'l'), (2, -4, 2, 8.0, (-.15, 0, -.05), 36, 0, 'c')],
    'shut': [(0, 9, 0, 2.5, (0, 0, .02), 42, 0, 'l'), (1, 9, 0, 2.45, (0, 0, .02), 42, 0, 'l'), (1.35, 9, -3, 3.9, (0, 0, .0), 44, 0, 'o'), (3, 2, -4, 3.5, (0, 0, .0), 44, 0, 'c')],
    'hiccup': [(0, -14, 2, 3.3, (-.12, 0, .16), 42, 0, 'l'), (4, 12, 5, 2.75, (-.12, 0, .24), 41, 0, 'c')],
    'idont': [(0, 5, 1, 2.3, (0, 0, .16), 36, 0, 'l'), (3, 3, 1, 1.5, (0, 0, .18), 34, 0, 's')],
    'tears': [(0, 10, -7, 2.3, (-.04, 0, .12), 42, -5, 'l'), (1.2, 6, -3, 2.9, (-.04, 0, .18), 41, 0, 'o'), (6, -8, 3, 3.6, (-.04, 0, .22), 41, 0, 'c')],
    'again': [(0, -9, -1, 3.35, (.02, 0, -.10), 37, 0, 'l'), (2.3, 2, 2, 3.2, (.02, 0, -.10), 38, 0, 'c'), (3.5, 8, 70, 6.6, (0, 0, -.4), 48, 26, 'c'), (4, 8, 84, 8.6, (0, 0, -.5), 52, 40, 'l')],
}
AIR = {
    'rise': [(0, (1.6, -6.4, .5), (.1, 8., .9), 76, 12, 'l'), (1.5, (1.8, -9.8, 1.0), (.2, 20., 3.2), 66, 3, 'o'), (4, (1.2, -12.2, 2.9), (.2, 26., 9.2), 58, -3, 'c')],
    'who': [(0, (-5.5, 3.5, 1.5), (.5, 30., 12.), 82, -24, 'l'), (1.0, (-2.4, 13.5, 7.0), (0., 41., 17.), 62, -5, 'o'), (3, (-1.4, 16.8, 9.3), (0., 41., 17.0), 57, 3, 'c')],
    'hides': [(0, (2.3, -1.3, .35), (.2, 20., 5.0), 74, -11, 'l'), (1.0, (1.1, -1.5, .6), (0., 26., 6.5), 66, 0, 'o'), (4, (-.9, -2.1, .8), (0., 26., 6.9), 64, 5, 'c')],
    'wave': [(0, (-.5, -2.2, .35), (.1, 10., 1.6), 78, 9, 'l'), (1.1, (-.9, -7.6, 1.3), (.4, 20., 5.2), 60, -3, 'o'), (3, (-1.2, -12.2, 3.3), (.5, 20., 7.2), 54, 5, 'c')],
    'open': [(0, (1.4, .3, 1.9), (.3, 26., 9.5), 84, 17, 'l'), (.8, (-.5, -1.7, .9), (.3, 26., 8.2), 66, 0, 'o'), (3, (-1.1, -2.6, .7), (.3, 26., 8.6), 62, -6, 'c')],
    'openit': [(0, (3.5, 3., 5.), (0., 41., 18.), 80, 20, 'l'), (.9, (.4, 11., 11.), (0., 41., 17.2), 58, 2, 'o'), (3, (-.4, 16.5, 12.), (0., 41., 17.4), 56, -5, 'c')],
    'upside': [(0, (1.3, -.15, .95), (-.35, 14., 3.3), 62, 180, 'l'), (1.35, (1.3, -.25, .95), (-.35, 14., 3.3), 60, 174, 'l'), (2.3, (1.2, -.6, .95), (-.35, 14., 3.5), 64, -7, 'c'), (2.75, (1.2, -.6, .95), (-.35, 14., 3.5), 62, 0, 'o'), (4, (1.1, -.9, .95), (-.35, 14., 3.5), 61, 0, 'l')],
    'witness': [(0, (3.5, -3.0, .6), (3.8, -6.2, .9), 66, 20, 'l'), (1, (3.15, -4.3, .8), (3.8, -6.2, .80), 42, -8, 'o')],
    'bend': [(0, (-3.0, -5.6, .45), (.1, 9., 2.6), 84, -20, 'l'), (1.2, (-1.2, -3.0, .85), (.1, 9., 4.2), 68, -4, 'o'), (3, (-.55, -1.9, 1.1), (.1, 9., 5.0), 72, 12, 's')],
    'waitwait': [(0, (1.5, -3.4, .8), (-.1, 14., 4.6), 42, 7, 'l'), (2, (.95, -.1, 1.05), (-.1, 14., 2.9), 84, -9, 's')],
    'hat': [(0, (.25, -2.2, 1.0), (.02, -5.2, 1.15), 46, -5, 'l'), (.5, (.55, -3.05, 1.42), (.02, -5.2, 1.34), 40, 0, 'o'), (1.5, (.55, -3.05, 1.42), (.02, -5.2, 1.36), 40, 0, 'l'), (1.8, (.40, -3.6, 1.62), (.02, -5.2, 1.64), 37, 3, 'o'), (3, (.38, -3.7, 1.62), (.02, -5.2, 1.64), 37, 3, 'l')],
    'tiny': [(0, (.9, 4.2, 1.35), (-.02, 2.75, 1.62), 42, 7, 'l'), (1.1, (.35, 4.1, 1.60), (-.02, 2.75, 1.66), 37, 0, 'o'), (4, (-.25, 3.85, 1.70), (-.02, 2.75, 1.66), 36, -2, 'c')],
    'tag': [(0, (.5, 4.5, 1.75), (.02, 2.75, 1.66), 40, -6, 'l'), (.9, (.14, 4.0, 1.58), (.02, 2.75, 1.60), 35, 0, 'o'), (3, (.08, 3.65, 1.55), (.02, 2.75, 1.57), 34, 0, 'c')],
}
# What carries the eye over the cut into a shot: a whip to a side, up or down, a crash through the lens, a spin. A shot that is not here is cut hard.
CUT = {'umbrella': 'L', 'never': 'X', 'rise': 'X', 'who': 'U', 'me': 'D', 'hides': 'R', 'okay': 'L', 'wave': 'X', 'open': 'L', 'notfor': 'R', 'openit': 'U', 'sure': 'D', 'click': 'X', 'snap': 'X', 'iknow': 'L', 'pour': 'X', 'witness': 'R', 'bend': 'X', 'waitwait': 'X', 'cling': 'S', 'earth': 'X', 'jupiter': 'S', 'sun': 'Z', 'galaxy': 'S', 'hat': 'R', 'hiccup': 'L', 'tiny': 'X', 'tag': 'U', 'tears': 'D'}
NEXT = {}
# How much every beat of the song kicks the lens, and the blows that shake it: second, strength.
KICK = {'rise': .5, 'who': .7, 'hides': .8, 'wave': 1., 'open': .9, 'openit': 1., 'snap': .6, 'turn': .5, 'pour': 1.5, 'witness': 1.5, 'bend': 1.5, 'waitwait': 1.4, 'cling': 1., 'earth': 1.2, 'jupiter': 1.2, 'sun': 1.2, 'galaxy': 1.2, 'idont': .5, 'tag': .5, 'tears': .5}
BLOW = {'rise': [(1.55, .8)], 'who': [(.1, 1.)], 'hides': [(.1, .9), (1.0, .7)], 'wave': [(.5, .7)], 'open': [(.1, 1.)], 'openit': [(.1, 1.1)], 'snap': [(.1, 1.6)], 'turn': [(1.85, 1.3)], 'pour': [(0., 1.8), (1.03, .7)], 'witness': [(0., 1.)], 'bend': [(0., 1.), (1.03, .8)], 'waitwait': [(0., 1.), (.52, 1.)], 'cling': [(0., .8)], 'earth': [(0., 1.5)], 'jupiter': [(0., 1.5)], 'sun': [(0., 1.7)], 'galaxy': [(0., 1.9)], 'shut': [(.52, .6)], 'hat': [(.78, .5)]}
RUSH = {'hides': .35, 'who': .3, 'open': .4, 'openit': .45, 'pour': .5, 'witness': .5, 'bend': .5, 'waitwait': .6, 'cling': .4, 'wave': .25, 'rise': .15}  # a hand that can hardly hold the camera
EASE = {'l': lambda k: k, 'o': lambda k: 1 - (1 - k) ** 3.2, 'i': lambda k: k ** 2.4, 'c': lambda k: .12 * k + .88 * k * k * (3 - 2 * k), 's': lambda k: .35 * k + .65 * k * k}
def flat(k): return [x for q in k[1:-1] for x in (q if isinstance(q, tuple) else (q,))]
def along(keys, b):
    b = min(max(b, 0), keys[-1][0] + .4); i = 0
    while i + 2 < len(keys) and b > keys[i + 1][0]: i += 1
    p, q = keys[i], keys[i + 1]; k = (b - p[0]) / (q[0] - p[0]); k = EASE[q[-1]](min(k, 1)) + max(0, k - 1) * (1. if q[-1] in 'ls' else .1); return [x + (y - x) * k for x, y in zip(flat(p), flat(q))]
def wob(t, s): return noise.noise(Vector((t, s * 7.13, 3.1)))
def view(shot, t, whole, hero, base):
    """Where the lens is at the second t of the shot. base: (eye, aim, field of view, roll) as the film has it."""
    b = t / BEAT; eye, at, fov, roll = base; roll = math.degrees(roll or 0)
    if shot in AROUND: az, el, far, x, y, z, fov, roll = along(AROUND[shot], b); at = hero + Vector((x, y, z)); az, el = R(az), R(el); eye = at + far * Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))); eye.z = max(eye.z, .10)
    elif shot in AIR: ex, ey, ez, ax, ay, a3, fov, roll = along(AIR[shot], b); eye, at = Vector((ex, ey, ez)), Vector((ax, ay, a3))
    yaw = pitch = 0.; cut, nxt = CUT.get(shot), NEXT.get(shot); fast = 0.
    for kind, k, way in ((cut, max(0., 1 - t * 24 / 5.5) ** 2.3, -1), (nxt, max(0., 1 - (whole - t) * 24 / 4.) ** 2., 1)):
        if not kind or not k: continue
        fast = max(fast, k ** .5)
        if kind in 'LR': yaw += way * k * (58 if kind == 'L' else -58); roll += way * k * 8
        elif kind in 'UD': pitch += way * k * (48 if kind == 'U' else -48)
        elif kind == 'S': roll += way * k * 100; fov *= 1 + (.25 * k if way < 0 else -.3 * k)
        elif kind == 'Z': roll -= way * k * 100; fov *= 1 + (.25 * k if way < 0 else -.3 * k)
        elif kind == 'X': fov = min(125, fov * (1 + .8 * k)) if way < 0 else fov * (1 - .55 * k)
    beat = b - math.floor(b); fov *= 1 - .045 * KICK.get(shot, 0) * math.exp(-beat * 4.2); still = shot in ('me', 'okay', 'notfor', 'iknow', 'click', 'nothing'); hand = .07 if still else .26
    yaw += hand * wob(t * .9, 1); pitch += hand * wob(t * .8, 2); roll += hand * wob(t * .7, 3); q = RUSH.get(shot, 0); yaw += q * wob(t * 7, 4); pitch += q * wob(t * 7.7, 5); roll += q * 1.3 * wob(t * 6, 6)
    for at_, hit in BLOW.get(shot, ()):
        if t >= at_: e = hit * math.exp(-(t - at_) * 5.5); yaw += 2.6 * e * wob(t * 21, 8); pitch += 2.6 * e * wob(t * 23, 9) + .7 * e * math.cos((t - at_) * 38); roll += 3.2 * e * wob(t * 17, 10)
    d = at - eye; far = d.length; from mathutils import Matrix; side = d.cross(Vector((0, 0, 1))).normalized(); d = Matrix.Rotation(R(pitch), 3, side) @ (Matrix.Rotation(R(yaw), 3, 'Z') @ d); return eye, eye + d, fov, R(roll), fast
def chain(order):
    """Every shot learns what the next cut is, so that it can lean into it."""
    for a, b in zip(order, order[1:]): NEXT[a] = CUT.get(b)
