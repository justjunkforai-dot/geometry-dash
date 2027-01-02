import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { Shot } from '../../engine/types.ts';
import { speedAt } from '../../engine/moves/speed.ts';
import { clamp } from '../../engine/math.ts';
import { assetOf, assetUrl, pictureBlob } from '../state/library.ts';
import type { ClipFrames, Picture } from './frame.ts';

/** Seconds into the source file for a moment of the shot. The speed curve works on clips too. */
export const clipTime = (shot: Shot, t: number) => shot.clip!.start + speedAt(shot.speed, t, shot.curve) * shot.clip!.length;

/* ---- Live: the browser's own player, steered along. ---- */

const players = new Map<string, { video: HTMLVideoElement; used: number }>();
/** `apart` gives the second picture of a split film a player of its own, as the same clip may also be a shot. */
function playerFor(source: string, apart = false): HTMLVideoElement | null {
  const key = apart ? `${source}#apart` : source, hit = players.get(key);
  if (hit) { hit.used = performance.now(); return hit.video; }
  const asset = assetOf(source);
  if (!asset) return null;
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto'; video.crossOrigin = 'anonymous';
  void assetUrl(asset).then((u) => { video.src = u; }, () => {});
  players.set(key, { video, used: performance.now() });
  if (players.size > 6) { const [old] = [...players].sort((a, b) => a[1].used - b[1].used)[0]; players.get(old)!.video.removeAttribute('src'); players.delete(old); }
  return video;
}
export function liveClips(playing: () => boolean): ClipFrames {
  return (shot, t) => {
    const v = playerFor(shot.source, shot.id === 'split');
    if (!v || v.readyState < 2) return null;
    const want = clipTime(shot, t), off = want - v.currentTime;
    if (playing()) {
      const slope = (clipTime(shot, Math.min(1, t + 0.02)) - clipTime(shot, Math.max(0, t - 0.02))) / (0.04 * shot.duration);
      if (Math.abs(off) > 0.3) v.currentTime = want;
      // Small errors are caught up by playing slightly faster or slower, which nobody notices.
      v.playbackRate = clamp(slope + off * 1.5, 0.1, 8);
      if (v.paused) void v.play().catch(() => {});
    } else { if (!v.paused) v.pause(); if (Math.abs(off) > 0.02 && !v.seeking) v.currentTime = want; }
    return { source: v, width: v.videoWidth, height: v.videoHeight };
  };
}
export const restClips = () => { for (const { video } of players.values()) if (!video.paused) video.pause(); };
/** True while a paused player is still on its way to the requested frame. */
export const clipsSettling = () => [...players.values()].some((p) => p.video.seeking);

/* ---- Export: every frame decoded exactly, however long it takes. ---- */

export async function exactClips(shots: Shot[]): Promise<{ load(shot: Shot, t: number): Promise<void>; frames: ClipFrames; close(): void }> {
  const sinks = new Map<string, { sink: CanvasSink; input: Input }>(), ready = new Map<string, Picture>();
  for (const s of shots) if (s.clip && !sinks.has(s.source)) {
    const input = new Input({ source: new BlobSource(await pictureBlob(s.source.slice(6))), formats: ALL_FORMATS }), track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error(`"${assetOf(s.source)?.name ?? 'A clip'}" uses a video format this browser cannot decode. Remove it or convert it to H.264.`);
    sinks.set(s.source, { sink: new CanvasSink(track, { poolSize: 3 }), input });
  }
  return {
    async load(shot, t) {
      if (!shot.clip) return;
      const got = await sinks.get(shot.source)!.sink.getCanvas(Math.max(0, clipTime(shot, t)));
      if (got) ready.set(shot.id, { source: got.canvas as HTMLCanvasElement, width: got.canvas.width, height: got.canvas.height });
    },
    frames: (shot) => ready.get(shot.id) ?? null,
    close() { for (const { input } of sinks.values()) input.dispose(); },
  };
}

/* ---- The clip's own sound ---- */

const sounds = new Map<string, Promise<AudioBuffer | null>>();
export function clipSound(source: string): Promise<AudioBuffer | null> {
  let s = sounds.get(source);
  if (!s) {
    s = (async () => {
      try { const data = await (await pictureBlob(source.slice(6))).arrayBuffer(); return await new OfflineAudioContext(2, 1, 48000).decodeAudioData(data); } catch { return null; /* silent clip, or a format without readable sound */ }
    })();
    sounds.set(source, s);
  }
  return s;
}
/** Sound only makes sense when the clip runs at its own pace. */
export const keepsItsSound = (s: Shot) => !!s.clip && s.sound.on && s.speed === 'linear' && Math.abs(s.clip.length / s.duration - 1) < 0.02;
