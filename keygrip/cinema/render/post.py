# The lens: light that spills over its edge, a darker rim, a breath of colour at the sides and grain. Only numpy, so that it also runs inside Blender.
import numpy as np
def blur(a, r):
    """Three box blurs are a soft one."""
    for _ in range(3):
        for ax in (0, 1): p = [(0, 0)] * 3; p[ax] = (r + 1, r); c = np.cumsum(np.pad(a, p, mode='edge'), ax); n = c.shape[ax]; a = (np.take(c, range(2 * r + 1, n), ax) - np.take(c, range(0, n - 2 * r - 1), ax)) / (2 * r + 1)
    return a
def small(a, k): h, w = a.shape[0] // k * k, a.shape[1] // k * k; return a[:h, :w].reshape(h // k, k, w // k, k, 3).mean((1, 3))
def big(a, h, w): y, x = np.linspace(0, a.shape[0] - 1, h), np.linspace(0, a.shape[1] - 1, w); i, j = y.astype(int), x.astype(int); f, g = (y - i)[:, None, None], (x - j)[None, :, None]; I, J = np.minimum(i + 1, a.shape[0] - 1), np.minimum(j + 1, a.shape[1] - 1); return (a[i][:, j] * (1 - g) + a[i][:, J] * g) * (1 - f) + (a[I][:, j] * (1 - g) + a[I][:, J] * g) * f
def lens(a, seed=0, bloom=.55, rim=.28, grain=.016, over=.72):
    """a: height x width x 3, 0..1 as shown on a screen."""
    h, w = a.shape[:2]; a = a.astype(np.float32); hot = np.clip(a.max(2, keepdims=True) - over, 0, 1) / (1 - over) * a; k = max(1, h // 320); s = small(hot, k); g = sum(q * big(blur(s, max(1, int(r * s.shape[0] / 320))), h, w) for r, q in ((2, .45), (7, .35), (20, .30))); a = 1 - (1 - a) * (1 - np.clip(g * bloom, 0, 1)); y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]; q = np.clip(x ** 2 * .45 + y ** 2 * .62, 0, 1.2)[..., None]; a = a * (1 - rim * q ** 1.6); d = max(1, round(w / 900)); e = q[..., 0] > .35; c = a.copy(); c[..., 0] = np.where(e, np.roll(a[..., 0], d, 1), a[..., 0]); c[..., 2] = np.where(e, np.roll(a[..., 2], -d, 1), a[..., 2]); r = np.random.default_rng(seed); n = r.normal(0, grain, (h, w, 1)).astype(np.float32); return np.clip(c + n * np.minimum(1, c.mean(2, keepdims=True) * 7 + .08) * (1 - .6 * c.mean(2, keepdims=True)), 0, 1)
if __name__ == '__main__':
    import sys; from PIL import Image; [Image.fromarray((lens(np.asarray(Image.open(f).convert('RGB')) / 255., 1) * 255).astype(np.uint8)).save(f.replace('.png', '-post.png')) for f in sys.argv[1:]]
