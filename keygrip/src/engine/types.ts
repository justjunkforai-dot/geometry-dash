/** Shared vocabulary of the whole app. A Shot is plain JSON: it can be stored, shared and replayed exactly. */

export type Aspect = 'source' | '16:9' | '9:16' | '1:1' | '4:5' | '21:9';
export const ASPECTS: Record<Exclude<Aspect, 'source'>, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '21:9': 21 / 9 };

export interface Layer { id: string; amount: number }

export type SpeedId = 'linear' | 'ease' | 'ramp-in' | 'ramp-out' | 'snap' | 'slow-fast-slow' | 'fast-slow-fast' | 'bounce' | 'custom';

export interface Lens {
  /** Perspective of the shot in millimetres (full-frame equivalent). The subject keeps its size as this changes. */
  mm: number;
  /** f-number. 22 is everything sharp. */
  aperture: number;
  /** Degrees. 180 is the film standard, 0 freezes motion. */
  shutter: number;
  /** Oval bokeh and horizontal flares. */
  anamorphic: boolean;
}

export interface Adjust {
  exposure: number; contrast: number; saturation: number; warmth: number;
  grain: number; vignette: number; glow: number; fringe: number;
  /** 0 is off; otherwise the aspect ratio of the black bars, e.g. 2.39. */
  letterbox: number;
}

export type TitleStyle = 'plain' | 'wide' | 'caption' | 'stamp' | 'stack';
export interface Title {
  text: string;
  style: TitleStyle;
  /** 0..1 in frame. */
  x: number; y: number;
  size: number;
  color: string;
  /** Seconds within the shot. */
  start: number; end: number;
  /** Sits in the scene behind the subject instead of on top of the picture. */
  behind: boolean;
  /** Placed by the app once the picture is known. Gone as soon as that has happened. */
  auto?: boolean;
  /** The height and size it was given automatically. As long as they are unchanged, it may be placed again. */
  placed?: [number, number];
}

export interface Shot {
  id: string;
  name: string;
  /** Picture this shot was made from: `sample:<id>` or `asset:<id>`. */
  source: string;
  moves: Layer[];
  speed: SpeedId;
  /** For speed "custom": monotonic x, free y, both 0..1, at least two points. */
  curve: [number, number][];
  duration: number;
  aspect: Aspect;
  /** What the camera looks at, 0..1 in the picture. */
  focus: { x: number; y: number };
  /** Strength of the 3D relief. 1 is natural. */
  relief: number;
  lens: Lens;
  effects: Layer[];
  look: Layer;
  adjust: Adjust;
  titles: Title[];
  sound: { on: boolean; volume: number };
  seed: number;
  /** What the narrator says during this shot. The shot then lasts as long as the line takes to say. */
  line?: string;
  /** Seconds of quiet the person added after the line. */
  pause?: number;
  /** What the writer wanted to see here, kept so another picture can be found or made later. */
  brief?: { picture: string; search: string; /** What moves in it, for when it is filmed. */ action?: string; /** The picture an AI clip was made from. */ still?: string };
  /** The picture only holds the place, because none was found for this line yet. */
  standIn?: boolean;
  /** Set when the source is a video: the shot plays this part of it instead of filming a photo. */
  clip?: { start: number; length: number; width: number; height: number };
}

export type JoinKind = 'cut' | 'dissolve' | 'depth' | 'whip' | 'through' | 'flash' | 'black' | 'leak';
/** How one shot becomes the next. The two overlap by `duration` seconds. */
export interface Join { kind: JoinKind; duration: number }
export interface Music {
  /** Key of the audio file in the browser's own storage. */
  file: string;
  name: string;
  /** Seconds into the music at which the film starts. */
  offset: number;
  volume: number;
}
/** Who reads the lines: `local:<voice>` runs in the browser, `eleven:<id>` goes through the server. */
export interface Narration { voice: string; speed: number; volume: number }
export type CaptionStyle = 'punch' | 'marker' | 'single' | 'karaoke' | 'tape' | 'quiet';
export interface Captions {
  on: boolean;
  style: CaptionStyle;
  /** Colour of the word being spoken. */
  accent: string;
  /** Height of the text in frame, 0 top to 1 bottom. */
  y: number;
  size: number;
}
/** What the user is making: shots in order, sharing one frame shape. */
export interface Film {
  id: string;
  name: string;
  shape: Aspect;
  fps: 24 | 30 | 60;
  shots: Shot[];
  /** Keyed by the shot the transition follows. */
  joins: Record<string, Join>;
  music: Music | null;
  narration?: Narration;
  captions?: Captions;
  /** Words for the platforms, written along with the script. */
  post?: Post;
  /** The channel it was made for. */
  channel?: string;
  /** What the edit itself does on top of the shots. */
  edit?: Edit;
  overlay?: Overlay;
  split?: Split;
  /** Other first shots to compare. Empty where the one stands that is in the film. */
  openings?: (Shot | null)[];
  cover?: Cover;
  updatedAt: number;
}
/** The picture people see before they press play. */
export interface Cover {
  /** The shot it shows, and how far into it, from 0 to 1. */
  shot: string;
  t: number;
  title: Title;
  /** Also closes the video, for apps that only offer its frames. */
  last?: boolean;
}
/** A second moving picture beside the film. */
export interface Split {
  /** `loop:<id>` for one that is drawn here, `asset:<id>` for a video from the library. */
  with: string;
  /** How much of the frame belongs to the shots. */
  share: number;
  /** Where the second picture is: below or to the right, or before it. */
  side: 'after' | 'before';
  /** Seconds into the second picture at which the film starts. */
  from: number;
}
/** Energy added by the cut. Both run from 0 to 1. */
export interface Edit {
  /** The picture jumps closer on stressed words and on cuts. */
  punch: number;
  /** Whooshes on cuts, a low hit on stressed words, a boom on the opening and on cards. */
  hits: number;
}
/** Small things that stay on screen for the whole film. */
export interface Overlay { handle: string; bar: boolean }

/** One camera pose, relative to where the photo was taken. Distances are in units of "camera to subject". */
export interface Pose {
  /** Sideways and upward travel. */
  x: number; y: number;
  /** Share of the distance to the subject covered so far; negative backs away. */
  push: number;
  /** Degrees travelled around the subject, sideways and upward. */
  orbit: number; climb: number;
  /** Degrees, added after the look-at. */
  yaw: number; pitch: number; roll: number;
  zoom: number;
  /** 0 ignores the subject, 1 keeps it exactly where it was in frame. */
  hold: number;
  /** 0 leaves the subject where it was composed, 1 brings it to the centre. */
  center: number;
  /** Added to the focus distance, in inverse depth. */
  focus: number;
  /** Extra blur, in the same units as 1/aperture. */
  defocus: number;
}

/* ---- Library and generation: the contract between the web app and the server ---- */

export type AssetKind = 'image' | 'video';
export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  /** Same-origin URL of the file. */
  url: string;
  mime: string;
  width: number; height: number;
  /** Seconds; 0 for images. */
  duration: number;
  bytes: number;
  createdAt: number;
  /** How it came to be. */
  origin: 'upload' | 'render' | 'generated';
  /** The shot for renders, or the request for generations. Lets any result be reopened. */
  recipe: unknown;
}

export interface Project {
  id: string;
  name: string;
  updatedAt: number;
  /** Serialised Sequence. */
  data: unknown;
}

export type Task = 'text-to-image' | 'image-to-image' | 'text-to-video' | 'image-to-video';

export interface ModelSummary {
  id: string;
  name: string;
  task: Task;
  description: string;
  thumbnail: string | null;
  date: string;
  maker: string;
}

/** An extra control a model offers beyond the common ones, derived from its published schema. */
export interface ModelParam {
  name: string;
  label: string;
  help: string;
  type: 'enum' | 'boolean' | 'integer' | 'number' | 'string';
  options?: string[];
  min?: number; max?: number;
  default?: string | number | boolean;
}

export interface ModelDetail extends ModelSummary {
  /** Which common inputs the model accepts. */
  accepts: { prompt: boolean; image: boolean; endImage: boolean; references: boolean; negative: boolean; seed: boolean };
  durations: string[];
  aspects: string[];
  resolutions: string[];
  hasAudio: boolean;
  params: ModelParam[];
}

/** Files of a video model on their way to this computer. */
export interface FilmDownload { done: number; total: number; /** Bytes per second. */ speed: number | null; file: string; checking: boolean; error: string | null }
export interface FilmModel {
  id: string; name: string; about: string; licence: string; sound: boolean; makes: 'video' | 'picture';
  /** All files together, and those that are still missing. */
  bytes: number; missing: number; files: { name: string; folder: string; bytes: number; url: string }[];
  /** What it can start from right now. */
  ready: ('image' | 'text')[];
  durations: string[]; resolutions: string[]; resolution: string;
  /** ComfyUI has to be updated first. */
  old: boolean; download: FilmDownload | null;
}
/** AI video on this computer: whether ComfyUI runs, on what, and with which models. */
export interface FilmStatus { running: boolean; version: string; card: string; vram: number; ram: number; /** Keygrip can reach its folders. */ here: boolean; free: number | null; models: FilmModel[] }

export interface GenerateRequest {
  model: string;
  task: Task;
  prompt: string;
  negative?: string;
  /** Asset ids. */
  image?: string;
  endImage?: string;
  references?: string[];
  duration?: string;
  aspect?: string;
  resolution?: string;
  audio?: boolean;
  seed?: number;
  count?: number;
  params?: Record<string, string | number | boolean>;
  /** Where to cut when the picture has another shape than the clip. */
  focus?: { x: number; y: number };
  /** The shot this is for. It takes its place there once it is finished, even when the page was closed meanwhile. */
  for?: { film: string; shot: string; /** What the shot showed when it was asked for. If that changed since, the clip only goes to the library. */ source: string };
}

export type JobStatus = 'queued' | 'running' | 'saving' | 'done' | 'failed' | 'cancelled';
export interface Job {
  id: string;
  status: JobStatus;
  request: GenerateRequest;
  modelName: string;
  /** Place in the provider's queue, when known. */
  position: number | null;
  log: string;
  error: string | null;
  assets: Asset[];
  createdAt: number;
  finishedAt: number | null;
}

export interface ServerStatus {
  version: string;
  /** Whether each integration has a key. Keys themselves never leave the server. */
  fal: boolean;
  claude: boolean;
  elevenlabs: boolean;
  pexels: boolean;
  /** Free models found on this computer: the name of one that writes and of one that makes pictures, or null. */
  local: { writer: string | null; painter: string | null; /** The video model that can film a picture right now. */ filmer: string | null };
  /** True when the server wants a password before doing anything. */
  locked: boolean;
}

/** One planned shot from the Director. */
export interface PlannedShot {
  title: string;
  /** What is in frame, written as an image prompt. */
  picture: string;
  /** What happens, written for a video model. */
  action: string;
  move: string;
  effect: string | null;
  look: string;
  duration: number;
}
export interface Plan { title: string; logline: string; shots: PlannedShot[] }

/* ---- Story videos: a narrated script with a picture for every line ---- */

export interface StoryBrief {
  /** What the video is about, or the full script when `verbatim` is set. */
  topic: string;
  verbatim?: boolean;
  /** A video model will film the shots, so the writer also says what moves. */
  filmed?: boolean;
  /** Target length when spoken. */
  seconds: number;
  /** The channel's subject, voice and audience in the user's own words. */
  channel?: string;
  tone?: string;
  /** What the words are written in. English when it is missing. */
  language?: 'en' | 'hi' | 'es' | 'fr' | 'it' | 'pt';
  /** The kind of video, by its id in `formats.ts`. It brings its own rules for the writing. */
  format?: string;
  /** How many different first lines are wanted, counting the one in the script. */
  openings?: number;
}
export interface StoryLine {
  /** One spoken sentence or clause. */
  say: string;
  /** What is in frame, written as an image prompt: a scene, never words or logos. */
  picture: string;
  /** Two to four plain words that find such a picture in a stock library. */
  search: string;
  move: string;
  /** What happens in the picture while the line is spoken. Only asked for when a video model films the shots. */
  action?: string;
  effect: string | null;
  /** One to three big words on screen while the line starts: a number, a time, a place. */
  card?: string | null;
}
export interface Post { titles: string[]; description: string; tags: string[] }
/** Another first line for the same video. */
export interface Hook { say: string; card: string | null }
export interface Story { title: string; lines: StoryLine[]; hooks?: Hook[]; look: string; music: string | null; post: Post }
export interface Idea { title: string; hook: string; /** The finished words, when nothing is left to write. */ script?: string; /** The finished plan, pasted back from a chat. */ story?: Story }

/** Free pictures found on the web. Importing one turns it into an asset whose recipe keeps the credit. */
export type StockSource = 'pexels' | 'openverse' | 'commons' | 'nasa';
export interface StockPicture {
  kind: 'image' | 'video';
  /** Seconds, for videos. */
  duration?: number;
  id: string;
  source: StockSource;
  title: string;
  thumb: string;
  width: number; height: number;
  author: string;
  license: string;
  /** True when the licence asks for the author to be named wherever the video is posted. */
  mustCredit: boolean;
  page: string;
}
/** Where each spoken word starts and ends, in seconds. */
export interface SpokenWord { text: string; at: number; end: number }

/** Everything that makes videos of one channel look and sound alike. */
export interface Kit {
  narration: Narration;
  captions: Captions;
  shape: Aspect;
  /** `auto` lets the writer choose; otherwise a score id, or null for none. */
  music: string | null;
  musicVolume: number;
  look: string;
  cuts: 'hard' | 'soft' | 'mixed';
  seconds: number;
  /** `footage` looks for video clips first and falls back to photos. */
  pictures: 'stock' | 'footage' | 'make' | 'mine' | 'film';
  format: string | null;
  edit: Edit;
  /** Big words behind or over the subject, when the writer gives them. */
  cards: boolean;
  overlay: Overlay;
  /** What runs in the other half of the frame: `loop:<id>`, `loop:any`, `asset:<id>`, or nothing. */
  split: string | null;
  /** How many versions of each video there are, each with another first line. */
  openings: number;
}
export interface Channel { id: string; name: string; /** Subject, audience and tone, in the owner's words. */ about: string; kit: Kit; ideas: Idea[]; createdAt: number }
