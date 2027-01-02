# env/bin/python play.py <w> <h> <samples> <out folder> <part>/<of> <frames: all | every 2nd as 2+0 | 3x = three per shot> [shot ...]
# One film frame after the other, straight from the reels. What is there already is left alone, so it can be stopped at any time.
import sys, os, json, time; D = os.path.dirname(os.path.abspath(__file__)) + '/'; sys.path.insert(0, D)
import bpy, numpy as np; import stage; from reel import Reel
w, h, n, out = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), D + sys.argv[4] + '/'; os.makedirs(out, exist_ok=True); part, of = map(int, sys.argv[5].split('/')); mode = sys.argv[6]; only = sys.argv[7:]; order = list(json.load(open(D + 'beats.json')))
def wanted(R):
    if mode.endswith('x'): c = int(mode[:-1]); return sorted({min(R.n - 1, int((i + .5) / c * R.n)) for i in range(c)})
    if '+' in mode: a, b = map(int, mode.split('+')); return [i for i in range(R.n) if (R.a + i) % a == b]
    return list(range(R.n))
for k, shot in enumerate(only or order):
    if not only and k % of != part: continue
    R = Reel(shot); S = None
    for j, i in enumerate(wanted(R)):
        if only and j % of != part: continue
        f = f'{out}{R.a + i:05d}.png'
        if os.path.exists(f) and os.path.getsize(f) > 1000: continue
        t0 = time.time(); S = S or stage.Stage(shot, w, h, n); d = R.moment(i); S.frame(d, d['t'], R.moment(i + 1), R.long); S.s.render.filepath = f[:-4] + '-now.png'; t1 = time.time(); bpy.ops.render.render(write_still=True); os.replace(f[:-4] + '-now.png', f); print('DONE', shot, i, R.a + i, 'build', round(t1 - t0, 1), 'render', round(time.time() - t1, 1), flush=True)
