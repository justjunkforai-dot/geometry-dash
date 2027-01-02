# comp.py <folder> <out folder> [part/of]   finishes every picture of a draft: lens, motion graphics, words
import sys, os, numpy as np; D = os.path.dirname(os.path.abspath(__file__)) + '/'; sys.path.insert(0, D); import fx, post; from PIL import Image
a, b = D + sys.argv[1] + '/', D + sys.argv[2] + '/'; os.makedirs(b, exist_ok=True); k, n = map(int, (sys.argv[3] if len(sys.argv) > 3 else '0/1').split('/'))
for f in sorted(x for x in os.listdir(a) if x[5:] == '.png')[k::n]:
    if os.path.exists(b + f) and os.path.getmtime(b + f) > os.path.getmtime(a + f): continue
    i = int(f[:5]); im = Image.fromarray((fx.graphics(post.lens(np.asarray(Image.open(a + f).convert('RGB')) / 255., i, grain=.01), i) * 255).astype(np.uint8)); w = D + '../film/words/' + f
    if os.path.exists(w): q = Image.open(w).resize(im.size, Image.LANCZOS); im.paste(q, (0, 0), q)
    im.save(b + f)
