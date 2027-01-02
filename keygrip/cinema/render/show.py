# What breaks out of the street on the beat: his name in stone, and the cobbles that jump when something hits the ground.
import math, numpy as np; import kit, weather as W
LETTERS = {'R': ('####.', '#...#', '####.', '#..#.', '#...#'), 'O': ('.###.', '#...#', '#...#', '#...#', '.###.'), 'K': ('#...#', '#..#.', '###..', '#..#.', '#...#')}
def name(word, t, step, at, wide=2.5, first=1.49, gap=.066, tall=.98):
    """Every letter falls out of the sky and is there. at: the middle of its foot, the camera looks towards -y."""
    c = wide / (6 * len(word) - 1); P, S, V = [], [], []; fall = lambda q, i: (max(0., first + i * gap - q) * 46, -.16 * math.exp(-(q - first - i * gap) * 16) * math.cos((q - first - i * gap) * 50) if q > first + i * gap else 0.)
    for i, l in enumerate(word):
        for r, row in enumerate(LETTERS[l]):
            for k, x in enumerate(row):
                if x != '#': continue
                for deep in (0, 1, 2):
                    for up in (0,): P.append((at[0] + wide / 2 - (i * 6 + k + .5) * c, at[1] - deep * c, at[2] + ((4 - r) + up + .5) * tall / 5)); S.append(i)
    m = len(P); P += [(x, y - 1.2 * c, z) for x, y, z in P[::3]]; S += S[:m:3]; P = np.array(P); S = np.array(S); size = np.tile((c * .985, c * .985, tall / 5 * .985), (len(P), 1)); size[m:] = (c * 1.45, c * .9, tall / 5 + c * .45); P[m:, 1] = at[1] - 3 * c; z = lambda q: np.array([sum(fall(q, i)) for i in range(len(word))])[S]; r = np.random.default_rng(4)
    if t < first - .22: return None
    o = kit.mesh('name', P + np.stack([0 * z(t), 0 * z(t), z(t)], 1), size, .012, [kit.tinted('lacquer', .30, coat=.5)], np.zeros(len(P), int), np.clip(np.where(np.arange(len(P))[:, None] < m, np.array((.52, .004, .006)) * r.normal(1, .08, (len(P), 1)), .002), 0, 1)); v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3).copy(); v[:, 2] += np.repeat(z(t + step) - z(t), 24); W.moving(o, v); return o
def cobbles(at, q, step, far=7.5, high=.62, seed=2, dark=1.):
    """A wave that runs through the street and lifts every stone once. q: seconds since the blow."""
    if q < 0 or q > 1.3: return None
    c = .335; n = int(far / c); x, y = np.meshgrid(np.arange(-n, n + 1), np.arange(-n, n + 1)); g = np.random.default_rng(seed); P = np.stack([x.ravel(), y.ravel()], 1) * c; d = np.hypot(P[:, 0], P[:, 1]); ok = (d < far) & (d > .75) & (np.abs(P[:, 0] + at[0]) < 2.75); P, d = P[ok], d[ok]; m = g.uniform(.55, 1.3, len(P)); tilt = g.normal(0, .16, (len(P), 2))
    def rise(q): r = .4 + far * 1.15 * (1 - math.exp(-2.5 * q)); return high * math.exp(-1.5 * q) * m * np.exp(-((d - r) / .55) ** 2)
    def put(q, V): u = rise(q); z = np.repeat(np.where(u > .03, u - c * .5, -c * 1.2), 24); k = np.repeat(np.minimum(1, u / .2), 24); lean = np.repeat(tilt, 24, 0); w = V.copy(); w[:, 2] += z + (V[:, 0] - np.repeat(P[:, 0] + at[0], 24)) * lean[:, 0] * k + (V[:, 1] - np.repeat(P[:, 1] + at[1], 24)) * lean[:, 1] * k; return w
    grey = np.array((.20, .19, .185)) * g.uniform(.5, 1.5, (len(P), 1)) * dark; o = kit.mesh('cobbles', np.concatenate([P + np.array(at)[None, :2], np.zeros((len(P), 1))], 1), c * .97, .022, [kit.tinted('cobble', .5, coat=.3)], np.zeros(len(P), int), grey); v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3); W.moving(o, put(q + step, v), put(q, v)); return o
def hanging(hero, k, many=1700, seed=6):
    """Rain that has stopped in the air around him: fat drops, close enough to walk through."""
    g = np.random.default_rng(seed); a = g.uniform(0, 2 * math.pi, many); r = 1.5 + 6. * g.random(many) ** 1.05; P = np.stack([hero.x + np.cos(a) * r, hero.y + np.sin(a) * r, g.uniform(.1, 4.4, many)], 1); s = g.uniform(.008, .020, many) * k; L = np.zeros_like(P); L[:, 2] = s * g.uniform(.3, 1.6, many); import town; W.drops('hanging', P, P + L, s, town.water())
def bring(shot, t, step, hero):
    if shot == 'street': name('ROOK', t, step, (hero.x + .03, hero.y - 1.5, 1.70), 1.98, tall=1.20)
    elif shot == 'snap': cobbles((hero.x, hero.y), t - .1, step, high=.42, dark=.55); t > .16 and hanging(hero, 1.)
    elif shot == 'iknow': hanging(hero, 1.)
    elif shot == 'turn': hanging(hero, 1.); cobbles((-.05, 2.75), t - 1.85, step, 6., .5)
    elif shot == 'hides': cobbles((hero.x, hero.y), t - .68, step, 8.5, .4, 5)
