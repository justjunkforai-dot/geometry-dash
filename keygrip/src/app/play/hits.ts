import type { layout } from '../../engine/film.ts';
import { hitsOf, punchAt, type Hit } from '../../engine/hits.ts';
import { renderHits } from '../../engine/sound/hits.ts';
import type { Film } from '../../engine/types.ts';
import { clamp } from '../../engine/math.ts';
import { timingFor, useVoice } from './voice.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Lay = ReturnType<typeof layout>;

/* Hits change only with the film or its voice, and the player asks for them every frame. */
let kept: { film: Film; takes: unknown; hits: Hit[] } | null = null;
export function hitsFor(film: Film, lay?: Lay): Hit[] {
  const { takes } = useVoice.getState();
  if (!kept || kept.film !== film || kept.takes !== takes) kept = { film, takes, hits: hitsOf(film, timingFor(film), lay) };
  return kept.hits;
}
export const zoomAt = (film: Film | undefined, lay: Lay, time: number) => (film?.edit?.punch ? punchAt(hitsFor(film, lay), time, film.edit.punch) : 1);

let bed: { key: string; buffer: AudioBuffer } | null = null;
/** All hits of the film as one buffer, rendered once and kept until they move. */
export function hitsBuffer(film: Film, lay: Lay): AudioBuffer | null {
  if (!film.edit?.hits || !lay.total) return null;
  const hits = hitsFor(film, lay), key = `${lay.total.toFixed(3)}|${hits.map((h) => `${h.kind}${h.at.toFixed(3)}:${h.strength.toFixed(2)}`).join()}`;
  if (bed?.key === key) return bed.buffer;
  const [l, r] = renderHits(hits, lay.total), buffer = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: 48000 });
  buffer.copyToChannel(l as Float32Array<ArrayBuffer>, 0); buffer.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  bed = { key, buffer }; return buffer;
}

const FACE = '"Archivo Variable", "Archivo", "Helvetica Neue", Arial, sans-serif';
/** The channel's name and the line that shows how far the video is, over everything else. */
export function drawOverlay(g: Ctx, film: Film, lay: Lay, time: number, w: number, h: number) {
  const o = film.overlay; if (!o) return;
  const px = Math.sqrt(w * h) * 0.021, tall = w / h < 0.8;
  g.save();
  if (o.bar) { const t = Math.max(3, h * (tall ? 0.0042 : 0.006)); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, w, t); g.fillStyle = film.captions?.accent ?? '#ffffff'; g.fillRect(0, 0, w * clamp(time / Math.max(0.01, lay.total)), t); }
  const name = o.handle.trim();
  if (name) {
    g.font = `600 normal ${px}px ${FACE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.globalAlpha = 0.72; g.fillStyle = '#ffffff'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = px * 0.5; g.shadowOffsetY = px * 0.06;
    // In a tall frame the bottom belongs to the app's own text, so the name sits above it.
    g.fillText(name, w / 2, tall ? h * 0.795 : h * 0.945, w * 0.8);
  }
  g.restore();
}
