import { noise } from '../math.ts';
import { clamp, smooth, spring } from './poses.ts';
import { lines, shotAt, type Film, type Line, type Said } from './film.ts';

/**
 * Words on the picture. The size of the type is the loudness of the voice: thunder fills the whole width and shakes, a boy who says two
 * words gets two small words. Every word comes at the moment it is spoken and stays readable: two lines at most, clear of faces.
 */
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const WIDE = '"Archivo Variable", sans-serif', BOOK = '"Newsreader Variable", "Newsreader", serif';
interface Word { text: string; at: number; end: number; loud: boolean }
/** When each written word is spoken. The voice sometimes counts words differently, then they share its time by length. */
function timed(l: Line, v: Said | undefined): Word[] {
  const w = l.text.split(' ').filter(Boolean), spoken = v?.words ?? [], d = v?.d ?? 1, all = w.join('').length; let run = 0;
  return w.map((raw, i) => { const a = spoken.length === w.length ? spoken[i][1] : (run / all) * d; run += raw.length; const b = spoken.length === w.length ? spoken[i][2] : (run / all) * d, letters = raw.replace(/[^\p{L}]/gu, ''), loud = letters.length > 1 && letters === letters.toUpperCase(); return { text: raw, at: a, end: b, loud }; });
}
/** Breaks into lines no wider than `max`, as even as two lines can be. */
function rows(g: Ctx, words: Word[], width: (w: Word) => number, gap: number, max: number): Word[][] { const total = words.reduce((n, w) => n + width(w) + gap, -gap); if (total <= max || words.length < 2) return [words]; let best = 1, off = Infinity, run = 0; for (let i = 1; i < words.length; i++) { run += width(words[i - 1]) + gap; const q = Math.max(run - gap, total - run); if (q < off) { off = q; best = i; } } void g; return [words.slice(0, best), words.slice(best)]; }
const font = (g: Ctx, size: number, weight: number, family: string, o: { italic?: boolean; stretch?: number } = {}) => { g.font = `${o.italic ? 'italic ' : ''}${weight} ${size}px ${family}`; if ('fontStretch' in g) (g as unknown as { fontStretch: string }).fontStretch = (o.stretch ?? 100) >= 125 ? 'expanded' : (o.stretch ?? 100) <= 75 ? 'condensed' : 'normal'; };

function told(g: Ctx, l: Line, ws: Word[], t: number, gone: number, w: number, h: number, y: number) {
  const u = w / 1080, size = 82 * u, gap = 19 * u, set = (q: Word) => font(g, q.loud ? size * 1.24 : size, q.loud ? 700 : 560, BOOK, { italic: q.loud }), text = (q: Word) => (q.loud ? q.text.toLowerCase().replace(/^\p{L}/u, (c) => (l.text.startsWith(q.text) ? c.toUpperCase() : c)) : q.text), width = (q: Word) => { set(q); return g.measureText(text(q)).width; };
  const all = rows(g, ws, width, gap, 900 * u); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  all.forEach((row, j) => { let x = (w - row.reduce((n, q) => n + width(q) + gap, -gap)) / 2; const base = h * y + (j - (all.length - 1) / 2) * size * 1.16; for (const q of row) { const k = smooth(-0.05, 0.1, t - q.at), live = t < q.end + 0.06; set(q); g.globalAlpha = k * gone; g.shadowColor = 'rgba(0,0,0,.72)'; g.shadowBlur = 26 * u; g.shadowOffsetY = 3 * u; g.fillStyle = live ? '#fffdf6' : '#efe6d6'; const yy = base + (1 - k) * 22 * u; g.fillText(text(q), x, yy); g.shadowBlur = 5 * u; g.fillText(text(q), x, yy); x += width(q) + gap; } });
}
/** Thunder: as wide as the picture, one blow for every word. */
function roared(g: Ctx, ws: Word[], t: number, gone: number, w: number, h: number, y: number, env: (t: number) => number) {
  const u = w / 1080, max = 950 * u, sets: Word[][] = []; for (const q of ws) { const last = sets.at(-1); if (last && [...last, q].map((x) => x.text).join(' ').length <= 10) last.push(q); else sets.push([q]); }
  const fit = sets.map((row) => { font(g, 100 * u, 900, WIDE, { stretch: 125 }); return Math.min(235 * u, (100 * u * max) / g.measureText(row.map((q) => q.text).join(' ')).width); }), lead = 0.86, total = fit.reduce((n, f) => n + f * lead, 0); let top = h * y - total / 2; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  sets.forEach((row, j) => { const at = row[0].at, q = t - at; top += fit[j] * lead; if (q < -0.02) return; const loud = env(t), hit = Math.exp(-Math.max(0, q) * 13), k = 1 + 0.5 * hit, jx = (noise(t * 31, j) - 0.5) * (18 + 40 * hit) * u * (0.25 + loud), jy = (noise(t * 27, j + 9) - 0.5) * (14 + 40 * hit) * u * (0.25 + loud);
    g.save(); g.translate(w / 2 + jx, top - fit[j] * 0.36 + jy); g.rotate((noise(t * 19, j + 4) - 0.5) * 0.03 * (0.4 + loud + hit)); g.scale(k, k); font(g, fit[j], 900, WIDE, { stretch: 125 }); g.globalAlpha = gone * smooth(-0.02, 0.03, q); let x = -g.measureText(row.map((a) => a.text).join(' ')).width / 2; const sp = g.measureText(' ').width; g.textAlign = 'left';
    for (const a of row) { const v = smooth(-0.02, 0.05, t - a.at); g.globalAlpha = gone * v; g.shadowColor = 'rgba(70,150,255,.95)'; g.shadowBlur = (50 + 90 * loud + 120 * hit) * u; g.shadowOffsetY = 0; g.fillStyle = '#eaf6ff'; g.fillText(a.text, x, fit[j] * 0.36); g.shadowColor = 'rgba(4,12,26,.9)'; g.shadowBlur = 16 * u; g.shadowOffsetY = 6 * u; g.fillText(a.text, x, fit[j] * 0.36); x += g.measureText(a.text).width + sp; } g.restore(); });
}
/** Somebody who never raises the voice. It is simply there. */
function plain(g: Ctx, text: string, t: number, gone: number, w: number, h: number, y: number, size: number, colour: string) { const u = w / 1080; font(g, size * u, 540, WIDE, { stretch: 100 }); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.globalAlpha = gone * smooth(-0.02, 0.06, t); g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 22 * u; g.shadowOffsetY = 2 * u; g.fillStyle = colour; g.fillText(text, w / 2, h * y); g.shadowBlur = 5 * u; g.fillText(text, w / 2, h * y); }
/** The smallest voice in the sky: lower case, a little wobbly, one letter after the other. */
function squeaked(g: Ctx, text: string, t: number, d: number, gone: number, w: number, h: number, y: number) { const u = w / 1080; font(g, 60 * u, 600, WIDE); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; const n = [...text], k = clamp(t / (d * 0.85)) * n.length; let x = (w - g.measureText(text).width) / 2; n.forEach((c, i) => { const q = clamp(k - i); g.globalAlpha = gone * q; g.shadowColor = 'rgba(20,40,70,.8)'; g.shadowBlur = 18 * u; g.shadowOffsetY = 2 * u; g.fillStyle = '#ffffff'; const yy = h * y + Math.sin(t * 9 + i * 0.7) * 3.2 * u + (1 - spring(q, 4, 0.3)) * 10 * u; g.fillText(c, x, yy); g.shadowBlur = 4 * u; g.fillText(c, x, yy); x += g.measureText(c).width; }); }

/** True when there is anything to draw at the second `T`. */
export function drawTitles(g: Ctx, film: Film, said: Record<string, Said>, T: number, w: number, h: number): boolean {
  const { shot, from } = shotAt(film, T + 1e-4), t = T - from; let any = false;
  for (const l of lines(shot)) {
    if (!l.text) continue;
    const v = said[l.id], q = t - l.at, d = v?.d ?? 1, hold = l.who === 'rook' ? 0.5 : 0.3, gone = Math.min(1, (d + hold - q) / 0.12); if (q < -0.06 || gone <= 0) continue; any = true; g.save(); const y = l.y ?? 0.735;
    if (l.who === 'storm') roared(g, timed(l, v), q, gone, w, h, y, (t) => { const i = Math.floor(t * 60); return v?.env[i] ?? 0; }); else if (l.who === 'rook') plain(g, l.text, q, gone, w, h, l.y ?? 0.79, 70, '#ffffff'); else if (l.who === 'tiny') squeaked(g, l.text, q, d, gone, w, h, y); else told(g, l, timed(l, v), q, gone, w, h, y); g.restore();
  }
  return any;
}
