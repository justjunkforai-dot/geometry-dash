/** What a file really is: type from its first bytes, size and length from its headers, and conversion when ffmpeg is installed. */
import { execFile, spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { AssetKind } from '../src/engine/types.ts';
import { Problem } from './problem.ts';

const run = promisify(execFile);

export interface FileType { kind: AssetKind; mime: string; ext: string }
export interface Dimensions { width: number; height: number; duration: number }

const TYPES: Record<string, FileType> = {
  jpg: { kind: 'image', mime: 'image/jpeg', ext: 'jpg' }, png: { kind: 'image', mime: 'image/png', ext: 'png' },
  webp: { kind: 'image', mime: 'image/webp', ext: 'webp' }, gif: { kind: 'image', mime: 'image/gif', ext: 'gif' }, avif: { kind: 'image', mime: 'image/avif', ext: 'avif' },
  mp4: { kind: 'video', mime: 'video/mp4', ext: 'mp4' }, mov: { kind: 'video', mime: 'video/quicktime', ext: 'mov' }, webm: { kind: 'video', mime: 'video/webm', ext: 'webm' },
};

/** Bytes needed by `sniff`. */
export const SNIFF_BYTES = 256;

export function sniff(head: Buffer): FileType | null {
  const text = (from: number, to: number) => head.toString('latin1', from, to);
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return TYPES.jpg;
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return TYPES.png;
  if (/^GIF8[79]a$/.test(text(0, 6))) return TYPES.gif;
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return TYPES.webp;
  if (head.length > 4 && head.readUInt32BE(0) === 0x1a45dfa3) return text(0, 80).includes('webm') ? TYPES.webm : null;
  const box = text(4, 8);
  if (box === 'ftyp') {
    const brands = text(8, Math.min(head.length, head.readUInt32BE(0)));
    if (/avi[fs]/.test(brands)) return TYPES.avif;
    if (/^(hei|hev|mif|msf|crx|M4A|M4B)/.test(brands)) return null;
    return brands.startsWith('qt') ? TYPES.mov : TYPES.mp4;
  }
  // QuickTime files from before `ftyp` existed.
  return ['moov', 'mdat', 'wide'].includes(box) ? TYPES.mov : null;
}

/* ---- Dimensions without ffprobe ---- */

type Reader = (at: number, length: number) => Promise<Buffer>;
const NONE: Dimensions = { width: 0, height: 0, duration: 0 };

async function jpegSize(read: Reader, size: number): Promise<Dimensions> {
  let at = 2, turned = false;
  while (at < size) {
    const h = await read(at, 9);
    if (h.length < 9 || h[0] !== 0xff) break;
    const marker = h[1], length = h.readUInt16BE(2);
    if (marker === 0xe1) turned = exifTurned(await read(at + 4, Math.min(length - 2, 4096)));
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = h.readUInt16BE(5), width = h.readUInt16BE(7);
      return turned ? { width: height, height: width, duration: 0 } : { width, height, duration: 0 };
    }
    at += 2 + length;
  }
  return NONE;
}

/** Phones store portrait photos sideways with a note. Browsers turn them, so the size must follow. */
function exifTurned(block: Buffer): boolean {
  if (block.toString('latin1', 0, 4) !== 'Exif' || block.length < 20) return false;
  const tiff = block.subarray(6), little = tiff[0] === 0x49;
  const u16 = (at: number) => (at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const first = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < u16(first); i++) {
    const entry = first + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8) >= 5;
  }
  return false;
}

async function webpSize(read: Reader): Promise<Dimensions> {
  const h = await read(12, 18);
  const kind = h.toString('latin1', 0, 4);
  if (kind === 'VP8X') return { width: 1 + h.readUIntLE(12, 3), height: 1 + h.readUIntLE(15, 3), duration: 0 };
  if (kind === 'VP8 ') return { width: h.readUInt16LE(14) & 0x3fff, height: h.readUInt16LE(16) & 0x3fff, duration: 0 };
  if (kind === 'VP8L') { const bits = h.readUInt32LE(9); return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), duration: 0 }; }
  return NONE;
}

async function avifSize(read: Reader): Promise<Dimensions> {
  const head = await read(0, 8192);
  const at = head.indexOf('ispe', 0, 'latin1');
  return at < 0 || at + 16 > head.length ? NONE : { width: head.readUInt32BE(at + 8), height: head.readUInt32BE(at + 12), duration: 0 };
}

async function mp4Size(read: Reader, size: number): Promise<Dimensions> {
  let moov: Buffer | null = null;
  for (let at = 0; at + 8 <= size;) {
    const h = await read(at, 16);
    if (h.length < 8) break;
    let length = h.readUInt32BE(0);
    if (length === 1 && h.length === 16) length = Number(h.readBigUInt64BE(8));
    if (length === 0) length = size - at;
    if (length < 8) break;
    if (h.toString('latin1', 4, 8) === 'moov') { moov = await read(at, Math.min(length, 32 * 1024 * 1024)); break; }
    at += length;
  }
  if (!moov) return NONE;
  const result = { ...NONE };
  const walk = (from: number, to: number) => {
    for (let at = from; at + 8 <= to;) {
      const length = moov.readUInt32BE(at), name = moov.toString('latin1', at + 4, at + 8);
      if (length < 8 || at + length > to) break;
      const body = at + 8, long = moov[body] === 1;
      if (name === 'trak') walk(body, at + length);
      else if (name === 'mvhd') {
        const scale = moov.readUInt32BE(body + (long ? 20 : 12));
        const ticks = long ? Number(moov.readBigUInt64BE(body + 24)) : moov.readUInt32BE(body + 16);
        if (scale) result.duration = Math.round(ticks / scale * 1000) / 1000;
      } else if (name === 'tkhd') {
        const matrix = body + (long ? 52 : 40);
        const width = moov.readUInt32BE(matrix + 36) >>> 16, height = moov.readUInt32BE(matrix + 40) >>> 16;
        const turned = moov.readInt32BE(matrix) === 0 && moov.readInt32BE(matrix + 4) !== 0;
        if (width && height && !result.width) Object.assign(result, turned ? { width: height, height: width } : { width, height });
      }
      at += length;
    }
  };
  walk(8, moov.length);
  return result;
}

async function readDimensions(file: string, type: FileType): Promise<Dimensions> {
  const handle = await open(file);
  try {
    const { size } = await handle.stat();
    const read: Reader = async (at, length) => {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, at);
      return buffer.subarray(0, bytesRead);
    };
    switch (type.ext) {
      case 'jpg': return await jpegSize(read, size);
      case 'png': { const h = await read(16, 8); return { width: h.readUInt32BE(0), height: h.readUInt32BE(4), duration: 0 }; }
      case 'gif': { const h = await read(6, 4); return { width: h.readUInt16LE(0), height: h.readUInt16LE(2), duration: 0 }; }
      case 'webp': return await webpSize(read);
      case 'avif': return await avifSize(read);
      case 'mp4': case 'mov': return await mp4Size(read, size);
      default: return NONE;
    }
  } catch { return NONE; } finally { await handle.close(); }
}

/* ---- ffmpeg, when it is there ---- */

export interface Tools { ffmpeg: string | null; ffprobe: string | null }

export async function findTools(env: NodeJS.ProcessEnv = process.env): Promise<Tools> {
  const works = (command: string) => run(command, ['-version'], { timeout: 10_000 }).then(() => command, () => null);
  const [ffmpeg, ffprobe] = await Promise.all([works(env.FFMPEG_PATH || 'ffmpeg'), works(env.FFPROBE_PATH || 'ffprobe')]);
  return { ffmpeg, ffprobe };
}

interface VideoInfo extends Dimensions { codec: string; pixels: string }

async function probeVideo(file: string, tools: Tools): Promise<VideoInfo | null> {
  if (!tools.ffprobe) return null;
  try {
    const { stdout } = await run(tools.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-of', 'json',
      '-show_entries', 'stream=codec_name,pix_fmt,width,height,duration:stream_side_data=rotation:format=duration', `file:${file}`], { timeout: 30_000 });
    const data = JSON.parse(stdout);
    const stream = data.streams?.[0];
    if (!stream) return null;
    const turned = Math.abs(Number(stream.side_data_list?.find((d: { rotation?: number }) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
    const [width, height] = turned ? [stream.height, stream.width] : [stream.width, stream.height];
    const duration = Number(data.format?.duration) || Number(stream.duration) || 0;
    return { width, height, duration: Math.round(duration * 1000) / 1000, codec: stream.codec_name ?? '', pixels: stream.pix_fmt ?? '' };
  } catch { return null; }
}

export async function probe(file: string, type: FileType, tools: Tools): Promise<Dimensions> {
  const video = type.kind === 'video' ? await probeVideo(file, tools) : null;
  const { width, height, duration } = video ?? await readDimensions(file, type);
  return { width, height, duration };
}

/** True for files every phone, editor and social site already accepts. */
export async function isPlainH264(file: string, tools: Tools): Promise<boolean> {
  const info = await probeVideo(file, tools);
  return info?.codec === 'h264' && info.pixels === 'yuv420p';
}

/** One at a time: a single encode already uses every core. */
let line: Promise<unknown> = Promise.resolve();

export function toH264(source: string, target: string, tools: Tools, signal?: AbortSignal): Promise<void> {
  const { ffmpeg } = tools;
  if (!ffmpeg) throw new Problem(501, 'Converting to H.264 needs ffmpeg, which is not installed on the server. Install it (brew install ffmpeg, apt install ffmpeg, winget install ffmpeg), then restart Keygrip.');
  const job = line.then(() => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Problem(499, 'The conversion was cancelled.'));
    const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', `file:${source}`,
      '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', `file:${target}`], { stdio: ['ignore', 'ignore', 'pipe'], signal, killSignal: 'SIGKILL' });
    let log = '';
    child.stderr.on('data', (chunk) => { log = (log + chunk).slice(-2000); });
    // When cancelled, wait for the process to be gone: it may still hold the file that is about to be deleted.
    child.on('error', (error) => { if (!signal?.aborted) reject(error); });
    child.on('close', (code) => {
      if (code === 0) return resolve();
      if (signal?.aborted) return reject(new Problem(499, 'The conversion was cancelled.'));
      console.error('ffmpeg failed:', log.trim());
      reject(new Problem(422, 'ffmpeg could not convert this video. The file may be damaged. Try exporting it again.'));
    });
  }));
  line = job.catch(() => {});
  return job;
}
