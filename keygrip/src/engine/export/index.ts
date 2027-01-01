import { AudioBufferSource, BufferTarget, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource, WebMOutputFormat, canEncodeAudio } from 'mediabunny';
import type { AudioCodec, VideoCodec } from 'mediabunny';
import { even, encoderConfig, planVideo } from './config.ts';
import type { Container, ExportQuality, VideoCodecId, VideoPlan } from './config.ts';
import { breathe } from './breathe.ts';
import { frameSource } from './frames.ts';
import type { FrameSource } from './frames.ts';

export type { ExportQuality, VideoCodecId } from './config.ts';

export interface EncodeOptions {
  width: number; height: number; fps: number; frames: number;
  /** Draws frame i into the canvas. May be async. May be called again from 0 if an encoder fails and another takes over. */
  draw: (i: number) => void | Promise<void>;
  /** Must be width x height pixels. */
  canvas: HTMLCanvasElement | OffscreenCanvas;
  audio?: AudioBuffer | null;
  quality: ExportQuality;
  prefer?: Container;
  signal?: AbortSignal;
  /** `done` counts frames that have left the encoder; `fps` is the recent encoding speed. */
  onProgress?: (done: number, total: number, fps: number) => void;
}

export interface EncodeResult {
  blob: Blob; mime: string; extension: Container;
  videoCodec: VideoCodecId; audioCodec: 'aac' | 'opus' | 'pcm' | null;
  width: number; height: number; duration: number;
}

export class ExportUnsupportedError extends Error {
  override name = 'ExportUnsupportedError';
}

const TRACK: Record<VideoCodecId, VideoCodec> = { h264: 'avc', hevc: 'hevc', av1: 'av1', vp9: 'vp9' };
const AUDIO: { codec: AudioCodec; name: 'aac' | 'opus' | 'pcm'; bitrate: number }[] = [
  { codec: 'aac', name: 'aac', bitrate: 256_000 },
  { codec: 'opus', name: 'opus', bitrate: 192_000 },
  // Safari before 26 has a video encoder but no audio encoder. Plain samples are large but never lost.
  { codec: 'pcm-s16', name: 'pcm', bitrate: 0 },
];

const cancelled = () => new DOMException('The export was cancelled.', 'AbortError');
const isWebKit = () => /apple/i.test(navigator.vendor ?? '') || /\b(iPad|iPhone|iPod)\b/.test(navigator.userAgent);

/** Chromium on Linux and Firefox cannot write AAC themselves, and MP4s with anything else stay silent on many players. */
async function haveAac(shape: { numberOfChannels: number; sampleRate: number }) {
  if (await canEncodeAudio('aac', { ...shape, quality: new Quality({ bitrate: 256_000 }) })) return;
  try { (await import('@mediabunny/aac-encoder')).registerAacEncoder(); } catch { /* the next codec in the list is used instead */ }
}

async function pickAudio(container: Container, audio: AudioBuffer) {
  if (container !== 'webm') await haveAac({ numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate });
  for (const option of AUDIO) {
    if (container === 'webm' && option.name !== 'opus') continue;
    const shape = { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate };
    if (option.name === 'pcm' || await canEncodeAudio(option.codec, { ...shape, quality: new Quality({ bitrate: option.bitrate }) })) return option;
  }
  return null;
}

/** One second of sound at a time, so picture and sound end up side by side in the file. */
function slice(audio: AudioBuffer, from: number, to: number): AudioBuffer {
  const part = new AudioBuffer({ length: to - from, numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate });
  for (let c = 0; c < audio.numberOfChannels; c++) part.copyToChannel(audio.getChannelData(c).subarray(from, to), c);
  return part;
}

class PictureError extends Error {}

async function encodeWith(plan: VideoPlan, source: FrameSource, width: number, height: number, o: EncodeOptions): Promise<EncodeResult> {
  const { fps, frames, signal } = o;
  const audio = o.audio?.length ? o.audio : null;
  const sound = audio && await pickAudio(plan.container, audio);
  const output = new Output({
    format: plan.container === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });

  let encoded = 0, speed = 0, mark = performance.now(), marked = 0;
  const config = encoderConfig(plan.codec, plan.codecString, width, height, fps, plan.bitrate);
  const video = new VideoSampleSource({
    codec: TRACK[plan.codec], fullCodecString: config.codec, latencyMode: config.latencyMode,
    quality: new Quality({ bitrate: plan.bitrate, bitrateMode: 'variable' }), keyFrameInterval: 2,
    onEncodedPacket: () => { encoded++; },
  });
  output.addVideoTrack(video, { frameRate: fps });
  const track = audio && sound && new AudioBufferSource({ codec: sound.codec, ...(sound.bitrate ? { quality: new Quality({ bitrate: sound.bitrate }) } : null) });
  if (track) output.addAudioTrack(track);

  let reported = -1;
  const report = () => {
    const now = performance.now(), dt = now - mark;
    if (dt > 250) { const rate = (encoded - marked) / dt * 1000; speed = speed ? speed + (rate - speed) * 0.4 : rate; mark = now; marked = encoded; }
    if (encoded !== reported) o.onProgress?.(reported = encoded, frames, speed);
  };

  let abort = () => {};
  const aborted = new Promise<never>((_, reject) => { abort = () => reject(cancelled()); });
  aborted.catch(() => {});
  signal?.addEventListener('abort', abort, { once: true });
  /** An encoder can hang inside a driver; cancelling must work even then. */
  const orAbort = <T>(work: Promise<T>) => Promise.race([work, aborted]);

  let finished = false;
  try {
    await orAbort(output.start());
    let heard = 0;
    const feedSound = async (seconds: number) => {
      if (!audio || !track) return;
      const end = Math.min(audio.length, Math.round(frames / fps * audio.sampleRate));
      while (heard < end && heard <= seconds * audio.sampleRate) {
        const next = Math.min(end, heard + audio.sampleRate);
        await orAbort(track.add(slice(audio, heard, next)));
        heard = next;
      }
    };
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw cancelled();
      await feedSound(i / fps);
      let frame: VideoFrame;
      try {
        await orAbort(Promise.resolve(o.draw(i)));
        frame = await source.take(Math.round(i / fps * 1e6), Math.round(1e6 / fps));
      } catch (cause) {
        if (signal?.aborted) throw cause;
        throw new PictureError('The picture could not be drawn.', { cause });
      }
      const sample = new VideoSample(frame, { timestamp: i / fps, duration: 1 / fps });
      try { await orAbort(video.add(sample)); } finally { sample.close(); }
      report();
      await breathe();
    }
    await feedSound(frames / fps);
    await orAbort(output.finalize());
    finished = true;
    report();
  } finally {
    signal?.removeEventListener('abort', abort);
    if (!finished) await Promise.race([output.cancel(), new Promise((r) => setTimeout(r, 1000))]);
  }

  const mime = plan.container === 'mp4' ? 'video/mp4' : 'video/webm';
  return {
    blob: new Blob([output.target.buffer!], { type: mime }), mime, extension: plan.container,
    videoCodec: plan.codec, audioCodec: sound?.name ?? null, width, height, duration: frames / fps,
  };
}

/** Encodes a whole clip. Falls through to the next codec when an encoder promises support and then fails. */
export async function encodeVideo(o: EncodeOptions): Promise<EncodeResult> {
  if (o.signal?.aborted) throw cancelled();
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new ExportUnsupportedError('This browser cannot export video. Please use a current version of Chrome, Edge, Safari or Firefox.');
  }
  if (!(o.frames >= 1) || !(o.fps > 0)) throw new RangeError('There is nothing to export: the clip has no frames.');
  if (o.canvas.width !== o.width || o.canvas.height !== o.height) {
    throw new RangeError(`The canvas is ${o.canvas.width}x${o.canvas.height} but the export is ${o.width}x${o.height}.`);
  }
  const width = even(o.width), height = even(o.height);
  const plans = await planVideo({ width, height, fps: o.fps, quality: o.quality, prefer: o.prefer, webkit: isWebKit() });
  if (!plans.length) throw new ExportUnsupportedError(`This browser cannot encode video at ${width}x${height}. Try a smaller size, or a current version of Chrome or Edge.`);

  const source = await frameSource(o.canvas, width, height);
  try {
    let failure: unknown;
    for (const plan of plans) {
      try { return await encodeWith(plan, source, width, height, o); } catch (error) {
        if (o.signal?.aborted) throw cancelled();
        if (error instanceof PictureError) throw error.cause;
        failure = error;
      }
    }
    throw new Error('The video encoder stopped unexpectedly. Try a smaller size or the draft quality.', { cause: failure });
  } finally {
    source.dispose();
  }
}

export async function supportedFormats(width: number, height: number, fps: number): Promise<Record<VideoCodecId, boolean>> {
  const formats = { h264: false, hevc: false, av1: false, vp9: false };
  if (typeof VideoEncoder === 'undefined') return formats;
  for (const { codec } of await planVideo({ width: even(width), height: even(height), fps, quality: 'high', webkit: isWebKit() })) formats[codec] = true;
  return formats;
}
