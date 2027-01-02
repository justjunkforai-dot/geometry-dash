# The whole film on one graphics card, one picture after the other. Stop it whenever you like: it goes on where it was.
# blender -b --factory-startup -P go.py -- [--draft] [--try] [--size 1080x1920] [--samples 48] [--watts 200] [--device CPU|GPU]
import sys, os, json, time, threading, subprocess; A = os.path.dirname(os.path.abspath(__file__)) + os.sep; sys.path.insert(0, A)
import bpy, numpy as np
o = dict(size='1080x1920', samples='48', watts='200', device='GPU'); a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; trial, draft = '--try' in a, '--draft' in a
if draft: o.update(size='540x960', samples='32')
for i, x in enumerate(a):
    if x[:2] == '--' and x[2:] in o: o[x[2:]] = a[i + 1]
w, h = map(int, o['size'].split('x')); samples, LIMIT = int(o['samples']), float(o['watts'])
if bpy.app.version < (5, 1, 0): raise SystemExit('STOP  This needs Blender 5.3 from blender.org. This one is ' + bpy.app.version_string + '.')
import stage, post, fx, enc; from reel import Reel
HOME = os.path.dirname(os.path.dirname(A)) + os.sep; OUT = HOME + ('try' if trial else 'draft pictures' if draft else 'pictures') + os.sep; os.makedirs(OUT, exist_ok=True)
class Meter(threading.Thread):
    """Reads twice a second what the card really draws. The number on the screen is measured, not guessed."""
    def __init__(self): super().__init__(daemon=True); self.now, self.hot, self.clock, self.top, self.seen, self.fast, self.over = 0., 0., 0., 0., [], 0, 0; self.ok = True
    def run(self):
        hide = dict(creationflags=0x08000000) if os.name == 'nt' else {}
        while True:
            try: q = subprocess.run(['nvidia-smi', '--query-gpu=power.draw,temperature.gpu,clocks.gr', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=5, **hide).stdout.splitlines()[0].split(','); self.now, self.hot = float(q[0]), float(q[1]); self.clock = float(q[2]); self.fast = self.fast + 1 if self.clock > 1750 else 0; self.over = self.over + 1 if self.now > LIMIT else 0; self.seen.append(self.now); self.top = max(self.top, self.now)
            except Exception: self.ok = False; return
            # Nobody has to wait for the end of a picture: two seconds over the line and everything stops.
            why = f'The card draws {self.now:.0f} W. The limit is {LIMIT:.0f} W.' if self.over > 3 else f'The power cap is not working: the card runs at {self.clock:.0f} MHz instead of at most 1600.' if self.fast > 3 else ''
            if why: print(f'\n  STOPPED TO PROTECT YOUR POWER SUPPLY\n  {why}\n  Finished pictures are safe. Start it once more and answer Yes when Windows asks.\n  If it stops here again, do not force it. Tell Claude.\n', flush=True); os._exit(3)
            time.sleep(.5)
meter = Meter(); meter.start() if o['device'] == 'GPU' else None
if os.name == 'nt':
    import ctypes; ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)  # the PC stays awake while this window is open
if o['device'] == 'GPU':
    # Without the cap nothing starts: for two seconds the card has to show that it obeys.
    time.sleep(2.2)
    if not meter.ok: raise SystemExit('STOP  The power of the card cannot be read, so nothing was started.')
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
# One picture stands for every kind of place, so that the test can say how long the whole film takes. The first one only warms the card up.
KIND = {'street': ('street', 'umbrella', 'never', 'last', 'shut', 'hat', 'hiccup', 'tiny', 'idont', 'tag', 'tears', 'again'), 'who': ('rise', 'who', 'hides', 'open', 'openit', 'upside', 'waitwait'), 'sure': ('me', 'okay', 'wave', 'notfor', 'sure', 'click', 'iknow'), 'snap': ('snap', 'turn'), 'pour': ('pour', 'witness', 'bend', 'cling'), 'earth': ('earth', 'jupiter', 'sun', 'galaxy', 'nothing')}; took = {}
if trial: work = [(s, plan[s][1] // 2, plan[s][0] + plan[s][1] // 2) for s in ('me', *KIND)]
print(f'\n  It only rains on Rook\n  {len(work)} pictures to go, {w} x {h}. Close this window to pause. Start it again to go on.\n  The first picture can take some minutes: Blender prepares your card for it once.\n', flush=True); R = S = None; t_all, spent = time.time(), []
for k, (shot, i, n) in enumerate(work):
    t0 = time.time(); f = f'{OUT}{n:05d}.png'
    if R is None or R.meta['id'] != shot: R = Reel(shot, A + 'reel' + os.sep); S = stage.Stage(shot, w, h, samples, o['device'])
    d = R.moment(i); S.frame(d, d['t'], R.moment(i + 1), R.long); raw = f'{OUT}now.png'; S.s.render.filepath = raw; t1 = time.time(); bpy.ops.render.render(write_still=True); t2 = time.time(); finish(raw, n, f); t3 = time.time()
    # Gentle: after every picture the card rests for a quarter of the time it worked (half in a draft), and longer when it runs hot.
    rest = max(0., (t2 - t1) * (.5 if draft else .25) - (t3 - t2)) + (6. if meter.hot > 76 else 0.); time.sleep(rest if o['device'] == 'GPU' else 0); spent.append(time.time() - t0); took[shot] = spent[-1]; left = (len(work) - k - 1) * float(np.median(spent[-60:])); p = peak()
    print(f'  {k + 1:4d} of {len(work)}   {shot:9s} {time.time() - t0:5.1f} s   ' + (f'card {p:.0f} W  {meter.hot:.0f} C   ' if meter.ok and p else '') + (f'about {left / 3600:.1f} h to go' if left > 5400 else f'about {left / 60:.0f} min to go'), flush=True)
if trial: hours = sum(took[k] * sum(plan[s][1] for s in v) for k, v in KIND.items()) / 3600; print(f'\n  THE WHOLE FILM in {w} x {h} will take about {hours:.1f} hours on this PC.\n  The test pictures are in the folder "try".\n' + (f'  Your card drew at most {meter.top:.0f} W.\n' if meter.top else '')); raise SystemExit(0)
names = [f'{i:05d}.png' for i in range(all_)]; miss = [x for x in names if not os.path.exists(OUT + x)]
if miss: raise SystemExit(f'STOP  {len(miss)} pictures are missing. Start it again.')
if draft: print('  Joining the draft', flush=True); enc.join(OUT, f'{A}sound{os.sep}with-music.flac', HOME + 'DRAFT.mp4', w, h, 24, names, crf='MEDIUM'); print('\n  DONE. DRAFT.mp4 is in this folder. Send it to Claude.\n'); raise SystemExit(0)
for name, sound in (('It only rains on Rook - with music.mp4', 'with-music.flac'), ('It only rains on Rook - no music.mp4', 'no-music.flac')): print('  Joining ' + name, flush=True); enc.join(OUT, f'{A}sound{os.sep}{sound}', HOME + name, w, h, 24, names, crf='HIGH')
print('\n  DONE. Both films are in this folder.\n')
