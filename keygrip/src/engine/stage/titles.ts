import { noise } from '../math.ts';
import { clamp, smooth, spring } from './poses.ts';
import { lines, shotAt, type Film, type Line, type Said } from './film.ts';

/**
 * Words on the picture. The size of the type is the loudness of the voice: thunder fills the whole width and shakes, a boy who says two
 * words gets two small words. Every word comes at the moment it is spoken and stays readable: two lines at most, clear of faces.
 */
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const WIDE = '"Archivo Variable", sans-serif';
interface Word { text: string; at: number; end: number; loud: boolean }
/** When each written word is spoken. The voice sometimes counts words differently, then they share its time by length. */
function timed(l: Line, v: Said | undefined): Word[] {
  const w = l.text.split(' ').filter(Boolean), spoken = v?.words ?? [], d = v?.d ?? 1, all = w.join('').length; let run = 0;
  return w.map((raw, i) => { const a = spoken.length === w.length ? spoken[i][1] : (run / all) * d; run += raw.length; const b = spoken.length === w.length ? spoken[i][2] : (run / all) * d, letters = raw.replace(/[^\p{L}]/gu, ''), loud = letters.length > 1 && letters === letters.toUpperCase(); return { text: raw, at: a, end: b, loud }; });
}
/** Breaks into lines no wider than `max`, as even as two lines can be. */
function rows(g: Ctx, words: Word[], width: (w: Word) => number, gap: number, max: number): Word[][] { const total = words.reduce((n, w) => n + width(w) + gap, -gap); if (total <= max || words.length < 2) return [words]; let best = 1, off = Infinity, run = 0; for (let i = 1; i < words.length; i++) { run += width(words[i - 1]) + gap; const q = Math.max(run - gap, total - run); if (q < off) { off = q; best = i; } } void g; return [words.slice(0, best), words.slice(best)]; }
const font = (g: Ctx, size: number, weight: number, family: string, o: { italic?: boolean; stretch?: number } = {}) => { g.font = `${o.italic ? 'italic ' : ''}${weight} ${size}px ${family}`; if ('fontStretch' in g) (g as unknown as { fontStretch: string }).fontStretch = (o.stretch ?? 100) >= 125 ? 'expanded' : (o.stretch ?? 100) <= 75 ? 'condensed' : 'normal'; };

/** What is on the screen at once: a handful of words, never past the end of a sentence. */
function phrases(ws: Word[]): Word[][] { const out: Word[][] = []; let now: Word[] = [], n = 0; ws.forEach((q, i) => { now.push(q); n += q.text.length + 1; const end = /[.,!?…]$/.test(q.text), next = ws[i + 1]; if (!next || (end && n > 7) || n + next.text.length > 25) { out.push(now); now = []; n = 0; } }); return out; }
/** Whose words they are shows in the colour of the word that is being said. */
const LIVE: Partial<Record<Line['who'], string>> = { juno: '#ffb057', caller: '#ff8d7a', nell: '#7be8dc' };
function told(g: Ctx, l: Line, ws: Word[], t: number, gone: number, w: number, h: number, y: number) {
  const u = w / 1080, size = 92 * u, gap = 33 * u, set = (q: Word) => font(g, q.loud ? size * 1.28 : size, q.loud ? 900 : 800, WIDE), width = (q: Word) => { set(q); return g.measureText(q.text).width; }, parts = phrases(ws);
  let n = 0; while (n + 1 < parts.length && t > parts[n + 1][0].at - 0.05) n++; const part = parts[n], all = rows(g, part, width, gap, 860 * u), tall = part.some((q) => q.loud) ? 1.24 : 1.1; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.lineJoin = 'round';
  all.forEach((row, j) => { const wide = row.reduce((m, q) => m + width(q) + gap, -gap), fit = Math.min(1, (940 * u) / wide); let x = (w - wide * fit) / 2; const base = h * y + (j - (all.length - 1) / 2) * size * tall; for (const q of row) { const k = smooth(-0.02, 0.01, t - q.at), live = t >= q.at - 0.03 && t < q.end + 0.05, wq = width(q) * fit, pop = fit * (1 + 0.09 * Math.exp(-Math.max(0, t - q.at) * 12)); set(q); g.save(); g.globalAlpha = k * gone; g.translate(x + wq / 2, base - size * 0.34); g.scale(pop, pop); g.translate(-wq / 2 / fit, size * 0.34); g.shadowColor = 'rgba(8,6,14,.55)'; g.shadowBlur = 24 * u; g.shadowOffsetY = 6 * u; g.strokeStyle = 'rgba(14,10,20,.94)'; g.lineWidth = 17 * u; g.strokeText(q.text, 0, 0); g.shadowColor = 'transparent'; g.fillStyle = q.loud || live ? (LIVE[l.who] ?? '#ffd84d') : '#ffffff'; g.fillText(q.text, 0, 0); g.restore(); x += wq + gap * fit; } });
}
/** Thunder: as wide as the picture, one blow for every word. */
function roared(g: Ctx, ws: Word[], t: number, gone: number, w: number, h: number, y: number, env: (t: number) => number) {
  const u = w / 1080, max = 950 * u, sets: Word[][] = []; for (const q of ws) { const last = sets.at(-1); if (last && [...last, q].map((x) => x.text).join(' ').length <= 10) last.push(q); else sets.push([q]); }
  const fit = sets.map((row) => { font(g, 100 * u, 900, WIDE, { stretch: 125 }); return Math.min(235 * u, (100 * u * max) / g.measureText(row.map((q) => q.text).join(' ')).width); }), lead = 0.86, total = fit.reduce((n, f) => n + f * lead, 0); let top = h * y - total / 2; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  sets.forEach((row, j) => { const at = row[0].at, q = t - at; top += fit[j] * lead; if (q < -0.02) return; const loud = env(t), hit = Math.exp(-Math.max(0, q) * 13), k = 1 + 0.5 * hit, jx = (noise(t * 31, j) - 0.5) * (18 + 40 * hit) * u * (0.25 + loud), jy = (noise(t * 27, j + 9) - 0.5) * (14 + 40 * hit) * u * (0.25 + loud);
    g.save(); g.translate(w / 2 + jx, top - fit[j] * 0.36 + jy); g.rotate((noise(t * 19, j + 4) - 0.5) * 0.03 * (0.4 + loud + hit)); font(g, fit[j], 900, WIDE, { stretch: 125 }); /* It slams in from close to the lens, but no letter ever leaves the picture. */ const big = Math.min(k, Math.max(1, (w * 0.975) / g.measureText(row.map((a) => a.text).join(' ')).width)); g.scale(big, big); g.globalAlpha = gone * smooth(-0.02, 0.03, q); let x = -g.measureText(row.map((a) => a.text).join(' ')).width / 2; const sp = g.measureText(' ').width; g.textAlign = 'left';
    for (const a of row) { const v = smooth(-0.02, 0.05, t - a.at); g.globalAlpha = gone * v; g.shadowColor = 'rgba(70,150,255,.95)'; g.shadowBlur = (50 + 90 * loud + 120 * hit) * u; g.shadowOffsetY = 0; g.fillStyle = '#eaf6ff'; g.fillText(a.text, x, fit[j] * 0.36); g.shadowColor = 'rgba(4,12,26,.9)'; g.shadowBlur = 16 * u; g.shadowOffsetY = 6 * u; g.fillText(a.text, x, fit[j] * 0.36); x += g.measureText(a.text).width + sp; } g.restore(); });
}
/** Somebody who never raises the voice. It is simply there. */
function plain(g: Ctx, text: string, t: number, gone: number, w: number, h: number, y: number, size: number, colour: string) { const u = w / 1080; font(g, size * u, 640, WIDE, { stretch: 100 }); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.globalAlpha = gone * smooth(-0.02, 0.06, t); g.lineJoin = 'round'; g.strokeStyle = 'rgba(14,10,20,.9)'; g.lineWidth = 13 * u; g.strokeText(text, w / 2, h * y); g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 22 * u; g.shadowOffsetY = 2 * u; g.fillStyle = colour; g.fillText(text, w / 2, h * y); g.shadowBlur = 5 * u; g.fillText(text, w / 2, h * y); }
/** The smallest voice in the sky: lower case, a little wobbly, one letter after the other. */
function squeaked(g: Ctx, text: string, t: number, d: number, gone: number, w: number, h: number, y: number) { const u = w / 1080; font(g, 76 * u, 700, WIDE); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; const n = [...text], k = clamp(t / (d * 0.85)) * n.length; let x = (w - g.measureText(text).width) / 2; n.forEach((c, i) => { const q = clamp(k - i); g.globalAlpha = gone * q; g.shadowColor = 'rgba(20,40,70,.8)'; g.shadowBlur = 18 * u; g.shadowOffsetY = 2 * u; g.fillStyle = '#ffffff'; const yy = h * y + Math.sin(t * 9 + i * 0.7) * 3.2 * u + (1 - spring(q, 4, 0.3)) * 10 * u; g.lineJoin = 'round'; g.lineWidth = 11 * u; g.strokeStyle = 'rgba(14,20,34,.85)'; g.strokeText(c, x, yy); g.fillText(c, x, yy); g.shadowBlur = 4 * u; g.fillText(c, x, yy); x += g.measureText(c).width; }); }

/** True when there is anything to draw at the second `T`. */
/** What goes next, slammed in from close to the lens. It is struck out while it is still being read: gone already. */
function stamped(g: Ctx, text: string, t: number, d: number, w: number, h: number) {
  const u = w / 1080, hit = Math.exp(-Math.max(0, t) * 22), max = 900 * u; font(g, 100 * u, 900, WIDE, { stretch: 125 }); const size = Math.min(200 * u, (100 * u * max) / g.measureText(text).width); font(g, size, 900, WIDE, { stretch: 125 }); const wide = g.measureText(text).width, cut = smooth(0.24, 0.36, t / Math.min(d, 1) * 0.6);
  g.save(); g.translate(w / 2 + (noise(t * 40, 2) - 0.5) * 46 * hit * u, h * 0.155 + (noise(t * 37, 7) - 0.5) * 46 * hit * u); g.scale(1 + 0.75 * hit, 1 + 0.75 * hit); g.globalAlpha = smooth(-0.01, 0.02, t); g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 40 * u; g.shadowOffsetY = 8 * u; g.fillStyle = '#ffffff'; g.fillText(text, 0, 0); g.shadowBlur = 8 * u; g.fillText(text, 0, 0);
  if (cut > 0) { g.shadowBlur = 14 * u; g.fillStyle = '#ff2b2b'; g.fillRect(-wide * 0.54, -size * 0.04, wide * 1.08 * cut, size * 0.13); } g.restore();
}
/** The weight of what he holds in one hand, every digit of it. Real numbers: they grow from one line to three. */
function weighed(g: Ctx, [lead, zeros]: [number, number], t: number, d: number, w: number, h: number) {
  const u = w / 1080, k = 1 - (1 - clamp(t / (d * 0.62))) ** 3, all = String(lead).length + zeros, real = (String(lead) + '0'.repeat(zeros)).split(''), frame = Math.floor(t * 24);
  const text = k >= 1 ? real : real.map((c, i) => (i < Math.ceil(k * 2) && k > 0.5 ? c : String(Math.floor(Math.abs(Math.sin(frame * 12.9 + i * 78.2) * 43758.5) % 10)))).slice(0, Math.max(3, Math.ceil(all * (0.25 + 0.75 * k))));
  const groups: string[] = []; for (let i = text.length; i > 0; i -= 3) groups.unshift(text.slice(Math.max(0, i - 3), i).join('')); const size = 62 * u, rowsOf: string[][] = [[]]; font(g, size, 800, WIDE);
  for (const q of groups) { const last = rowsOf.at(-1)!; if (last.length === 6) rowsOf.push([q]); else last.push(q); }
  g.save(); g.globalAlpha = smooth(0.02, 0.08, t); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#ffffff'; g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 18 * u; const top = h * 0.262; rowsOf.forEach((row, i) => g.fillText(row.join(','), w / 2, top + i * size * 1.06)); font(g, 40 * u, 700, WIDE); g.globalAlpha *= 0.85; g.fillText('kilograms', w / 2, top + (rowsOf.length - 1) * size * 1.06 + 54 * u); g.restore();
}
export function drawTitles(g: Ctx, film: Film, said: Record<string, Said>, T: number, w: number, h: number): boolean {
  const { shot, from } = shotAt(film, T + 1e-4), t = T - from; let any = false;
  for (const l of lines(shot)) {
    if (!l.text) continue;
    const v = said[l.id], q = t - l.at, d = v?.d ?? 1, hold = l.who === 'rook' ? 0.5 : 0.3, gone = Math.min(1, (d + hold - q) / 0.12); if (q < -0.06 || gone <= 0) continue; any = true; g.save(); /* The last fifth belongs to the buttons of the app it is watched in. */ const y = Math.min(0.8, l.y ?? 0.735);
    if (l.who === 'storm') roared(g, timed(l, v), q, gone, w, h, y, (t) => { const i = Math.floor(t * 60); return v?.env[i] ?? 0; }); else if (l.who === 'rook') plain(g, l.text, q, gone, w, h, Math.min(0.76, l.y ?? 0.76), 88, '#ffffff'); else if (l.who === 'tiny') squeaked(g, l.text, q, d, gone, w, h, y); else told(g, l, timed(l, v), q, gone, w, h, y); g.restore();
  }
  if (shot.stamp) { stamped(g, shot.stamp, t, shot.d, w, h); any = true; }
  if (shot.mass) weighed(g, shot.mass, t, shot.d, w, h);
  return any;
}
