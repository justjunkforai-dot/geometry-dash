import type { Film, Title, TitleStyle } from '../../engine/types.ts';
import { stackOf } from '../../engine/cards.ts';
import { clamp } from '../../engine/math.ts';
import { CAPTION_FONTS, fontCame } from './captions.ts';
import { TALL } from '../../engine/voice/languages.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const TITLE_STYLES: { id: TitleStyle; label: string; hint: string }[] = [
  { id: 'wide', label: 'Wide', hint: 'Opening credits' },
  { id: 'plain', label: 'Plain', hint: 'Says it and steps back' },
  { id: 'stamp', label: 'Stamp', hint: 'Fills the frame' },
  { id: 'stack', label: 'Stack', hint: 'Every line as wide as the rest' },
  { id: 'caption', label: 'Caption', hint: 'Subtitles on a plate' },
];
const FACE = '"Archivo Variable", "Archivo", "Noto Sans Devanagari Variable", "Helvetica Neue", Arial, sans-serif';
const FONT: Record<TitleStyle, { font: (px: number) => string; track: number; lead: number; size: number }> = {
  wide: { font: (px) => `600 expanded ${px}px ${FACE}`, track: 0.02, lead: 1.1, size: 0.075 },
  plain: { font: (px) => `500 normal ${px}px ${FACE}`, track: -0.01, lead: 1.15, size: 0.06 },
  stamp: { font: (px) => `900 condensed ${px}px ${FACE}`, track: -0.02, lead: 0.86, size: 0.2 },
  stack: { font: (px) => `900 condensed ${px}px ${FACE}`, track: -0.015, lead: 0.8, size: 0.2 },
  caption: { font: (px) => `600 normal ${px}px ${FACE}`, track: 0, lead: 1.25, size: 0.036 },
};
export const IN = 0.5, OUT = 0.35;

/** 0 hidden, 1 fully there. `rise` is the way in, `fall` the way out. */
export function presenceOf(t: Title, seconds: number): { rise: number; fall: number } {
  const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3);
  return { rise: seconds < t.start ? 0 : ease((seconds - t.start) / Math.min(t.style === 'stamp' || t.style === 'stack' ? 0.24 : IN, Math.max(0.05, (t.end - t.start) / 2))), fall: seconds > t.end ? 0 : clamp((t.end - seconds) / Math.min(t.style === 'stack' ? 0.14 : OUT, Math.max(0.05, (t.end - t.start) / 2))) };
}

export interface Box { x: number; y: number; w: number; h: number }

/** Draws one title and returns where it ended up, for hit testing. */
export function drawTitle(g: Ctx, t: Title, w: number, h: number, rise = 1, fall = 1): Box {
  const base = FONT[t.style], spec = TALL.test(t.text) ? { ...base, lead: Math.max(1.35, base.lead), track: 0 } : base, short = Math.sqrt(w * h) * 0.75, px = Math.max(6, spec.size * t.size * short), lines = t.text.split('\n'), alpha = Math.min(rise * 1.4, 1) * fall;
  if (t.style === 'stack') return drawStack(g, t, w, h, rise, fall);
  g.save();
  g.font = spec.font(px);
  if ('letterSpacing' in g) (g as { letterSpacing: string }).letterSpacing = `${(spec.track * px + (t.style === 'wide' ? (1 - rise) * 0.14 * px : 0)).toFixed(2)}px`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const widths = lines.map((l) => g.measureText(l).width), tw = Math.max(...widths, px), th = lines.length * px * spec.lead, cx = t.x * w, cy = t.y * h;
  // Long lines shrink to the frame instead of running out of it.
  const fit = Math.min(1, (w * 0.94) / tw), box = { x: cx - (tw * fit) / 2, y: cy - (th * fit) / 2, w: tw * fit, h: th * fit };
  if (alpha <= 0.002) { g.restore(); return box; }
  g.globalAlpha = alpha; g.translate(cx, cy); g.scale(fit, fit);
  if (t.style === 'caption') {
    const pad = px * 0.5;
    lines.forEach((l, i) => {
      const y = (i - (lines.length - 1) / 2) * px * spec.lead;
      g.fillStyle = 'rgba(20,20,20,.82)'; g.fillRect(-widths[i] / 2 - pad, y - (px * spec.lead) / 2, widths[i] + pad * 2, px * spec.lead + 1);
      g.fillStyle = t.color; g.fillText(l, 0, y + px * 0.04);
    });
  } else {
    if (!t.behind) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = px * 0.35; }
    g.fillStyle = t.color;
    lines.forEach((l, i) => {
      const y = (i - (lines.length - 1) / 2) * px * spec.lead;
      if (t.style === 'stamp') {
        // Each line comes up from behind its own baseline.
        g.save(); g.beginPath(); g.rect(-tw, y - px * 0.56, tw * 2, px * 1.06); g.clip();
        g.fillText(l, 0, y + px * 0.04 + (1 - rise) * px); g.restore();
      } else g.fillText(l, 0, y + (t.style === 'plain' ? (1 - rise) * px * 0.35 : 0));
    });
  }
  g.restore();
  return box;
}

/** Lines of one width, each rising from behind its own baseline a moment after the one above. */
function drawStack(g: Ctx, t: Title, w: number, h: number, rise: number, fall: number): Box {
  const { font, track } = FONT.stack, tracking = 'letterSpacing' in g, space = (px: number) => { if (tracking) (g as { letterSpacing: string }).letterSpacing = `${(track * px).toFixed(2)}px`; };
  g.save(); g.font = font(100); space(100);
  const s = stackOf(t.text, w, h, t.size, (l) => g.measureText(l).width / 100), cx = t.x * w, cy = t.y * h, n = s.lines.length, step = 0.16, box = { x: cx - s.w / 2, y: cy - s.h / 2, w: s.w, h: s.h };
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.globalAlpha = fall; g.fillStyle = t.color;
  for (const [i, l] of s.lines.entries()) {
    const up = clamp((rise - i * step) / (1 - step * (n - 1))), base = cy + l.y + l.px * 0.345; if (up <= 0) continue;
    g.save(); g.font = font(l.px); space(l.px);
    // A soft shade keeps the word readable on a bright sky, even where it stands behind something.
    g.beginPath(); g.rect(0, base - l.px * 1.5, w, l.px * (up < 1 ? 1.52 : 2.5)); g.clip(); g.shadowColor = t.color === '#161616' ? 'rgba(255,255,255,.35)' : `rgba(0,0,0,${t.behind ? 0.5 : 0.55})`; g.shadowBlur = Math.min(l.px * 0.22, h * 0.03);
    g.fillText(l.text, cx, base + (1 - up) * l.px * 0.8); g.restore();
  }
  g.restore(); return box;
}

/** Titles on top of the picture, drawn straight onto the output. */
export function drawFront(g: Ctx, titles: Title[], seconds: number, w: number, h: number) {
  for (const t of titles) if (!t.behind && t.text.trim()) { const { rise, fall } = presenceOf(t, seconds); if (rise > 0 && fall > 0) drawTitle(g, t, w, h, rise, fall); }
}

/** Titles that stand in the scene are handed to the renderer as a picture. Redrawn only when something changes. */
let versions = 0;
export class BackTitles {
  private canvas = new OffscreenCanvas(2, 2);
  private key = '';
  private version = 0;
  get(titles: Title[], seconds: number, w: number, h: number) {
    const live = titles.filter((t) => t.behind && t.text.trim()).map((t) => ({ t, ...presenceOf(t, seconds) })).filter((v) => v.rise > 0 && v.fall > 0);
    if (!live.length) return null;
    const k = Math.min(1, 1920 / Math.max(w, h)), cw = Math.round(w * k), ch = Math.round(h * k), key = JSON.stringify([cw, ch, live]);
    if (key !== this.key) {
      this.key = key; this.version = ++versions;
      if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
      const g = this.canvas.getContext('2d')!;
      g.clearRect(0, 0, cw, ch);
      for (const v of live) drawTitle(g, v.t, cw, ch, v.rise, v.fall);
    }
    return { canvas: this.canvas, version: this.version };
  }
}
/** Loads what is needed to draw a text, and letters of other scripts only when it has some. */
export const fontReady = (text = '') => Promise.allSettled([...Object.values(FONT).map((f) => f.font(40)), ...CAPTION_FONTS].map((f) => document.fonts.load(f, TALL.test(text) ? 'Agक' : 'Ag'))).then(fontCame);
export const textOf = (f: Film) => f.shots.map((s) => `${s.line ?? ''} ${s.titles.map((t) => t.text).join(' ')}`).join(' ');
