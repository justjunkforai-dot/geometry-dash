# Things that come apart: every block flies on its own line, and the same numbers run backwards put the town together again.
import numpy as np, math, kit
def turn(axis, a):
    """Rotation matrices (n,3,3) around unit axes."""
    x, y, z = axis.T; c, s = np.cos(a), np.sin(a); C = 1 - c; return np.stack([np.stack([c + x * x * C, x * y * C - z * s, x * z * C + y * s], 1), np.stack([y * x * C + z * s, c + y * y * C, y * z * C - x * s], 1), np.stack([z * x * C - y * s, z * y * C + x * s, c + z * z * C], 1)], 1)
def ease(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
class Apart:
    """Holds a mesh made by kit.mesh and moves its cubes without building it again."""
    def __init__(self, obj, P, seed=1):
        self.o = obj; me = obj.data; n = len(P); self.P = np.asarray(P, float); v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', v); self.off = v.reshape(n, 24, 3) - self.P[:, None]; r = np.random.default_rng(seed); a = r.normal(size=(n, 3)); self.axis = a / np.linalg.norm(a, axis=1)[:, None]; self.r = r.random((n, 4))
    def set(self, Q, angle, scale):
        R = turn(self.axis, angle); V = np.einsum('nij,nkj->nki', R, self.off) * scale[:, None, None] + Q[:, None]; self.o.data.vertices.foreach_set('co', V.ravel()); self.o.data.update()
    def drain(self, t, mouth, slow=.34, speed=1., arms=1.5, hold=None, eye=None, mark=None, bands=5, thin=0.):
        """At second t: blocks let go in a wave that runs out from the mouth, rise, and run down a funnel into it, faster the closer they get. slow: seconds per metre."""
        mouth = np.asarray(mouth, float); D = self.P - mouth; d = np.hypot(D[:, 0], D[:, 1]) + 1e-6; r = self.r; wait = d * slow + r[:, 0] * .8 + np.maximum(0, 3.4 - self.P[:, 2]) * .07 * (self.P[:, 2] > .2)
        if hold is not None: wait = wait + hold
        k = np.clip((t - wait) * speed / (1.3 + d * .10), 0, 1); e = k ** 1.7; R = d * (1 - e) ** 1.2; a0 = np.arctan2(D[:, 1], D[:, 0]); step = 2 * math.pi / bands; a0 = a0 + (np.round(a0 / step) * step - a0) * .8 * ease(k * 2.2); a = a0 + arms * np.log((d + .35) / (R + .35)) + .5 * e; cone = mouth[2] + .1 + 1.12 * R ** .86 * (.7 + .6 * r[:, 1]); b = ease(k * 1.7); z = self.P[:, 2] * (1 - b) + cone * b + np.sin(np.pi * np.clip(k * 1.25, 0, 1)) * (.5 + 1.1 * r[:, 2]) * (1 + .05 * d)
        Q = np.stack([mouth[0] + R * np.cos(a), mouth[1] + R * np.sin(a), z], 1); tremble = np.clip((t - wait + .5) / .5, 0, 1) * (k <= 0); Q += (tremble * .05)[:, None] * np.sin(t * 60 + r[:, :3] * 40) + (tremble * .10)[:, None] * np.array([0, 0, 1]) * r[:, 3:4]; self.k = k
        show = np.ones(len(Q))
        if eye is not None:  # nothing flies through the lens or stands between it and him
            A, B = np.asarray(eye, float), np.asarray(mark, float); u = np.clip(((Q - A) @ (B - A)) / ((B - A) @ (B - A)), 0, .93); gap = np.linalg.norm(Q - A - u[:, None] * (B - A), axis=1); show = np.clip((gap - .95 - .5 * u) / .55, 0, 1) * np.clip((np.linalg.norm(Q - A, axis=1) - 3.6) / 1.2, 0, 1); show = np.where(k > 0, show, (show > .5) * 1.)
        show = np.where((k > 0) & (np.modf(r[:, 0] * 97.3)[0] < thin), 0., show)
        self.set(Q, k ** .8 * (1.5 + 6 * r[:, 3]), np.clip(R / 1.7, .07, 1) ** .75 * (k < 1) * show); return Q
def ribbons(mouth, t, n=5200, seed=3, reach=9.):
    """Water on its way down the same funnel, drawn as drops that run together into bands."""
    r = np.random.default_rng(seed); arm = r.integers(0, 7, n); ph = (r.random(n) + t * .55) % 1; R = reach * (1 - ph) ** 1.35 + .05; a = arm * 2 * math.pi / 7 + 1.9 * np.log((reach + .35) / (R + .35)) + r.normal(0, .05, n) + t * 1.4; z = mouth[2] + .08 + 1.35 * R ** .9 * (1 + .12 * np.sin(arm * 2.)) + r.normal(0, .03, n) * (1 + R * .5); P = np.stack([mouth[0] + R * np.cos(a), mouth[1] + R * np.sin(a), z], 1); return P, np.clip(.010 + .010 * r.random(n) * (1 + R * .35), .008, .06)
