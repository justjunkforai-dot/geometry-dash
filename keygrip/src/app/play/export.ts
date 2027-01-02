import { encodeVideo, type EncodeResult, type ExportQuality } from '../../engine/export/index.ts';
import { layout } from '../../engine/film.ts';
import type { Film } from '../../engine/types.ts';
import type { Quality } from '../../engine/gl/renderer.ts';
import { aimed } from '../state/film.ts';
import { ensure, peek } from '../state/scenes.ts';
import { exactClips } from './clips.ts';
import { drawFilm, filmAspect, QUALITY } from './frame.ts';
import { mixFilm } from './sound.ts';
import { suspend } from './player.ts';
import { fontReady } from './titles.ts';
import { speakFilm } from './voice.ts';

export type Size = 720 | 1080 | 1440 | 2160;
const MOMENTS: Record<ExportQuality, number> = { draft: 3, high: 10, master: 18 };
export const SIZES: { value: Size; label: string }[] = [{ value: 720, label: '720p' }, { value: 1080, label: '1080p' }, { value: 1440, label: '1440p' }, { value: 2160, label: '4K' }];

const even = (v: number) => Math.round(v / 2) * 2;
/** `size` is the short side, as in "1080p", whatever way the frame is turned. */
export function exportSize(film: Film, size: Size): { width: number; height: number } {
  const a = filmAspect(film);
  return a >= 1 ? { width: even(size * a), height: size } : { width: size, height: even(size / a) };
}

export interface ExportJob { film: Film; size: Size; quality: ExportQuality; sound: boolean; prefer?: 'mp4' | 'webm'; signal: AbortSignal; preview?: CanvasRenderingContext2D; onStage(text: string): void; onProgress(done: number, total: number, fps: number): void }

export async function exportFilm(o: ExportJob): Promise<EncodeResult> {
  if (!o.film.shots.length) throw new Error('There is nothing to export yet. Add a picture first.');
  suspend(true);
  let clips: Awaited<ReturnType<typeof exactClips>> | null = null;
  try {
    let film = await speakFilm(o.film, (done, of) => { if (done < of) o.onStage(`Speaking line ${done + 1} of ${of}`); }, o.signal); const lay = layout(film);
    o.onStage('Preparing pictures');
    await Promise.all([...new Set(film.shots.filter((s) => !s.clip).map((s) => s.source))].map(ensure));
    film = aimed(film, peek, filmAspect(film));
    await fontReady();
    clips = await exactClips(film.shots);
    const reader = clips;
    o.onStage('Mixing sound');
    const audio = o.sound ? await mixFilm(film) : null;
    o.signal.throwIfAborted();
    const { width, height } = exportSize(film, o.size), canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const g = canvas.getContext('2d', { alpha: false })!, frames = Math.max(1, Math.round(lay.total * film.fps));
    const quality: Quality = { ...QUALITY.final, moments: MOMENTS[o.quality], grid: o.quality === 'draft' ? QUALITY.live.grid : QUALITY.final.grid };
    o.onStage('Rendering');
    return await encodeVideo({
      width, height, fps: film.fps, frames, canvas, audio, quality: o.quality, prefer: o.prefer, signal: o.signal,
      async draw(i) {
        const time = i / film.fps;
        for (const p of lay.placed) if (p.shot.clip && time >= p.start && time < p.end) await reader.load(p.shot, (time - p.start) / p.shot.duration);
        if (!drawFilm(g, { lay, time, width, height, quality, frameTime: 1 / film.fps, clip: reader.frames, captions: film })) throw new Error(`Frame ${i + 1} could not be drawn, because one of the pictures is missing.`);
        if (o.preview && i % 3 === 0) o.preview.drawImage(canvas, 0, 0, o.preview.canvas.width, o.preview.canvas.height);
      },
      onProgress: o.onProgress,
    });
  } finally { clips?.close(); suspend(false); }
}

/** One finished frame as a picture, for thumbnails, references for video models, and stills. */
export async function still(film: Film, time: number, size: Size = 1080, words = true): Promise<Blob> {
  const { width, height } = exportSize(film, size), canvas = document.createElement('canvas'), lay = layout(film);
  canvas.width = width; canvas.height = height;
  const p = lay.placed.find((x) => x.shot.clip && time >= x.start && time < x.end), clips = await exactClips(p ? [p.shot] : []);
  try {
    if (p) await clips.load(p.shot, (time - p.start) / p.shot.duration);
    drawFilm(canvas.getContext('2d', { alpha: false })!, { lay, time, width, height, quality: { ...QUALITY.final, moments: 8 }, frameTime: 1 / film.fps, clip: clips.frames, captions: words ? film : undefined });
    return await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The frame could not be saved.'))), 'image/png'));
  } finally { clips.close(); }
}
