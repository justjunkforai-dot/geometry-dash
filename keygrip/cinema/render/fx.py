# Motion graphics on top of the picture, on the beat: frames of ink on the two drops, rings that bend the picture, lines of speed, colours that come apart. Only numpy.
import os, json, math, numpy as np; D = os.path.dirname(os.path.abspath(__file__)) + '/'; BEAT = 60 / 115.83; FPS = 24
def sample(a, y, x):
    h, w = a.shape[:2]; y, x = np.clip(y, 0, h - 1.001), np.clip(x, 0, w - 1.001); i, j = y.astype(np.int32), x.astype(np.int32); f, g = (y - i)[..., None].astype(np.float32), (x - j)[..., None].astype(np.float32); return (a[i, j] * (1 - g) + a[i, j + 1] * g) * (1 - f) + (a[i + 1, j] * (1 - g) + a[i + 1, j + 1] * g) * f
def scaled(c, k, cy=.5, cx=.5):
    """One colour of the picture, a little larger."""
    h, w = c.shape; y = np.clip(((np.arange(h) / h - cy) / k + cy) * h, 0, h - 1).round().astype(int); x = np.clip(((np.arange(w) / w - cx) / k + cx) * w, 0, w - 1).round().astype(int); return c[y][:, x]
def split(a, e, cy=.5, cx=.5): return np.stack([scaled(a[..., 0], 1 + e, cy, cx), a[..., 1], scaled(a[..., 2], 1 + e * .5, cy, cx)], 2) if e > 6e-4 else a
def polar(h, w, cy, cx): y, x = np.mgrid[0:h, 0:w].astype(np.float32); y, x = y / w - cy * h / w, x / w - cx; return np.hypot(y, x), np.arctan2(y, x)
def rays(h, w, cy, cx, seed, many=150, inner=.34, thick=.5):
    """Lines that run towards one point, thin at its side."""
    r, a = polar(h, w, cy, cx); g = np.random.default_rng(seed); n = many; u = ((a / (2 * math.pi) + .5) * n) % n; i = u.astype(int) % n; on = g.random(n) < .55; wide, start, v = g.uniform(.10, thick, n), g.uniform(inner, inner + .45, n), g.uniform(.5, 1, n); near = 1 - np.abs(u - i - .5) * 2; q = np.clip((r - start[i]) / .5, 0, 1); return np.clip((near - (1 - wide[i] * (.25 + q))) * 9, 0, 1) * on[i] * v[i] * np.clip(q * 6, 0, 1)
def ring(a, cy, cx, r, wide, power):
    """A wave that runs through the air and bends what is behind it."""
    h, w = a.shape[:2]; d, g = polar(h, w, cy, cx); q = (d - r) / wide; k = np.exp(-q * q) * q * power * w; edge = np.exp(-(q * 1.6) ** 2)[..., None] * min(.35, power * 7); y, x = np.mgrid[0:h, 0:w].astype(np.float32); s, c = np.sin(g), np.cos(g); o = sample(a, y + s * k, x + c * k); o[..., 0] = sample(a[..., :1], y + s * k * 1.35, x + c * k * 1.35)[..., 0]; return o + edge * .45 * np.array((.75, .85, 1.), np.float32)
def ink(a, cy, cx, seed, dark):
    """One frame as if a brush had drawn it."""
    h, w = a.shape[:2]; l = a @ np.array((.3, .59, .11), np.float32); lo, hi = np.percentile(l, (35, 88)); v = np.clip((l - lo) / max(hi - lo, .05) * 1.7 - .35, 0, 1); v = v if dark else 1 - v; line = rays(h, w, cy, cx, seed, 110, .26, .9); v = np.maximum(v, line) if dark else np.minimum(v, 1 - line); return np.repeat(v[..., None], 3, 2) * np.array((1., .97, .97) if dark else (1., 1., 1.), np.float32)
def streak(a, power):
    """Bright lights draw a long thin line to both sides."""
    h, w = a.shape[:2]; k = max(1, w // 270); s = a[:h // k * k, :w // k * k].reshape(h // k, k, w // k, k, 3).mean((1, 3)); hot = np.clip(s.mean(2) - .80, 0, 1) * 4; r = max(2, int(s.shape[1] * .22)); c = np.cumsum(np.pad(hot, ((0, 0), (r + 1, r))), 1); b = (c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1); b = np.repeat(np.repeat(b, k, 0), k, 1); o = np.zeros((h, w), np.float32); o[:b.shape[0], :b.shape[1]] = b; return a + np.minimum(o * power, .5)[..., None] * np.array((.35, .62, 1.), np.float32)
FILM = {}
def film():
    b = 0
    for s, n in json.load(open(D + 'beats.json')).items(): FILM[s] = b; b += n
    FILM['end'] = b
KICK = [('rise', 'me', .4), ('hides', 'okay', .5), ('wave', 'notfor', .6), ('openit', 'sure', .8), ('snap', 'iknow', .5), ('pour', 'nothing', 1.), ('idont', 'tears', .3)]
RINGS = [('snap', .1, .36, .5, 1.), ('turn', 1.85, .66, .60, .8), ('pour', 0., .70, .55, 1.1), ('earth', .08, .60, .6, .8), ('jupiter', .04, .60, .6, .7), ('sun', .04, .60, .6, .9), ('galaxy', .04, .60, .6, 1.), ('hides', .1, .30, .5, .7), ('openit', .1, .36, .5, .9), ('shut', .52, .45, .5, .5)]
LINES = [('openit', 0., .5, .7), ('pour', 0., .9, 1.), ('bend', 0., .5, .8), ('waitwait', 0., 1., .6), ('earth', 0., .6, 1.), ('jupiter', 0., .5, 1.), ('sun', 0., .5, 1.), ('galaxy', 0., .5, 1.), ('snap', .1, .35, .8)]
INK = [('snap', .1, .40, .5, False), ('pour', 0., .62, .55, True)]
LOOK = {**dict.fromkeys(('street', 'umbrella', 'never', 'last', 'shut', 'hat', 'hiccup', 'tiny', 'idont', 'tag', 'tears', 'again'), (.055, 1.22, 1.34)), **dict.fromkeys(('who', 'hides', 'openit', 'open', 'wave', 'upside', 'waitwait'), (.03, 1.30, 1.30, .74)), 'cling': (.03, 1.2, 1.2, .74), 'snap': (.022, 1.16, 1.2, .92), 'galaxy': (.02, 1.10, 1.45)}
def grade(a, shot):
    """Black that is black, colours that are colours: below which grey everything is black, how steep, how colourful."""
    low, steep, colour, *light = LOOK.get(shot, (.022, 1.14, 1.16)); a = np.clip((a - low) / (1 - low), 0, 1); a = a ** (1 / light[0]) if light else a; m = a @ np.array((.25, .62, .13), np.float32); q = np.clip(m, 1e-4, 1); p = .40; v = np.where(q < p, p * (q / p) ** steep, 1 - (1 - p) * ((1 - q) / (1 - p)) ** steep); a = a * (v / q)[..., None]; m = v[..., None]; return np.clip(m + (a - m) * (1 + (colour - 1) * (1 - np.clip(m * 1.15 - .3, 0, 1))), 0, 1).astype(np.float32)
def graphics(a, n):
    """a: the finished picture, 0..1. n: its number in the film."""
    FILM or film(); a = grade(a.astype(np.float32), [s for s, b in FILM.items() if b * BEAT <= n / FPS + 1e-6][-1]); T = n / FPS; b = T / BEAT; h, w = a.shape[:2]; at = lambda s: FILM[s] * BEAT
    for s, dt, cy, cx, dark in INK:
        k = n - math.ceil((at(s) + dt) * FPS - .01)
        if k in (0, 1): return ink(a, cy, cx, n, dark if k == 0 else not dark)
    for s, dt, cy, cx, p in RINGS:
        q = T - at(s) - dt
        if 0 <= q < .55: a = ring(a, cy, cx, .05 + 2.3 * q ** .8, .10 + .12 * q, .045 * p * (1 - q / .55) ** 1.3)
    for s, dt, long, p in LINES:
        q = T - at(s) - dt
        if 0 <= q < long: a = a + (rays(h, w, .48, .5, n * 7 + 3, 170, .40, .30) * p * (1 - q / long) ** .7 * .75)[..., None]
    if FILM['rise'] <= b < FILM['nothing']: a = streak(a, 1.1)
    for s, e, p in KICK:
        if FILM[s] <= b < FILM[e]: a = split(a, .020 * p * math.exp(-(b - math.floor(b)) * 5))
    for s in ('snap', 'pour', 'earth', 'sun', 'galaxy'): q = T - at(s) - (.1 if s == 'snap' else 0.); a = a + (.55 if s in ('snap', 'pour') else .32) * math.exp(-q * 11) * (q >= 0) if q < .5 else a
    return np.clip(a, 0, 1)
if __name__ == '__main__':
    import sys; from PIL import Image; import post  # fx.py <folder> <out folder> <picture> ...
    os.makedirs(D + sys.argv[2], exist_ok=True); [Image.fromarray((graphics(post.lens(np.asarray(Image.open(f'{D}{sys.argv[1]}/{f}').convert('RGB')) / 255., int(f[:5])), int(f[:5])) * 255).astype(np.uint8)).save(f'{D}{sys.argv[2]}/{f}') for f in sys.argv[3:]]
