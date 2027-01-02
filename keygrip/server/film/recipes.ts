/**
 * The open video models Keygrip knows how to run in ComfyUI: which files they need, and the graph for one clip. The numbers in the graphs
 * (steps, noise levels, strengths) are those of the workflows that ComfyUI ships for these models.
 */
import type { GenerateRequest } from '../../src/engine/types.ts';

export interface ModelFile { folder: string; name: string; /** Repository, commit and path at huggingface.co, so that it is always the same file. */ repo: string; commit: string; path: string; bytes: number; sha256: string }
type Link = [string, number];
export type Graph = Record<string, { class_type: string; inputs: Record<string, string | number | boolean | Link> }>;
export interface Crop { x: number; y: number; width: number; height: number }
export interface Clip { width: number; height: number; frames: number; fps: number; seed: number; prompt: string; sound: boolean; /** Lets the model's own reader write the description out in detail first. */ fuller?: boolean; /** As ComfyUI calls the uploaded pictures. */ image?: string; endImage?: string; /** The part of the picture to use. */ crop?: Crop; /** Where the file goes. */ prefix: string }
export interface Recipe {
  id: string; name: string; about: string; licence: string; sound: boolean; endImage: boolean; makes: 'video' | 'picture';
  /** Nodes that older versions of ComfyUI do not have. */
  nodes: string[];
  durations: string[]; resolutions: string[]; resolution: string;
  /** Sides are multiples of this. */
  grid: number;
  /** Frames per second the model works in, and how many frames it makes for a number of seconds. */
  frames: (seconds: number) => number; fps: number;
  files: (task: 'text' | 'image') => ModelFile[];
  /** Nodes that take long, with their number of steps, to tell how far it is. */
  steps: Record<string, number>;
  graph: (c: Clip, file: (f: ModelFile) => string) => Graph;
}

const file = (folder: string, repo: string, commit: string, path: string, bytes: number, sha256: string): ModelFile => ({ folder, name: path.replace(/^.*\//, ''), repo, commit, path, bytes, sha256 });
const WAN = 'Comfy-Org/Wan_2.2_ComfyUI_Repackaged', AT = '5df3a4a3ed0628002308022198249dbbbd045d09', wan = (folder: string, name: string, bytes: number, sha256: string) => file(folder, WAN, AT, `split_files/${folder}/${name}.safetensors`, bytes, sha256);

const LTX = {
  model: file('checkpoints', 'Lightricks/LTX-2.3-fp8', '91eda216f820e5ecb3d17dc9fe3b7cdaf56b587d', 'ltx-2.3-22b-dev-fp8.safetensors', 29_145_431_166, '28606c5b5a06ce56f896d4dfcb20f212739e07a68fbe48e53638188449d26450'),
  quick: file('loras', 'Comfy-Org/ltx-2.3', 'f20f3a54378001e5e6d642acc84719cc78addf4b', 'split_files/loras/ltx_2.3_22b_distilled_1.1_lora_dynamic_fro09_avg_rank_111_bf16.safetensors', 2_741_024_390, '31e0c0195fb841bf31af78e8b60858f489e87ddcea4a5239abc80943da65e3ac'),
  larger: file('latent_upscale_models', 'Lightricks/LTX-2.3', 'c1521179de480464f366a98a9d9b2acc4cc097b9', 'ltx-2.3-spatial-upscaler-x2-1.1.safetensors', 995_743_560, '5f416311fa8172b65af67530758964708d29a317b830d689a51143b7f91913ed'),
  text: file('text_encoders', 'Comfy-Org/ltx-2', 'ccde4ba417d7900669fd56dd292a883cee11ff37', 'split_files/text_encoders/gemma_3_12B_it_fp4_mixed.safetensors', 9_447_702_218, 'aaca463d11e6d8d2a4bdb0d6299214c15ef78a3f73e0ef8113d5a9d0219b3f6d'),
};
const W = {
  text: file('text_encoders', 'Comfy-Org/Wan_2.1_ComfyUI_repackaged', 'ddc3310a3aea914622253a6ef0f14b114ef62f3d', 'split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors', 6_735_906_897, 'c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68'),
  vae: wan('vae', 'wan_2.1_vae', 253_815_318, '2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b'),
  between: file('frame_interpolation', 'Comfy-Org/frame_interpolation', 'aa7009be4d1471ea0bac91d6fe4d7e4b637cbbfc', 'frame_interpolation/film_net_fp16.safetensors', 68_882_302, 'f226e51375dc839d4b40e5c3d63da560dd1ea1c962364ec78f5adf2d05db05c0'),
  image: {
    high: wan('diffusion_models', 'wan2.2_i2v_high_noise_14B_fp8_scaled', 14_294_742_832, '6122e79d55e0f235698d11d657f3b196c5273c830da00b2b013c5a048d5e6a42'), low: wan('diffusion_models', 'wan2.2_i2v_low_noise_14B_fp8_scaled', 14_294_742_832, '5471a457b6ac404202a5fbe6c11595a3d5641fc766b00f38763f72303fffc21e'),
    quickHigh: wan('loras', 'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise', 1_226_977_424, 'd176c808d6fc461999b68e321efcb7501b20b8c3797523ed0df14f7d1deff11e'), quickLow: wan('loras', 'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise', 1_226_977_424, '024f21de095bc8fad9809ded3e9e49a2e170dcf27075da8145ba7d60d8aab7f9'),
  },
  words: {
    high: wan('diffusion_models', 'wan2.2_t2v_high_noise_14B_fp8_scaled', 14_293_923_632, 'cad711ae211c8b23455ec68cd6a190a33a3d874234a77eb57266d73f8f0e6c9f'), low: wan('diffusion_models', 'wan2.2_t2v_low_noise_14B_fp8_scaled', 14_293_923_632, 'e71b96d7c82e638694c5e7fb98fac4bfb0e4ddc5fbbb4b1df40da8f0f1278a97'),
    quickHigh: wan('loras', 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise', 1_226_977_424, '698321cb86bd30c4af06c9b84e656a1048c8cb54e06d50694536fb5de37fde41'), quickLow: wan('loras', 'wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise', 1_226_977_424, 'ec95216e614b3c132c11bfb387b11feedf62163150ccc9068bca8a189771e75a'),
  },
};

const Z = (() => {
  const z = (folder: string, name: string, bytes: number, sha256: string) => file(folder, 'Comfy-Org/Z-Image-Turbo', '6fc90a3b1b653e935a0d175e260736de25b84df5', `split_files/${folder}/${name}.safetensors`, bytes, sha256);
  return {
    model: z('diffusion_models', 'z_image_turbo_bf16', 12_309_866_400, '2407613050b809ffdff18a4ac99af83ea6b95443ecebdf80e064a79c825574a6'),
    text: z('text_encoders', 'qwen_3_4b_fp8_mixed', 5_631_994_051, '72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15'), vae: z('vae', 'ae', 335_304_388, 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38'),
  };
})();

const save = (prefix: string, video: Link): Graph => ({ save: { class_type: 'SaveVideo', inputs: { video, filename_prefix: prefix, format: 'auto', 'format.codec': 'auto', codec: 'auto' } } });
const picture = (id: string, name: string, width: number, height: number, crop?: Crop): Graph => ({
  [`${id}File`]: { class_type: 'LoadImage', inputs: { image: name } },
  ...(crop ? { [`${id}Part`]: { class_type: 'ImageCrop', inputs: { image: [`${id}File`, 0], ...crop } } } : {}),
  [id]: { class_type: 'ImageScale', inputs: { image: [crop ? `${id}Part` : `${id}File`, 0], upscale_method: 'lanczos', width, height, crop: 'center' } },
});

/** Two passes: the whole clip at half the size, then four times the pixels with three steps to draw the detail. Picture and sound are made together. */
function ltxGraph(c: Clip, name: (f: ModelFile) => string): Graph {
  const model = name(LTX.model), g: Graph = {
    model: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    quick: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['model', 0], lora_name: name(LTX.quick), strength_model: 0.5 } },
    reader: { class_type: 'LTXAVTextEncoderLoader', inputs: { text_encoder: name(LTX.text), ckpt_name: model, device: 'default' } },
    words: { class_type: 'CLIPTextEncode', inputs: { text: c.prompt, clip: ['reader', 0] } },
    nothing: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['words', 0] } },
    brief: { class_type: 'LTXVConditioning', inputs: { positive: ['words', 0], negative: ['nothing', 0], frame_rate: c.fps } },
    ears: { class_type: 'LTXVAudioVAELoader', inputs: { ckpt_name: model } },
    blank: { class_type: 'EmptyLTXVLatentVideo', inputs: { width: c.width / 2, height: c.height / 2, length: c.frames, batch_size: 1 } },
    silence: { class_type: 'LTXVEmptyLatentAudio', inputs: { frames_number: c.frames, frame_rate: c.fps, batch_size: 1, audio_vae: ['ears', 0] } },
    euler: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    start: { class_type: 'LTXVConcatAVLatent', inputs: { video_latent: [c.image ? 'begin' : 'blank', 0], audio_latent: ['silence', 0] } },
    noise: { class_type: 'RandomNoise', inputs: { noise_seed: c.seed } },
    guide: { class_type: 'CFGGuider', inputs: { model: ['quick', 0], positive: ['brief', 0], negative: ['brief', 1], cfg: 1 } },
    plan: { class_type: 'ManualSigmas', inputs: { sigmas: '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0' } },
    first: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['noise', 0], guider: ['guide', 0], sampler: ['euler', 0], sigmas: ['plan', 0], latent_image: ['start', 0] } },
    parts: { class_type: 'LTXVSeparateAVLatent', inputs: { av_latent: ['first', 0] } },
    crop: { class_type: 'LTXVCropGuides', inputs: { positive: ['brief', 0], negative: ['brief', 1], latent: ['parts', 0] } },
    lens: { class_type: 'LatentUpscaleModelLoader', inputs: { model_name: name(LTX.larger) } },
    larger: { class_type: 'LTXVLatentUpsampler', inputs: { samples: ['parts', 0], upscale_model: ['lens', 0], vae: ['model', 2] } },
    again: { class_type: 'LTXVConcatAVLatent', inputs: { video_latent: [c.image ? 'keep' : 'larger', 0], audio_latent: ['parts', 1] } },
    noise2: { class_type: 'RandomNoise', inputs: { noise_seed: 42 } },
    guide2: { class_type: 'CFGGuider', inputs: { model: ['quick', 0], positive: ['crop', 0], negative: ['crop', 1], cfg: 1 } },
    plan2: { class_type: 'ManualSigmas', inputs: { sigmas: '0.85, 0.7250, 0.4219, 0.0' } },
    second: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['noise2', 0], guider: ['guide2', 0], sampler: ['euler', 0], sigmas: ['plan2', 0], latent_image: ['again', 0] } },
    done: { class_type: 'LTXVSeparateAVLatent', inputs: { av_latent: ['second', 0] } },
    images: { class_type: 'VAEDecodeTiled', inputs: { samples: ['done', 0], vae: ['model', 2], tile_size: 768, overlap: 64, temporal_size: 4096, temporal_overlap: 4 } },
    video: { class_type: 'CreateVideo', inputs: { images: ['images', 0], fps: c.fps, ...(c.sound ? { audio: ['sound', 0] as Link } : {}) } },
    ...save(c.prefix, ['video', 0]),
  };
  if (c.fuller) {
    g.fuller = { class_type: 'TextGenerateLTX2Prompt', inputs: { clip: ['reader', 0], prompt: c.prompt, max_length: 1024, sampling_mode: 'on', 'sampling_mode.temperature': 0.7, 'sampling_mode.top_k': 64, 'sampling_mode.top_p': 0.95, 'sampling_mode.min_p': 0.05, 'sampling_mode.repetition_penalty': 1.05, 'sampling_mode.seed': c.seed % 2 ** 31, 'sampling_mode.presence_penalty': 0, thinking: false, use_default_template: true, ...(c.image ? { image: ['image', 0] as Link } : {}) } };
    g.words.inputs.text = ['fuller', 0];
  }
  if (c.sound) g.sound = { class_type: 'LTXVAudioVAEDecode', inputs: { samples: ['done', 1], audio_vae: ['ears', 0] } };
  if (c.image) Object.assign(g, picture('image', c.image, c.width, c.height, c.crop), {
    // The model learned from compressed film, so a perfectly clean still makes it freeze.
    worn: { class_type: 'LTXVPreprocess', inputs: { image: ['image', 0], img_compression: 18 } },
    begin: { class_type: 'LTXVImgToVideoInplace', inputs: { vae: ['model', 2], image: ['worn', 0], latent: ['blank', 0], strength: 0.7, bypass: false } },
    keep: { class_type: 'LTXVImgToVideoInplace', inputs: { vae: ['model', 2], image: ['worn', 0], latent: ['larger', 0], strength: 1, bypass: false } },
  } satisfies Graph);
  return g;
}

/** One model for the broad movement, one for the detail, two steps each. The frames between the 16 per second are made afterwards. */
function wanGraph(c: Clip, name: (f: ModelFile) => string): Graph {
  const own = c.image ? W.image : W.words, side = (key: 'high' | 'low', quick: ModelFile): Graph => ({
    [key]: { class_type: 'UNETLoader', inputs: { unet_name: name(own[key]), weight_dtype: 'default' } },
    [`${key}Quick`]: { class_type: 'LoraLoaderModelOnly', inputs: { model: [key, 0], lora_name: name(quick), strength_model: 1 } },
    [`${key}Model`]: { class_type: 'ModelSamplingSD3', inputs: { model: [`${key}Quick`, 0], shift: 5 } },
  });
  const size = { width: c.width, height: c.height, length: c.frames, batch_size: 1 }, brief = c.image ? 'start' : null, positive: Link = brief ? [brief, 0] : ['words', 0], negative: Link = brief ? [brief, 1] : ['avoid', 0], common = { steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', positive, negative };
  return {
    ...side('high', own.quickHigh), ...side('low', own.quickLow),
    reader: { class_type: 'CLIPLoader', inputs: { clip_name: name(W.text), type: 'wan', device: 'default' } },
    eyes: { class_type: 'VAELoader', inputs: { vae_name: name(W.vae) } },
    words: { class_type: 'CLIPTextEncode', inputs: { text: c.prompt, clip: ['reader', 0] } },
    avoid: { class_type: 'CLIPTextEncode', inputs: { text: 'still picture, subtitles, text, watermark, worst quality, blurred details, deformed hands, extra limbs', clip: ['reader', 0] } },
    ...(c.image ? picture('image', c.image, c.width, c.height, c.crop) : {}), ...(c.image && c.endImage ? picture('endImage', c.endImage, c.width, c.height) : {}),
    start: c.image ? {
      class_type: c.endImage ? 'WanFirstLastFrameToVideo' : 'WanImageToVideo',
      inputs: { positive: ['words', 0], negative: ['avoid', 0], vae: ['eyes', 0], ...size, start_image: ['image', 0], ...(c.endImage ? { end_image: ['endImage', 0] as Link } : {}) },
    } : { class_type: 'EmptyHunyuanLatentVideo', inputs: size },
    first: { class_type: 'KSamplerAdvanced', inputs: { model: ['highModel', 0], add_noise: 'enable', noise_seed: c.seed, ...common, latent_image: ['start', c.image ? 2 : 0], start_at_step: 0, end_at_step: 2, return_with_leftover_noise: 'enable' } },
    second: { class_type: 'KSamplerAdvanced', inputs: { model: ['lowModel', 0], add_noise: 'disable', noise_seed: 0, ...common, latent_image: ['first', 0], start_at_step: 2, end_at_step: 4, return_with_leftover_noise: 'disable' } },
    images: { class_type: 'VAEDecode', inputs: { samples: ['second', 0], vae: ['eyes', 0] } },
    betweener: { class_type: 'FrameInterpolationModelLoader', inputs: { model_name: name(W.between) } },
    smooth: { class_type: 'FrameInterpolate', inputs: { interp_model: ['betweener', 0], images: ['images', 0], multiplier: 2 } },
    video: { class_type: 'CreateVideo', inputs: { images: ['smooth', 0], fps: c.fps * 2 } },
    ...save(c.prefix, ['video', 0]),
  };
}

/** A still picture in eight steps. */
const zGraph = (c: Clip, name: (f: ModelFile) => string): Graph => ({
  high: { class_type: 'UNETLoader', inputs: { unet_name: name(Z.model), weight_dtype: 'default' } },
  model: { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['high', 0], shift: 3 } },
  reader: { class_type: 'CLIPLoader', inputs: { clip_name: name(Z.text), type: 'lumina2', device: 'default' } },
  eyes: { class_type: 'VAELoader', inputs: { vae_name: name(Z.vae) } },
  words: { class_type: 'CLIPTextEncode', inputs: { text: c.prompt, clip: ['reader', 0] } },
  nothing: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['words', 0] } },
  start: { class_type: 'EmptySD3LatentImage', inputs: { width: c.width, height: c.height, batch_size: 1 } },
  first: { class_type: 'KSampler', inputs: { model: ['model', 0], positive: ['words', 0], negative: ['nothing', 0], latent_image: ['start', 0], seed: c.seed, steps: 8, cfg: 1, sampler_name: 'res_multistep', scheduler: 'simple', denoise: 1 } },
  images: { class_type: 'VAEDecode', inputs: { samples: ['first', 0], vae: ['eyes', 0] } },
  save: { class_type: 'SaveImage', inputs: { images: ['images', 0], filename_prefix: c.prefix } },
});

export const RECIPES: Recipe[] = [
  {
    id: 'local-film/ltx-2.3', name: 'LTX-2.3', about: 'Video with its own sound, sharp and good at vertical.', licence: 'Free to use and to earn with, up to 10 million dollars of revenue a year', sound: true, endImage: false, makes: 'video',
    nodes: ['LTXAVTextEncoderLoader', 'LTXVLatentUpsampler', 'LatentUpscaleModelLoader'], durations: ['3', '5', '8', '10'], resolutions: ['480p', '720p', '1080p'], resolution: '720p', grid: 64, fps: 25, frames: (s) => Math.round((s * 25) / 8) * 8 + 1,
    files: () => [LTX.model, LTX.quick, LTX.larger, LTX.text], steps: { first: 8, second: 3 }, graph: ltxGraph,
  },
  {
    id: 'local-film/wan-2.2', name: 'Wan 2.2', about: 'Strong movement: people, animals, action. No sound.', licence: 'Apache 2.0, free for everything', sound: false, endImage: true, makes: 'video',
    nodes: ['WanImageToVideo', 'WanFirstLastFrameToVideo', 'FrameInterpolate'], durations: ['3', '5'], resolutions: ['480p', '720p'], resolution: '480p', grid: 16, fps: 16, frames: (s) => s * 16 + 1,
    files: (task) => { const own = task === 'image' ? W.image : W.words; return [own.high, own.low, own.quickHigh, own.quickLow, W.text, W.vae, W.between]; }, steps: { first: 2, second: 2 }, graph: wanGraph,
  },
  {
    id: 'local-film/z-image-turbo', name: 'Z-Image Turbo', about: 'Paints pictures from words, in seconds. Also the first frame of a clip, so that it looks the way you wrote it.', licence: 'Apache 2.0, free for everything', sound: false, endImage: false, makes: 'picture',
    nodes: ['ModelSamplingAuraFlow'], durations: [], resolutions: ['1K', '1.5K'], resolution: '1K', grid: 16, fps: 1, frames: () => 1, files: () => [Z.model, Z.text, Z.vae], steps: { first: 8 }, graph: zGraph,
  },
];

/** The short side at 16:9. Pictures are named after the side of a square with as many pixels. */
const SHORT: Record<string, number> = { '480p': 480, '720p': 720, '1080p': 1080, '1K': 768, '1.5K': 1152 };
/** The wanted shape with about as many pixels as 16:9 has at this resolution, in steps the model can work with. Of the sizes around it, the one that keeps the shape best. */
export function sizeOf(aspect: string, resolution: string, grid: number): { width: number; height: number } {
  const [w, h] = aspect.split(':').map(Number), ratio = w > 0 && h > 0 ? w / h : 9 / 16, side = SHORT[resolution] ?? 720, area = (side * side * 16) / 9, near = (v: number) => [Math.floor(v / grid), Math.ceil(v / grid)].map((n) => Math.max(grid * 4, n * grid)), off = (a: number, b: number) => Math.abs(Math.log(a / b));
  return near(Math.sqrt(area * ratio)).flatMap((width) => near(Math.sqrt(area / ratio)).map((height) => ({ width, height, cost: 3 * off(width / height, ratio) + off(width * height, area) }))).sort((a, b) => a.cost - b.cost).map(({ width, height }) => ({ width, height }))[0];
}
/** The largest part of a picture that has the shape of the clip, as close around what matters as it fits. */
export function cropOf(size: { width: number; height: number }, focus: { x: number; y: number }, aspect: string): Crop | undefined {
  const [w, h] = aspect.split(':').map(Number), ratio = w / h; if (!(ratio > 0) || size.width < 16 || size.height < 16) return undefined;
  const width = Math.min(size.width, Math.round(size.height * ratio)), height = Math.min(size.height, Math.round(size.width / ratio)), at = (all: number, part: number, f: number) => Math.round(Math.min(all - part, Math.max(0, all * f - part / 2)));
  return { x: at(size.width, width, focus.x), y: at(size.height, height, focus.y), width, height };
}
export function clipOf(recipe: Recipe, r: GenerateRequest, prefix: string, seed: number, images: { image?: string; endImage?: string }): Clip {
  const seconds = Number(recipe.durations.includes(r.duration ?? '') ? r.duration : '5'), resolution = recipe.resolutions.includes(r.resolution ?? '') ? r.resolution! : recipe.resolution;
  return { ...sizeOf(r.aspect ?? '9:16', resolution, recipe.grid), frames: recipe.frames(seconds), fps: recipe.fps, seed, prompt: r.prompt.trim(), sound: recipe.sound && r.audio !== false, ...images, prefix };
}
