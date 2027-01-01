/** Codec strings, levels and bitrates. Pure, so every choice can be tested without an encoder. */

export type VideoCodecId = 'h264' | 'hevc' | 'av1' | 'vp9';
export type Container = 'mp4' | 'webm';
export type ExportQuality = 'draft' | 'high' | 'master';

interface Level { id: string; /** largest picture */ size: number; /** largest picture rate per second */ rate: number; /** bits per second */ bits: number }
const level = (id: string, size: number, rate: number, megabits: number): Level => ({ id, size, rate, bits: megabits * 1e6 });

/** H.264 counts in 16x16 macroblocks; bit limits are those of High profile. */
const H264 = [
  level('1e', 1620, 40500, 12.5), level('1f', 3600, 108000, 17.5), level('20', 5120, 216000, 25),
  level('28', 8192, 245760, 25), level('29', 8192, 245760, 62.5), level('2a', 8704, 522240, 62.5),
  level('32', 22080, 589824, 168.75), level('33', 36864, 983040, 300), level('34', 36864, 2073600, 300),
  level('3c', 139264, 4177920, 300), level('3d', 139264, 8355840, 600), level('3e', 139264, 16711680, 1000),
];
/** The rest count luma samples. HEVC and AV1 get the high tier when the bitrate asks for it. */
const HEVC = [
  level('L93', 983040, 33177600, 10), level('L120', 2228224, 66846720, 12), level('L123', 2228224, 133693440, 20),
  level('H120', 2228224, 66846720, 30), level('H123', 2228224, 133693440, 50),
  level('L150', 8912896, 267386880, 25), level('L153', 8912896, 534773760, 40), level('L156', 8912896, 1069547520, 60),
  level('H150', 8912896, 267386880, 100), level('H153', 8912896, 534773760, 160), level('H156', 8912896, 1069547520, 240),
  level('H186', 35651584, 4278190080, 800),
];
const AV1 = [
  level('05M', 1065024, 31950720, 10), level('08M', 2359296, 70778880, 12), level('09M', 2359296, 141557760, 20),
  level('08H', 2359296, 70778880, 30), level('09H', 2359296, 141557760, 50),
  level('12M', 8912896, 267386880, 30), level('13M', 8912896, 534773760, 40), level('14M', 8912896, 1069547520, 60),
  level('12H', 8912896, 267386880, 100), level('13H', 8912896, 534773760, 160), level('14H', 8912896, 1069547520, 240),
  level('18H', 35651584, 4278190080, 800),
];
const VP9 = [
  level('31', 983040, 36864000, 12), level('40', 2228224, 83558400, 18), level('41', 2228224, 160432128, 30),
  level('50', 8912896, 311951360, 60), level('51', 8912896, 588251136, 120), level('52', 8912896, 1176502272, 180),
  level('60', 35651584, 1176502272, 180), level('62', 35651584, 4706009088, 480),
];

const pick = (levels: Level[], size: number, fps: number, bits: number) =>
  (levels.find((l) => size <= l.size && size * fps <= l.rate && bits <= l.bits) ?? levels[levels.length - 1]).id;

/** Codec strings to try, best first. */
export function codecStrings(codec: VideoCodecId, width: number, height: number, fps: number, bits: number, webkit = false): string[] {
  const size = width * height;
  switch (codec) {
    case 'h264': {
      const l = pick(H264, Math.ceil(width / 16) * Math.ceil(height / 16), fps, bits);
      // Safari's High profile encoder can stall for good (WebKit pull 74602), so it only gets constrained baseline.
      return webkit ? [`avc1.4240${l}`] : [`avc1.6400${l}`, `avc1.4d00${l}`, `avc1.42e0${l}`];
    }
    case 'hevc': return [`hvc1.1.6.${pick(HEVC, size, fps, bits)}.B0`];
    case 'av1': return [`av01.0.${pick(AV1, size, fps, bits)}.08`];
    case 'vp9': return [`vp09.00.${pick(VP9, size, fps, bits)}.08`];
  }
}

const EFFICIENCY: Record<VideoCodecId, number> = { h264: 1, vp9: 0.68, hevc: 0.62, av1: 0.55 };
const SCALE: Record<ExportQuality, number> = { draft: 1 / 3, high: 1, master: 2.5 };

/** 16 Mbps for H.264 at 1080p30 survives a social network's re-encode without visible loss; everything scales from there. */
export function videoBitrate(codec: VideoCodecId, width: number, height: number, fps: number, quality: ExportQuality): number {
  const base = 16e6 * ((width * height) / (1920 * 1080)) * (fps / 30) ** 0.75;
  return Math.round(Math.max(base * EFFICIENCY[codec] * SCALE[quality], 400_000));
}

/** Encoders work on 2x2 chroma blocks. */
export const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** Containers and codecs in the order we want them: the file that plays in the most places comes first. */
export function preference(prefer: Container = 'mp4'): { container: Container; codec: VideoCodecId }[] {
  const mp4 = (['h264', 'av1', 'vp9', 'hevc'] as const).map((codec) => ({ container: 'mp4' as const, codec }));
  const webm = (['vp9', 'av1'] as const).map((codec) => ({ container: 'webm' as const, codec }));
  return prefer === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
}

export function encoderConfig(codec: VideoCodecId, codecString: string, width: number, height: number, fps: number, bitrate: number): VideoEncoderConfig {
  return {
    codec: codecString, width, height, bitrate, framerate: fps, bitrateMode: 'variable', latencyMode: 'quality',
    ...(codec === 'h264' ? { avc: { format: 'avc' } } : codec === 'hevc' ? { hevc: { format: 'hevc' } } : null),
  } as VideoEncoderConfig;
}

export async function isSupported(config: VideoEncoderConfig): Promise<boolean> {
  // Some browsers reject instead of answering when they cannot parse a codec string.
  try { return (await VideoEncoder.isConfigSupported(config)).supported === true; } catch { return false; }
}

export interface VideoPlan { container: Container; codec: VideoCodecId; codecString: string; bitrate: number }

/** Every combination this browser says it can encode, best first. */
export async function planVideo(o: { width: number; height: number; fps: number; quality: ExportQuality; prefer?: Container; webkit?: boolean }): Promise<VideoPlan[]> {
  const first = new Map<VideoCodecId, Promise<Omit<VideoPlan, 'container'> | null>>();
  const probe = async (codec: VideoCodecId) => {
    const bitrate = videoBitrate(codec, o.width, o.height, o.fps, o.quality);
    for (const codecString of codecStrings(codec, o.width, o.height, o.fps, bitrate, o.webkit)) {
      if (await isSupported(encoderConfig(codec, codecString, o.width, o.height, o.fps, bitrate))) return { codec, codecString, bitrate };
    }
    return null;
  };
  const plans: VideoPlan[] = [];
  for (const { container, codec } of preference(o.prefer)) {
    if (!first.has(codec)) first.set(codec, probe(codec));
    const found = await first.get(codec);
    if (found) plans.push({ container, ...found });
  }
  return plans;
}
