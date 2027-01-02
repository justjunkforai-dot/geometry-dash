# python3 pack.py <shot> ...    reel/raw/<shot>.jsonl -> reel/<shot>.npz, about thirty times smaller. Plain numbers only, nothing that runs.
import sys, json, base64, hashlib, io, os, numpy as np; from PIL import Image; D = os.path.dirname(os.path.abspath(__file__)) + '/reel/'
def a(s, t=np.float32): return np.frombuffer(base64.b64decode(s), t)
def squeeze(P):
    """16 bits a number inside the box of the shape, and only what changed since the frame before."""
    lo, hi = P.reshape(-1, 3).min(0), P.reshape(-1, 3).max(0); q = np.round((P - lo) / np.maximum(hi - lo, 1e-9) * 65535).astype(np.int32); d = q.copy(); d[1:] -= q[:-1]; return d.astype(np.uint16), np.stack([lo, hi]).astype(np.float32)
for shot in sys.argv[1:]:
    f = open(f'{D}raw/{shot}.jsonl'); head = json.loads(f.readline()); ids, still, now, moving, index, frames, faces, face_of = [], {}, {}, {}, {}, [], [], {}
    at = []
    for line in f:
        d = json.loads(line); i = len(frames)
        for k, s in d.pop('shapes').items():
            P = a(s['p']).reshape(-1, 3)
            if k not in still: still[k] = dict(s, p=P); now[k] = P
            else:
                if len(P) != len(still[k]['p']): raise SystemExit(f'{shot}: {k} changes its size')
                if k not in moving: moving[k] = {}
                now[k] = P; moving[k][i] = P
        row = {}
        for q in d.pop('things'):
            key = (q['who'], q['name'], q['part'], q['shape'], json.dumps(q['look'], sort_keys=True)); n = 0
            while (*key, n) in row: n += 1
            key = (*key, n); row[key] = q['at']
            if key not in index: index[key] = len(ids); ids.append({k: q[k] for k in ('who', 'name', 'part', 'shape', 'look')} | ({'picture': q['picture']} if q.get('picture') else {}))
        at.append({index[k]: v for k, v in row.items()})
        for who in ('hero', 'nell'):
            if d.get(who):
                h = hashlib.sha1(d[who]['face'].encode()).hexdigest()
                if h not in face_of: b = io.BytesIO(); Image.open(io.BytesIO(base64.b64decode(d[who]['face']))).save(b, 'WEBP', quality=92, method=4, exact=True); face_of[h] = len(faces); faces.append(b.getvalue())
                d[who]['face'] = face_of[h]
        frames.append(d)
    F, N = len(frames), len(ids); M = np.full((F, N, 12), np.nan, np.float32)
    for i, r in enumerate(at):
        for j, v in r.items(): M[i, j] = np.array(v, np.float32).reshape(4, 4)[:, :3].ravel()
    names = {k: n for n, k in enumerate(still)}; out = {'at': M.transpose(2, 1, 0)}
    for q in ids: q['shape'] = names[q['shape']]
    for k, s in still.items():
        n = names[k]
        if k in moving:
            P = np.empty((F, len(s['p']), 3), np.float32); last = s['p']
            for i in range(F): last = moving[k].get(i, last); P[i] = last
            q, box = squeeze(P); out[f'm{n}'] = q.transpose(1, 2, 0) if False else q; out[f'b{n}'] = box
        else: out[f'p{n}'] = s['p']
        if s.get('n'): out[f'n{n}'] = np.round(a(s['n']).reshape(-1, 3) * 127).astype(np.int8)
        if s.get('uv'): out[f'u{n}'] = a(s['uv']).reshape(-1, 2)
        if s.get('e'): out[f'e{n}'] = a(s['e'])
        if s.get('i'): i = a(s['i'], np.uint32); out[f'i{n}'] = i.astype(np.uint16) if i.max() < 65536 else i
    blob = b''.join(faces); out['faces'] = np.frombuffer(blob, np.uint8); out['cuts'] = np.cumsum([0] + [len(x) for x in faces]).astype(np.int64)
    out['meta'] = np.frombuffer(json.dumps(dict(head, things=ids, frames=frames), separators=(',', ':')).encode(), np.uint8); np.savez_compressed(f'{D}{shot}.npz', **out); print(shot, F - 1, 'frames', N, 'things', len(moving), 'moving', len(faces), 'faces', round(os.path.getsize(f'{D}{shot}.npz') / 1e6, 2), 'MB', flush=True)
