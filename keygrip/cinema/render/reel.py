# What the page drew, read back: every frame of a shot as the moment that stage.py builds.
import json, os, numpy as np; D = os.path.dirname(os.path.abspath(__file__)) + '/reel/'
class Reel:
    def __init__(self, shot, folder=D):
        z = np.load(f'{folder}{shot}.npz', allow_pickle=False); m = json.loads(z['meta'].tobytes()); self.meta = m; self.things, self.frames = m['things'], m['frames']; self.n, self.a, self.long = m['n'], m['a'], m['to'] - m['from']; self.at = z['at'].transpose(2, 1, 0); cuts, blob = z['cuts'], z['faces'].tobytes(); self.faces = [blob[cuts[i]:cuts[i + 1]] for i in range(len(cuts) - 1)]; self.still, self.moves = {}, {}
        for k in z.files:
            if k[0] not in 'pmnuei' or not k[1:].isdigit(): continue
            s = self.still.setdefault(int(k[1:]), {}); v = z[k]
            if k[0] == 'm': q = np.cumsum(v.astype(np.uint16), 0, dtype=np.uint16); lo, hi = z['b' + k[1:]]; self.moves[int(k[1:])] = (q, lo, hi)
            elif k[0] == 'n': s['n'] = v.astype(np.float32) / 127
            elif k[0] == 'u': s['uv'] = v
            elif k[0] == 'i': s['i'] = v.astype(np.uint32)
            else: s[k[0]] = v
    def moment(self, i):
        """Frame i of the shot, from 0. The one after the last is where the last one is heading."""
        d = dict(self.frames[i]); M = np.zeros((len(self.things), 16)); M[:, 15] = 1; A = self.at[i].reshape(-1, 4, 3); M.reshape(-1, 4, 4)[:, :, :3] = A; ok = ~np.isnan(A[:, 0, 0]); d['things'] = [dict(q, at=M[j].tolist(), id=j) for j, q in enumerate(self.things) if ok[j]]; d['shapes'] = S = {}
        for k, s in self.still.items():
            if k in self.moves: q, lo, hi = self.moves[k]; s = dict(s, p=(q[i].astype(np.float32) / 65535 * (hi - lo) + lo))
            S[k] = s
        for who in ('hero', 'nell'):
            if d.get(who): d[who] = dict(d[who], face=self.faces[d[who]['face']])
        return d
