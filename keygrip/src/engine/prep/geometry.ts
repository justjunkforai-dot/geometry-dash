/**
 * Turns a raw depth estimate into geometry the renderer can move a camera through.
 *
 * Output is a layered depth image on a canvas that is padded on every side:
 *   front  the photo itself, cut wherever depth jumps
 *   back   what is hidden behind those cuts, plus the area outside the frame
 *
 * Everything here is a pure function over typed arrays so it can be tested without a browser.
 * "Disparity" is inverse depth normalised to 0 (far) .. 1 (near); parallax is linear in it,
 * which is why every threshold below is expressed in disparity.
 */

export interface Plane { w: number; h: number; data: Float32Array }
export interface Maps {
  /** Padded size. */
  w: number; h: number;
  /** Padding in pixels on each side. */
  padX: number; padY: number;
  /** The photo's own depth, with every near surface carried a little past its outline. */
  front: Float32Array;
  back: Float32Array;
  /** Front-layer opacity, 0..255: what trims those carried-over surfaces back to their outline. */
  cut: Uint8Array;
  /**
   * Third sheet, only where three depths overlap (a mirror in front of a car in front of a street):
   * the middle surface, and where to draw it.
   */
  mid: Float32Array; midOn: Uint8Array;
  /** 255 where the back layer has to be painted in. */
  hole: Uint8Array;
  /** Salient subject, 0..255. */
  subject: Uint8Array;
}

/** A depth step this large tears the front layer. */
export const TEAR = 0.07;

export function normalise(src: Float32Array): Float32Array {
  const bins = new Uint32Array(2048);
  let lo = Infinity, hi = -Infinity;
  for (const v of src) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  for (const v of src) bins[Math.min(2047, ((v - lo) / span * 2047) | 0)]++;
  const cutAt = (q: number) => { let n = 0; for (let i = 0; i < 2048; i++) { n += bins[i]; if (n >= q * src.length) return lo + (i / 2047) * span; } return hi; };
  const a = cutAt(0.004), b = cutAt(0.996), s = b - a || 1;
  return src.map((v) => Math.min(1, Math.max(0, (v - a) / s)));
}

export function resize(p: Plane, w: number, h: number): Plane {
  if (p.w === w && p.h === h) return p;
  const out = new Float32Array(w * h), sx = p.w / w, sy = p.h / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(p.h - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = fy | 0, y1 = Math.min(p.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(p.w - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = fx | 0, x1 = Math.min(p.w - 1, x0 + 1), tx = fx - x0;
      const a = p.data[y0 * p.w + x0], b = p.data[y0 * p.w + x1], c = p.data[y1 * p.w + x0], d = p.data[y1 * p.w + x1];
      out[y * w + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return { w, h, data: out };
}

/** Separable running min or max over a square window. */
export function extreme(src: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = src[y * w + x];
    for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) v = pick(v, src[y * w + k]);
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = tmp[y * w + x];
    for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) v = pick(v, tmp[k * w + x]);
    out[y * w + x] = v;
  }
  return out;
}

/**
 * Depth networks draw object outlines as a soft ramp, which would render as a rubber sheet.
 * Each ramp pixel is snapped to the near or far side, whichever its colour matches better.
 */
export function snapEdges(d: Float32Array, rgb: Uint8ClampedArray, w: number, h: number): Float32Array {
  const R = 3, W = 5;
  const lo = extreme(d, w, h, R, false), hi = extreme(d, w, h, R, true);
  const wideLo = extreme(lo, w, h, 6, false), wideHi = extreme(hi, w, h, 6, true);
  const out = d.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = lo[i], b = hi[i], range = b - a;
    // A steep but even slope (the side of a car) covers a third as much here as in the wide window; a real edge covers nearly all of it.
    if (range < TEAR * 1.2 || range < 0.55 * (wideHi[i] - wideLo[i])) continue;
    const t = (d[i] - a) / range;
    if (t > 0.9 || t < 0.1) { out[i] = t > 0.5 ? b : a; continue; }
    let nr = 0, ng = 0, nb = 0, nn = 0, fr = 0, fg = 0, fb = 0, fn = 0;
    for (let yy = Math.max(0, y - W), ye = Math.min(h - 1, y + W); yy <= ye; yy++) for (let xx = Math.max(0, x - W), xe = Math.min(w - 1, x + W); xx <= xe; xx++) {
      const j = yy * w + xx, s = (d[j] - a) / range, c = j * 4;
      if (s > 0.82) { nr += rgb[c]; ng += rgb[c + 1]; nb += rgb[c + 2]; nn++; } else if (s < 0.18) { fr += rgb[c]; fg += rgb[c + 1]; fb += rgb[c + 2]; fn++; }
    }
    let vote = (t - 0.5) * 1.6;
    if (nn > 2 && fn > 2) {
      const c = i * 4, r = rgb[c], g = rgb[c + 1], bl = rgb[c + 2];
      const dn = Math.abs(r - nr / nn) + Math.abs(g - ng / nn) + Math.abs(bl - nb / nn);
      const df = Math.abs(r - fr / fn) + Math.abs(g - fg / fn) + Math.abs(bl - fb / fn);
      vote += (df - dn) / (df + dn + 24);
    }
    out[i] = vote > 0 ? b : a;
  }
  return despeckle(out, lo, hi, w, h);
}

/** 3x3 median, only where there is an edge to clean up. */
function despeckle(d: Float32Array, lo: Float32Array, hi: Float32Array, w: number, h: number): Float32Array {
  const out = d.slice(), win = new Float32Array(9);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (hi[i] - lo[i] < TEAR) continue;
    let n = 0;
    for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) win[n++] = d[i + yy * w + xx];
    win.sort();
    out[i] = win[4];
  }
  return out;
}

/** Edge-preserving smooth: removes quantisation steps from flat surfaces without softening outlines. */
export function smoothSurfaces(d: Float32Array, w: number, h: number, passes = 2): Float32Array {
  let src = d;
  const k = [1, 4, 6, 4, 1];
  for (let p = 0; p < passes; p++) for (const step of [1, w]) {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, c = src[i], pos = step === 1 ? x : y, end = step === 1 ? w : h;
      let sum = 0, weight = 0;
      for (let o = -2; o <= 2; o++) {
        if (pos + o < 0 || pos + o >= end) continue;
        const v = src[i + o * step];
        if (Math.abs(v - c) > TEAR * 0.5) continue;
        sum += v * k[o + 2]; weight += k[o + 2];
      }
      out[i] = sum / weight;
    }
    src = out;
  }
  return src;
}

export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  let src = mask;
  for (let n = 0; n < r; n++) {
    const out = src.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (src[i]) continue;
      if ((x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) || (y > 0 && src[i - w]) || (y < h - 1 && src[i + w])) out[i] = 255;
    }
    src = out;
  }
  return src;
}

/**
 * Fills masked pixels from their surroundings with an image pyramid (push-pull).
 * Works for any channel count; used for hidden depth, and for hidden colour when the
 * inpainting network is unavailable.
 */
export function pushPull(src: Float32Array, known: Uint8Array, w: number, h: number, channels = 1): Float32Array {
  const levels: { w: number; h: number; v: Float32Array; a: Float32Array }[] = [];
  const v0 = new Float32Array(src.length), a0 = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) if (known[i]) { a0[i] = 1; for (let c = 0; c < channels; c++) v0[i * channels + c] = src[i * channels + c]; }
  levels.push({ w, h, v: v0, a: a0 });
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const L = levels[levels.length - 1], nw = Math.max(1, (L.w + 1) >> 1), nh = Math.max(1, (L.h + 1) >> 1);
    const v = new Float32Array(nw * nh * channels), a = new Float32Array(nw * nh);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x, j = (y >> 1) * nw + (x >> 1), al = L.a[i];
      if (!al) continue;
      a[j] += al;
      for (let c = 0; c < channels; c++) v[j * channels + c] += L.v[i * channels + c] * al;
    }
    for (let j = 0; j < nw * nh; j++) if (a[j]) { for (let c = 0; c < channels; c++) v[j * channels + c] /= a[j]; a[j] = Math.min(1, a[j]); }
    levels.push({ w: nw, h: nh, v, a });
  }
  for (let n = levels.length - 2; n >= 0; n--) {
    const L = levels[n], U = levels[n + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x, al = L.a[i];
      if (al >= 1) continue;
      const fx = Math.max(0, Math.min(U.w - 1, (x + 0.5) / 2 - 0.5)), fy = Math.max(0, Math.min(U.h - 1, (y + 0.5) / 2 - 0.5));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(U.w - 1, x0 + 1), y1 = Math.min(U.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let c = 0; c < channels; c++) {
        const g = (xx: number, yy: number) => U.v[(yy * U.w + xx) * channels + c];
        const up = (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
        L.v[i * channels + c] = L.v[i * channels + c] * al + up * (1 - al);
      }
      L.a[i] = 1;
    }
  }
  return levels[0].v;
}

/**
 * Where depth jumps, walk inward from the near side carrying the far side's depth with it.
 * The bigger the jump, the more a moving camera can uncover, so the further it walks.
 */
function hiddenDepth(d: Float32Array, w: number, h: number) {
  const back = new Float32Array(d.length).fill(-1), farRim = new Uint8Array(d.length), budget = new Float32Array(d.length), long = Math.max(w, h);
  let frontier: number[] = [];
  const near4 = [-1, 1, -w, w];
  const inside = (x: number, y: number, k: number) => !((k === 0 && !x) || (k === 1 && x === w - 1) || (k === 2 && !y) || (k === 3 && y === h - 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    for (let k = 0; k < 4; k++) {
      if (!inside(x, y, k)) continue;
      const j = i + near4[k], step = d[i] - d[j];
      if (step > TEAR) {
        farRim[j] = 255;
        if (back[i] < 0) { frontier.push(i); back[i] = d[j]; } else back[i] = Math.min(back[i], d[j]);
        budget[i] = Math.max(budget[i], Math.min(long * 0.28, 6 + step * long * 0.62));
      }
    }
  }
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % w, y = (i / w) | 0;
      if (budget[i] <= 1) continue;
      for (let k = 0; k < 4; k++) {
        if (!inside(x, y, k)) continue;
        const j = i + near4[k];
        if (back[j] >= 0 || d[j] - back[i] < TEAR * 0.7) continue;
        back[j] = back[i]; budget[j] = budget[i] - 1; next.push(j);
      }
    }
    frontier = next;
  }
  return { back, farRim };
}

/** How far a near surface is carried past its outline: one cell of the coarsest mesh. */
const SPILL = 13;

/**
 * A mesh cell that straddles an outline would stretch from near to far. So near surfaces are carried
 * outward over the far side, and an opacity map trims them back to the outline with sub-pixel accuracy.
 */
function spillNear(d: Float32Array, w: number, h: number, reach: number): { near: Float32Array; side: Int8Array } {
  const near = d.slice(), side = new Int8Array(d.length), steps = [-1, 1, -w, w];
  const inside = (x: number, y: number, k: number) => !((k === 0 && !x) || (k === 1 && x === w - 1) || (k === 2 && !y) || (k === 3 && y === h - 1));
  let out: number[] = [], inner: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    for (let k = 0; k < 4; k++) {
      if (!inside(x, y, k)) continue;
      const j = i + steps[k];
      if (d[j] - d[i] > TEAR) { if (side[i] >= 0) { side[i] = -1; out.push(i); } near[i] = Math.max(near[i], d[j]); }
      else if (d[i] - d[j] > TEAR && !side[i]) { side[i] = 1; inner.push(i); }
    }
  }
  for (let step = 2; step <= reach; step++) {
    const next: number[] = [], deeper: number[] = [];
    for (const i of out) {
      const x = i % w, y = (i / w) | 0;
      for (let k = 0; k < 4; k++) { if (!inside(x, y, k)) continue; const j = i + steps[k]; if (side[j] || near[i] - d[j] < TEAR * 0.7) continue; side[j] = -1; near[j] = near[i]; next.push(j); }
    }
    for (const i of inner) {
      const x = i % w, y = (i / w) | 0;
      for (let k = 0; k < 4; k++) { if (!inside(x, y, k)) continue; const j = i + steps[k]; if (side[j]) continue; side[j] = 1; deeper.push(j); }
    }
    out = next; inner = deeper;
  }
  // Values were copied outward in lines; even them out so the carried surface is smooth.
  for (let p = 0; p < 6; p++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (side[i] >= 0) continue;
    let s = near[i] * 2, n = 2;
    for (const o of steps) if (side[i + o] && Math.abs(near[i + o] - near[i]) < TEAR) { s += near[i + o]; n++; }
    near[i] = s / n;
  }
  return { near, side };
}

/** Summed-area box filter. */
function box(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const sum = new Float64Array((w + 1) * (h + 1)), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += src[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r) * (w + 1), y1 = Math.min(h, y + r + 1) * (w + 1);
    for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); out[y * w + x] = sum[y1 + x1] - sum[y1 + x0] - sum[y0 + x1] + sum[y0 + x0]; }
  }
  return out;
}

/**
 * Opacity along outlines. A guided filter lets the photo decide how hard each edge is: paintwork stays
 * crisp, fur and hair go soft. Only pixels close to an outline take part.
 */
export function matte(side: Int8Array, rgb: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const R = 5, EPS = 0.0006, n = w * h, wt = new Float32Array(n), p = new Float32Array(n), g = new Float32Array(n), gg = new Float32Array(n), gp = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!side[i]) continue;
    const v = (rgb[i * 4] * 0.299 + rgb[i * 4 + 1] * 0.587 + rgb[i * 4 + 2] * 0.114) / 255, a = side[i] > 0 ? 1 : 0;
    wt[i] = 1; p[i] = a; g[i] = v; gg[i] = v * v; gp[i] = v * a;
  }
  const W = box(wt, w, h, R), P = box(p, w, h, R), G = box(g, w, h, R), GG = box(gg, w, h, R), GP = box(gp, w, h, R), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) { if (!side[i]) continue; const k = W[i], mg = G[i] / k, mp = P[i] / k; A[i] = (GP[i] / k - mg * mp) / (GG[i] / k - mg * mg + EPS); B[i] = mp - A[i] * mg; }
  const AA = box(A, w, h, R), BB = box(B, w, h, R), out = new Uint8Array(n).fill(255);
  for (let i = 0; i < n; i++) {
    if (!side[i]) continue;
    // Trust the outline a few pixels away from it, and the photo right on it.
    const soft = (AA[i] * g[i] + BB[i]) / W[i];
    out[i] = Math.round(Math.min(1, Math.max(0, (soft - 0.5) * 1.7 + 0.5)) * 255);
  }
  return out;
}

export interface Layers { w: number; h: number; front: Float32Array; back: Float32Array; mid: Float32Array; midOn: Uint8Array; cut: Uint8Array; hole: Uint8Array; subject: Uint8Array }

/** Splits one depth map into front and back layers, all at the size of the input. */
export function buildLayers(depth: Float32Array, subject: Float32Array, w: number, h: number, rgb?: Uint8ClampedArray): Layers {
  const subj = new Uint8Array(w * h);
  for (let i = 0; i < subj.length; i++) subj[i] = Math.round(Math.min(1, Math.max(0, subject[i])) * 255);
  const { back: hidden, farRim } = hiddenDepth(depth, w, h);

  // The whole subject gets a clean plate behind it, so effects can remove it entirely.
  const body = dilate(subj.map((v) => (v > 110 ? 255 : 0)), w, h, 7);
  const plate = pushPull(depth, body.map((v) => (v ? 0 : 1)), w, h);

  const back = depth.slice(), hole = new Uint8Array(w * h);
  for (let i = 0; i < back.length; i++) {
    if (hidden[i] >= 0) { back[i] = hidden[i]; hole[i] = 255; }
    if (body[i]) { back[i] = Math.min(plate[i], depth[i], hidden[i] >= 0 ? Math.max(hidden[i], plate[i]) : 1); hole[i] = 255; }
  }
  // Outlines bleed a few pixels into the background; repaint that fringe too.
  const rim = dilate(farRim, w, h, 4);
  for (let i = 0; i < rim.length; i++) if (rim[i]) hole[i] = 255;
  relax(back, hole, w, h, 24);

  const { near, side } = spillNear(depth, w, h, SPILL);
  const cut = rgb ? matte(side, rgb, w, h) : Uint8Array.from(side, (v) => (v < 0 ? 0 : 255));
  const { mid, midOn } = middle(depth, (i) => hidden[i] >= 0 || body[i] > 0, side, w, h);
  return { w, h, front: near, back, mid, midOn, cut, hole, subject: subj };
}

/** Pixels on the far side of an outline whose own place in the back layer is taken by something still further away. */
function middle(d: Float32Array, covered: (i: number) => boolean, side: Int8Array, w: number, h: number) {
  const on = new Uint8Array(d.length);
  for (let i = 0; i < on.length; i++) if (side[i] < 0 && covered(i)) on[i] = 255;
  const wide = dilate(on, w, h, SPILL + 1), midOn = new Uint8Array(d.length), mid = d.slice(), steps = [-1, 1, -w, w];
  for (let i = 0; i < wide.length; i++) if (on[i] || (wide[i] && !side[i])) midOn[i] = 255;
  // Carry the middle surface a little under the near one, so cells that straddle the outline stay flat.
  let edge: number[] = [];
  const done = new Uint8Array(d.length);
  for (let i = 0; i < on.length; i++) if (on[i]) edge.push(i);
  for (let step = 0; step < SPILL && edge.length; step++) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % w, y = (i / w) | 0;
      for (let k = 0; k < 4; k++) {
        if ((k === 0 && !x) || (k === 1 && x === w - 1) || (k === 2 && !y) || (k === 3 && y === h - 1)) continue;
        const j = i + steps[k];
        if (done[j] || side[j] <= 0 || on[j]) continue;
        done[j] = 1; mid[j] = mid[i]; next.push(j);
        // A few pixels of the near side join in: that is where the sheet stretches from one to the other.
        if (step < 4) midOn[j] = 255;
      }
    }
    edge = next;
  }
  return { mid, midOn };
}

/**
 * The saliency network works at 320 pixels and happily includes the hill behind the cow. Depth knows better:
 * anything clearly further away than the subject is not the subject, and that boundary is pixel-exact.
 */
export function refineSubject(mask: Float32Array, depth: Float32Array, at: number, w: number, h: number): Float32Array {
  const grown = extreme(mask, w, h, 5, true), out = new Float32Array(mask.length);
  for (let i = 0; i < out.length; i++) { const behind = at - depth[i], t = Math.min(1, Math.max(0, (behind - 0.1) / 0.12)); out[i] = Math.min(1, Math.max(0, (grown[i] - 0.3) * 2.2)) * (1 - t * t * (3 - 2 * t)); }
  return out;
}

/**
 * Painting networks sometimes invent colours that are nowhere near the scene. Texture is kept, but broad
 * colour is pulled toward what surrounds the hole.
 */
export function calmPaint(painted: Uint8ClampedArray, hole: Uint8Array, w: number, h: number, trust = 0.35) {
  const S = 12, lw = Math.ceil(w / S), lh = Math.ceil(h / S), n = lw * lh, mean = new Float32Array(n * 3), around = new Float32Array(n * 3), count = new Float32Array(n), known = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = ((y / S) | 0) * lw + ((x / S) | 0), k = hole[i] ? 0 : 1;
    count[j]++; known[j] += k;
    for (let c = 0; c < 3; c++) { const v = painted[i * 4 + c]; mean[j * 3 + c] += v; if (k) around[j * 3 + c] += v; }
  }
  const ok = new Uint8Array(n);
  for (let j = 0; j < n; j++) { for (let c = 0; c < 3; c++) { mean[j * 3 + c] /= count[j]; if (known[j]) around[j * 3 + c] /= known[j]; } ok[j] = known[j] > count[j] * 0.3 ? 1 : 0; }
  const ref = pushPull(around, ok, lw, lh, 3), at = (m: Float32Array, c: number, fx: number, fy: number) => {
    const x0 = Math.max(0, Math.min(lw - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(lh - 1, Math.floor(fy))), x1 = Math.min(lw - 1, x0 + 1), y1 = Math.min(lh - 1, y0 + 1), tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    return (m[(y0 * lw + x0) * 3 + c] * (1 - tx) + m[(y0 * lw + x1) * 3 + c] * tx) * (1 - ty) + (m[(y1 * lw + x0) * 3 + c] * (1 - tx) + m[(y1 * lw + x1) * 3 + c] * tx) * ty;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!hole[i]) continue;
    const fx = (x + 0.5) / S - 0.5, fy = (y + 0.5) / S - 0.5, d = [0, 1, 2].map((c) => at(ref, c, fx, fy) - at(mean, c, fx, fy));
    const l = d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11;
    // Brightness may differ (shadows are real); hue may not.
    for (let c = 0; c < 3; c++) painted[i * 4 + c] += l * (1 - trust) * 0.6 + (d[c] - l) * (1 - trust * 0.4);
  }
}

/** Index of the photo pixel a padded pixel mirrors. */
export const mirrored = (v: number, n: number) => { const p = Math.abs(v) % (2 * n - 2 || 1); return p < n ? p : 2 * n - 2 - p; };

/** Extends every layer past the frame by mirroring, which always meets the photo without a seam. */
export function padLayers(l: Layers, pad: number): Maps {
  const padX = Math.round(l.w * pad), padY = Math.round(l.h * pad), w = l.w + padX * 2, h = l.h + padY * 2, n = w * h;
  const out: Maps = { w, h, padX, padY, front: new Float32Array(n), back: new Float32Array(n), mid: new Float32Array(n), midOn: new Uint8Array(n), cut: new Uint8Array(n), hole: new Uint8Array(n), subject: new Uint8Array(n) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = mirrored(x - padX, l.w), sy = mirrored(y - padY, l.h), i = y * w + x, j = sy * l.w + sx;
    // Below the frame the ground keeps coming toward us; mirroring its depth would fold it back up.
    const k = y >= h - padY ? (l.h - 1) * l.w + sx : j;
    out.front[i] = l.front[k]; out.back[i] = l.back[k]; out.mid[i] = l.mid[k]; out.midOn[i] = l.midOn[k]; out.cut[i] = l.cut[k]; out.hole[i] = l.hole[j]; out.subject[i] = l.subject[j];
  }
  return out;
}

/** Diffuses values inside the mask; creases in hidden depth would show as folds. */
function relax(v: Float32Array, mask: Uint8Array, w: number, h: number, passes: number) {
  for (let p = 0; p < passes; p++) {
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const c = v[i];
      let s = c * 2, n = 2;
      for (const o of [-1, 1, -w, w]) if (Math.abs(v[i + o] - c) < TEAR * 2) { s += v[i + o]; n++; }
      v[i] = s / n;
    }
  }
}

/** Picks the most prominent connected subject and a point that is really on it, not between two of them. */
export function findSubject(disparity: Float32Array, subject: Float32Array, w: number, h: number): { disparity: number; x: number; y: number; found: boolean } {
  const label = new Int32Array(w * h), stack: number[] = [];
  let best: { score: number; id: number; x: number; y: number } | null = null, id = 0;
  for (let s = 0; s < label.length; s++) {
    if (label[s] || subject[s] < 0.5) continue;
    id++; label[s] = id; stack.push(s);
    let n = 0, sx = 0, sy = 0, near = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i / w) | 0;
      n++; sx += x; sy += y; near += disparity[i];
      if (x > 0 && !label[i - 1] && subject[i - 1] >= 0.5) { label[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && !label[i + 1] && subject[i + 1] >= 0.5) { label[i + 1] = id; stack.push(i + 1); }
      if (y > 0 && !label[i - w] && subject[i - w] >= 0.5) { label[i - w] = id; stack.push(i - w); }
      if (y < h - 1 && !label[i + w] && subject[i + w] >= 0.5) { label[i + w] = id; stack.push(i + w); }
    }
    const x = sx / n, y = sy / n, off = Math.hypot(x / w - 0.5, y / h - 0.5), score = n * (1.2 - off) * (0.6 + near / n);
    if (n > w * h * 0.004 && (!best || score > best.score)) best = { score, id, x, y };
  }
  if (!best) return { disparity: centreDepth(disparity, w, h), x: 0.5, y: 0.5, found: false };
  const depths: number[] = []; let px = 0, py = 0, close = Infinity;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x;
    if (label[i] !== best.id) continue;
    depths.push(disparity[i]);
    const d = (x - best.x) ** 2 + (y - best.y) ** 2;
    if (d < close) { close = d; px = x; py = y; }
  }
  depths.sort((a, b) => a - b);
  return { disparity: depths[depths.length >> 1], x: (px + 0.5) / w, y: (py + 0.5) / h, found: true };
}

function centreDepth(d: Float32Array, w: number, h: number): number {
  const mid: number[] = [];
  for (let y = (h * 0.35) | 0; y < h * 0.65; y += 2) for (let x = (w * 0.35) | 0; x < w * 0.65; x += 2) mid.push(d[y * w + x]);
  mid.sort((a, b) => a - b);
  return mid[(mid.length * 0.6) | 0] ?? 0.5;
}
