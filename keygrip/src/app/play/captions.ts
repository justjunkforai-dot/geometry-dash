import { chunkAt, captionTrack, type CaptionWord, type Chunk } from '../../engine/captions.ts';
import type { layout } from '../../engine/film.ts';
import { clamp } from '../../engine/math.ts';
import type { Captions, CaptionStyle, Film } from '../../engine/types.ts';
import { TALL } from '../../engine/voice/languages.ts';
import { timingFor, useVoice } from './voice.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const SANS = '"Archivo Variable", "Archivo", "Noto Sans Devanagari Variable", "Helvetica Neue", Arial, sans-serif', SERIF = '"Newsreader Variable", "Newsreader", "Noto Sans Devanagari Variable", Georgia, serif';
interface Face { font: (px: number, strong: boolean) => string; size: number; track: number; lead: number; lines: number; upper: boolean; gap: number }
const FACE: Record<CaptionStyle, Face> = {
  punch: { font: (px) => `900 semi-condensed ${px}px ${SANS}`, size: 0.142, track: -0.012, lead: 0.98, lines: 2, upper: true, gap: 0.33 },
  marker: { font: (px) => `800 normal ${px}px ${SANS}`, size: 0.088, track: -0.014, lead: 1.24, lines: 2, upper: false, gap: 0.3 },
  single: { font: (px) => `900 semi-expanded ${px}px ${SANS}`, size: 0.15, track: -0.02, lead: 1, lines: 1, upper: false, gap: 0.24 },
  karaoke: { font: (px) => `760 semi-expanded ${px}px ${SANS}`, size: 0.066, track: -0.01, lead: 1.24, lines: 2, upper: false, gap: 0.27 },
  tape: { font: (px) => `800 semi-condensed ${px}px ${SANS}`, size: 0.084, track: -0.005, lead: 1.3, lines: 3, upper: false, gap: 0.3 },
  quiet: { font: (px, strong) => `${strong ? 'italic ' : ''}500 ${px}px ${SERIF}`, size: 0.068, track: 0, lead: 1.2, lines: 2, upper: false, gap: 0.24 },
};
export const CAPTION_FONTS = Object.values(FACE).flatMap((f) => [f.font(40, false), f.font(40, true)]);

/** Letters are measured again when another font has arrived. */
let arrived = 0; export const fontsSeen = () => arrived; export const fontCame = () => { arrived++; };
interface Word extends CaptionWord { shown: string; x: number; y: number; w: number }
interface Set { words: Word[]; px: number; w: number; h: number; lines: { from: number; to: number; w: number }[] }

/* The track changes only with the film or its voice, and a set of words is measured once per size. */
let kept: { film: Film; takes: unknown; track: Chunk[] } | null = null;
export function trackOf(film: Film, lay?: ReturnType<typeof layout>): Chunk[] {
  const { takes } = useVoice.getState();
  if (!kept || kept.film !== film || kept.takes !== takes) kept = { film, takes, track: captionTrack(film, timingFor(film), lay) };
  return kept.track;
}
const sets = new WeakMap<Chunk, { key: string; set: Set }>();

function setType(g: Ctx, face: Face, px: number, strong = false) { g.font = face.font(px, strong); if ('letterSpacing' in g) (g as { letterSpacing: string }).letterSpacing = `${(face.track * px).toFixed(2)}px`; }
function compose(g: Ctx, chunk: Chunk, c: Captions, w: number, h: number): Set {
  const key = `${c.style}|${c.size}|${w}x${h}|${fontsSeen()}`, had = sets.get(chunk);
  if (had?.key === key) return had.set;
  const base = FACE[c.style], high = chunk.words.some((q) => TALL.test(q.text)), face = high ? { ...base, lead: Math.max(1.32, base.lead * 1.12), track: 0 } : base, most = w * (w / h < 0.8 ? 0.84 : 0.72); let px = face.size * c.size * Math.sqrt(w * h) * 0.75, set: Set;
  for (let tries = 0; ; tries++) {
    const gap = px * face.gap, words: Word[] = chunk.words.map((q) => { const shown = show(q.text, c.style, face.upper); setType(g, face, px, q.strong); return { ...q, shown, x: 0, y: 0, w: g.measureText(shown).width }; });
    const total = words.reduce((a, q) => a + q.w, 0) + gap * (words.length - 1), rows = Math.min(face.lines, Math.max(1, Math.ceil(total / most))), lines: Set['lines'] = [];
    // Lines of even length, longest at the top when they cannot be.
    let from = 0;
    for (let r = 0; r < rows; r++) {
      const left = words.slice(from).reduce((a, q) => a + q.w + gap, -gap), goal = left / (rows - r); let to = from, run = -gap;
      while (to < words.length && (r === rows - 1 || run + gap + words[to].w / (r ? 2 : 2.4) <= goal || to === from) && words.length - to > rows - r - 1) { run += gap + words[to].w; to++; }
      lines.push({ from, to, w: run }); from = to;
    }
    const wide = Math.max(...lines.map((l) => l.w)), tall = rows * px * face.lead;
    if (wide > most && tries < 6) { px *= Math.max(0.5, (most / wide) * 0.985); continue; }
    lines.forEach((l, r) => { let x = -l.w / 2; for (let i = l.from; i < l.to; i++) { words[i].x = x + words[i].w / 2; words[i].y = (r - (rows - 1) / 2) * px * face.lead; x += words[i].w + gap; } });
    set = { words, px, w: wide, h: tall, lines }; break;
  }
  sets.set(chunk, { key, set }); return set;
}
function show(text: string, style: CaptionStyle, upper: boolean): string {
  // Big captions read better without the small marks; questions and shouts keep theirs.
  let s = style === 'quiet' || style === 'karaoke' ? text : text.replace(/^["'“”‘(]+|["”)]+$/g, '').replace(/[.,;:…।]+$/g, '').replace(/^[–—-]+|[–—]+$/g, '');
  if (!s) s = text; return upper ? s.toLocaleUpperCase() : s;
}

const ease = (v: number) => v * v * (3 - 2 * v);
/** Quick out, a little past, and back: how a word lands. */
const land = (t: number, from: number) => (t <= 0 ? from : 1 - (1 - from) * Math.exp(-15 * t) * Math.cos(22 * t));
const dark = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16), l = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * l((n >> 16) & 255) + 0.7152 * l((n >> 8) & 255) + 0.0722 * l(n & 255) < 0.3; };
const inkOn = (hex: string) => (dark(hex) ? '#ffffff' : '#111111');

/** Draws whatever is being said at `time`. Everything depends on time alone, so a preview and an export match frame by frame. */
export function drawCaptions(g: Ctx, film: Film, lay: ReturnType<typeof layout>, time: number, w: number, h: number) {
  const c = film.captions; if (!c?.on) return;
  const chunk = chunkAt(trackOf(film, lay), time); if (!chunk) return;
  const set = compose(g, chunk, c, w, h), face = FACE[c.style], { px } = set, t = time - chunk.start, out = clamp((chunk.end - time) / 0.08);
  g.save(); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const half = set.h / 2 + px * 0.25, y = clamp(c.y * h, half + h * 0.03, h - half - h * 0.03);
  g.translate(w / 2, y);
  const active = (q: Word, i: number) => time >= q.at - 0.03 && (i === set.words.length - 1 || time < set.words[i + 1].at - 0.03), base = px * 0.335;
  const shadow = (a: number, blur: number, dy = 0) => { g.shadowColor = `rgba(0,0,0,${a})`; g.shadowBlur = blur; g.shadowOffsetY = dy; };
  const at = (q: Word, scale: number, draw: () => void, turn = 0) => { g.save(); g.translate(q.x, q.y); if (turn) g.rotate(turn); g.scale(scale, scale); setType(g, face, px, q.strong); draw(); g.restore(); };
  const tail = c.style === 'punch' || c.style === 'single' ? 1 : out;
  if (c.style === 'punch' || c.style === 'single') {
    const all = land(t, 0.78); g.scale(all, all); g.globalAlpha = clamp(0.4 + t / 0.05) * tail;
    const ring = (q: Word, scale: number) => at(q, scale, () => { shadow(0.45, px * 0.16, px * 0.05); g.strokeStyle = '#101010'; g.lineWidth = px * 0.17; g.strokeText(q.shown, 0, base); });
    const size = (q: Word, i: number) => (c.style === 'single' ? 1 : 1 + 0.055 * ease(clamp((time - q.at + 0.03) / 0.07)) * (1 - ease(clamp((time - (set.words[i + 1]?.at ?? 1e9) + 0.03) / 0.1))));
    // All outlines first, so no word's edge lies on its neighbour.
    set.words.forEach((q, i) => ring(q, size(q, i)));
    set.words.forEach((q, i) => at(q, size(q, i), () => { g.fillStyle = (c.style === 'single' ? q.strong : active(q, i) || q.strong) ? c.accent : '#ffffff'; g.fillText(q.shown, 0, base); }));
  } else if (c.style === 'marker') {
    g.globalAlpha = clamp(t / 0.06) * tail; g.translate(0, (1 - land(t, 0)) * px * 0.12);
    let i = set.words.findIndex(active); if (i < 0) i = 0;
    const q = set.words[i], p = set.words[i - 1], k = p ? ease(clamp((time - q.at + 0.03) / 0.09)) : 1, same = p && p.y === q.y, mix = (a: number, b: number) => a + (b - a) * k;
    const padX = px * 0.17, bx = same ? mix(p.x, q.x) : q.x, bw = (same ? mix(p.w, q.w) : q.w * (0.6 + 0.4 * k)) + padX * 2, bh = px * 1.14;
    set.words.forEach((x) => at(x, 1, () => { shadow(0.55, px * 0.22, px * 0.03); g.strokeStyle = 'rgba(16,16,16,.9)'; g.lineWidth = px * 0.1; g.strokeText(x.shown, 0, base); }));
    g.fillStyle = c.accent; g.beginPath(); g.roundRect(bx - bw / 2, q.y - bh / 2, bw, bh, px * 0.16); g.fill();
    // White outside the highlighter, dark inside it, also while it is on its way.
    const ink = (colour: string, inside: boolean) => { g.save(); g.beginPath(); if (!inside) g.rect(-w, -h, w * 2, h * 2); g.roundRect(bx - bw / 2, q.y - bh / 2, bw, bh, px * 0.16); g.clip('evenodd'); set.words.forEach((x) => at(x, 1, () => { g.fillStyle = colour; g.fillText(x.shown, 0, base); })); g.restore(); };
    ink('#ffffff', false); ink(inkOn(c.accent), true);
  } else if (c.style === 'karaoke') {
    g.globalAlpha = clamp(t / 0.12) * tail;
    set.words.forEach((q) => at(q, 1, () => {
      const k = clamp((time - q.at + 0.02) / Math.max(0.08, q.end - q.at));
      shadow(0.6, px * 0.3, px * 0.03); g.strokeStyle = 'rgba(16,16,16,.62)'; g.lineWidth = px * 0.1; g.strokeText(q.shown, 0, base); g.fillStyle = 'rgba(255,255,255,.86)'; g.fillText(q.shown, 0, base);
      if (k > 0) { g.shadowColor = 'transparent'; g.beginPath(); g.rect(-q.w / 2 - px * 0.1, -px, (q.w + px * 0.2) * k, px * 2); g.clip(); g.fillStyle = q.strong || c.accent !== '#f3f3f2' ? c.accent : '#ffffff'; g.fillText(q.shown, 0, base); }
    }));
  } else if (c.style === 'tape') {
    g.globalAlpha = tail;
    set.words.forEach((q, i) => {
      const since = time - q.at + 0.05; if (since < 0) return;
      const tone = q.strong ? c.accent : '#f6f5f2', turn = (((chunk.index * 7 + i * 13) % 5) - 2) * 0.011, padX = px * 0.2, bh = px * 1.16;
      at(q, 1 + 0.22 * Math.exp(-since * 26), () => { g.globalAlpha = tail * clamp(since / 0.035); shadow(0.4, px * 0.14, px * 0.06); g.fillStyle = tone; g.fillRect(-q.w / 2 - padX, -bh / 2, q.w + padX * 2, bh); g.shadowColor = 'transparent'; g.fillStyle = inkOn(tone); g.fillText(q.shown, 0, base); }, turn);
    });
  } else {
    g.globalAlpha = ease(clamp(t / 0.16)) * clamp((chunk.end - time) / 0.14);
    set.words.forEach((q) => at(q, 1, () => { shadow(0.8, px * 0.45, px * 0.03); g.strokeStyle = 'rgba(16,16,16,.42)'; g.lineWidth = px * 0.09; g.strokeText(q.shown, 0, px * 0.28); g.fillStyle = q.strong ? c.accent : '#fbfaf6'; g.fillText(q.shown, 0, px * 0.28); g.shadowBlur = px * 0.1; g.fillText(q.shown, 0, px * 0.28); }));
  }
  g.restore();
}
