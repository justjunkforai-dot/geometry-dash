# The whole film on one graphics card, one picture after the other. Stop it whenever you like: it goes on where it was.
# blender -b --factory-startup -P render.py -- [--size 1080x1920] [--samples 96] [--watts 200] [--try] [--device CPU|GPU]
import sys, os, json, time, threading, subprocess; A = os.path.dirname(os.path.abspath(__file__)) + os.sep; sys.path.insert(0, A)
import bpy, numpy as np
o = dict(size='1080x1920', samples='96', watts='200', device='GPU'); a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; trial = '--try' in a
for i, x in enumerate(a):
    if x[:2] == '--' and x[2:] in o: o[x[2:]] = a[i + 1]
w, h = map(int, o['size'].split('x')); samples, LIMIT = int(o['samples']), float(o['watts'])
if bpy.app.version < (5, 1, 0): raise SystemExit('STOP  This needs Blender 5.3 from blender.org. This one is ' + bpy.app.version_string + '.')
import stage, post, fx, enc; from reel import Reel
HOME = os.path.dirname(os.path.dirname(A)) + os.sep; OUT = HOME + ('try' if trial else 'frames') + os.sep; os.makedirs(OUT, exist_ok=True)
class Meter(threading.Thread):
    """Reads twice a second what the card really draws. The number on the screen is measured, not guessed."""
    def __init__(self): super().__init__(daemon=True); self.now, self.hot, self.seen = 0., 0., []; self.ok = True
    def run(self):
        hide = dict(creationflags=0x08000000) if os.name == 'nt' else {}
        while True:
            try: q = subprocess.run(['nvidia-smi', '--query-gpu=power.draw,temperature.gpu', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=5, **hide).stdout.splitlines()[0].split(','); self.now, self.hot = float(q[0]), float(q[1]); self.seen.append(self.now)
            except Exception: self.ok = False; return
            time.sleep(.5)
meter = Meter(); meter.start() if o['device'] == 'GPU' else None
def peak():
    """The draw that it holds while it works: the highest that was seen at least three times."""
    s = sorted(meter.seen[-40:], reverse=True); return s[min(2, len(s) - 1)] if s else 0.
def save(a, path):
    im = bpy.data.images.new('out', a.shape[1], a.shape[0], alpha=False); im.colorspace_settings.name = 'sRGB'; px = np.ones((*a.shape[:2], 4), np.float32); px[..., :3] = a[::-1]; im.pixels.foreach_set(px.ravel()); im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
def load(path): im = bpy.data.images.load(path); px = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(im.size[1], im.size[0], 4)[::-1]; bpy.data.images.remove(im); return px
def finish(raw, n, f):
    """The lens, then the words on top of it, so that they stay sharp."""
    a = fx.graphics(post.lens(load(raw)[..., :3], n), n); t = f'{A}words{os.sep}{n:05d}.webp'
    if os.path.exists(t):
        q = load(t)
        if q.shape[:2] != a.shape[:2]: y, x = np.linspace(0, q.shape[0] - 1, a.shape[0]).round().astype(int), np.linspace(0, q.shape[1] - 1, a.shape[1]).round().astype(int); q = q[y][:, x]
        a = a * (1 - q[..., 3:]) + q[..., :3] * q[..., 3:]
    save(a, f + '.now'); os.replace(f + '.now', f); os.remove(raw)
order = list(json.load(open(A + 'beats.json'))); reels = {s: None for s in order}; work, all_ = [], 0
plan = json.load(open(A + 'plan.json'))  # {shot: [first frame, how many]}
for s in order:
    first, n = plan[s]; all_ += n; pick = [n // 2] if trial else range(n); work += [(s, i, first + i) for i in pick if not os.path.exists(f'{OUT}{first + i:05d}.png')]
if trial: work = [x for x in work if x[0] in ('street', 'wave', 'sure', 'snap', 'pour', 'earth')]
print(f'\n  It only rains on Rook\n  {len(work)} pictures to go. Close this window to pause. Start it again to go on.\n', flush=True); R = S = None; t_all, spent = time.time(), []
for k, (shot, i, n) in enumerate(work):
    t0 = time.time(); f = f'{OUT}{n:05d}.png'
    if R is None or R.meta['id'] != shot: R = Reel(shot, A + 'reel' + os.sep); S = stage.Stage(shot, w, h, samples, o['device'])
    d = R.moment(i); S.frame(d, d['t'], R.moment(i + 1), R.long); raw = f'{OUT}now.png'; S.s.render.filepath = raw; t1 = time.time(); bpy.ops.render.render(write_still=True); t2 = time.time(); finish(raw, n, f); t3 = time.time()
    # Gentle: after every picture the card rests for at least half as long as it worked, and longer when it runs hot.
    rest = max(0., (t2 - t1) * .5 - (t3 - t2)) + (6. if meter.hot > 76 else 0.); time.sleep(rest if o['device'] == 'GPU' else 0); spent.append(time.time() - t0); left = (len(work) - k - 1) * float(np.median(spent[-60:])); p = peak()
    print(f'  {k + 1:4d} of {len(work)}   {shot:9s} {time.time() - t0:5.1f} s   ' + (f'card {p:.0f} W  {meter.hot:.0f} C   ' if meter.ok and p else '') + (f'about {left / 3600:.1f} h to go' if left > 5400 else f'about {left / 60:.0f} min to go'), flush=True)
    if meter.ok and k >= 2 and p > LIMIT: print(f'\n  STOPPED TO PROTECT YOUR POWER SUPPLY\n  The card draws {p:.0f} W. The limit is {LIMIT:.0f} W.\n  Close this, start it again and answer Yes when Windows asks for permission: that is the power cap.\n  If it stops here again, the cap does not work on this card. Do not force it. Tell Claude.\n', flush=True); raise SystemExit(3)
if trial: print('\n  The test pictures are in the folder "try".\n'); raise SystemExit(0)
names = [f'{i:05d}.png' for i in range(all_)]; miss = [x for x in names if not os.path.exists(OUT + x)]
if miss: raise SystemExit(f'STOP  {len(miss)} pictures are missing. Start it again.')
for name, sound in (('It only rains on Rook - with music.mp4', 'with-music.flac'), ('It only rains on Rook - no music.mp4', 'no-music.flac')): print('  Joining ' + name, flush=True); enc.join(OUT, f'{A}sound{os.sep}{sound}', HOME + name, w, h, 24, names, crf='HIGH')
print('\n  DONE. Both films are in this folder.\n')
