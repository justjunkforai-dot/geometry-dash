/**
 * The block world: little figures that act out the lines of a story. This file is only words and ids, so that the writers, the server and
 * the interface can use it without loading the 3D part.
 */
export interface Item { id: string; label: string; hint: string }
const list = (text: string): Item[] => text.trim().split('\n').map((l) => { const [id, label, hint = ''] = l.split('|').map((s) => s.trim()); return { id, label, hint }; });

/** Who can be in it. */
export const KINDS = list(`
  kid|Kid|
  man|Man|
  woman|Woman|
  old-man|Old man|
  old-woman|Old woman|
  knight|Knight|in armour
  king|King|
  queen|Queen|
  guard|Guard|with a spear
  merchant|Merchant|with a pack
  wizard|Wizard|
  thief|Thief|hooded
  skeleton|Skeleton|
  zombie|Zombie|
  robot|Robot|
  shadow|Shadow|a black figure with white eyes
  giant|Giant|as tall as a mountain
  golem|Golem|made of stone
  dragon|Dragon|
  serpent|Sea serpent|rises out of water or ground
  slime|Slime|
  ghost|Ghost|
  wolf|Wolf|
  cat|Cat|
  dog|Dog|
  horse|Horse|
  spider|Spider|
  bird|Bird|
`);
export const PEOPLE = new Set('kid man woman old-man old-woman knight king queen guard merchant wizard thief skeleton zombie robot shadow'.split(' '));

/** Where it happens. */
export const SETS = list(`
  square|Town square|houses, a fountain, market stalls
  street|Street|a narrow row of houses
  market|Market|stalls with striped roofs
  room|Living room|a small home with a window
  bedroom|Bedroom|
  school|Classroom|desks and a board
  shop|Shop|shelves full of odd things
  throne|Throne room|pillars, banners and a throne
  castle|Castle gate|walls, towers and a bridge
  forest|Forest|
  field|Hills|grass, a path and far mountains
  farm|Farm|a barn, fences and crops
  graveyard|Graveyard|
  cave|Cave|glowing crystals
  dungeon|Dungeon|bars and chains
  arena|Arena|sand and full stands
  beach|Beach|sand and sea
  harbour|Harbour|a jetty and boats
  mountain|Mountain top|
  snow|Snow|
  desert|Desert|dunes and ruins
  volcano|Volcano|black rock and lava
  sky|Above the clouds|
  void|Nowhere|an empty, dark place
`);
export const INSIDE = new Set(['room', 'bedroom', 'school', 'shop', 'throne', 'cave', 'dungeon', 'void']);

export const LIGHTS = list(`
  day|Day|
  morning|Morning|low sun, long shadows
  sunset|Sunset|
  night|Night|moon and lit windows
  storm|Storm|dark clouds and lightning
  fog|Fog|
  red|Red|something is very wrong
  magic|Magic|violet glow
`);

/** What a figure does. */
export const ACTIONS = list(`
  stand|Stand|
  talk|Talk|
  walk|Walk|
  run|Run|
  sneak|Sneak|
  look-up|Look up|
  look-down|Look down|
  look-around|Look around|
  point|Point|
  wave|Wave|
  shout|Shout|
  whisper|Whisper|
  laugh|Laugh|
  cry|Cry|
  shiver|Shiver|with fear
  think|Think|
  shrug|Shrug|
  cheer|Cheer|
  clap|Clap|
  dance|Dance|
  jump|Jump|
  kneel|Kneel|
  bow|Bow|
  beg|Beg|on both knees
  sit|Sit|
  sleep|Sleep|
  fall|Fall over|
  lie|Lie on the ground|
  float|Float|
  fly|Fly|
  hold-up|Hold something up|
  give|Hold something out|
  eat|Eat|
  read|Read|
  fight|Swing|
  cast|Cast a spell|
  push|Push|
  reach|Reach down|for giants, towards somebody small
  roar|Roar|
  grow|Grow|
  shrink|Shrink|
  appear|Appear|
  vanish|Vanish|
  freeze|Turn to stone|
`);
export const FACES = list(`
  calm|Calm|
  happy|Happy|
  laughing|Laughing|
  sad|Sad|
  crying|Crying|
  scared|Scared|
  shocked|Shocked|
  angry|Angry|
  evil|Sly|
  brave|Determined|
  sleepy|Eyes closed|
  blank|Blank|
`);
export const SPOTS = list(`
  center|Middle|
  left|Left|
  right|Right|
  front|Close to us|
  front-left|Front left|
  front-right|Front right|
  back|Behind|
  back-left|Back left|
  back-right|Back right|
  far|Far away|
  above|In the air|
`);
export const TURNS = list(`
  auto|As it fits|
  us|To us|
  away|Away from us|
  left|To the left|
  right|To the right|
`);

/** How the picture is framed. */
export const FRAMES = list(`
  wide|Wide|the whole place, figures small
  full|Full|figures from head to toe
  medium|Medium|from the waist up
  close|Close|head and shoulders
  face|Face|nothing but the face
  low|From below|makes things huge
  high|From above|makes figures small
  top|Straight down|
  behind|Over the shoulder|we see what they see
  giant|Small and huge|a tiny figure and something enormous
  thing|The object|close on what it is about
`);
export const CAMS = list(`
  push|Push in|
  pull|Pull back|
  orbit|Circle|
  rise|Rise|
  drop|Sink|
  slide|Slide|
  crash|Crash in|
  shake|Shake|
  still|Hold still|
`);
export const THINGS = list(`
  egg|Egg|
  crown|Crown|
  sword|Sword|
  shield|Shield|
  key|Key|
  coin|Coin|
  coins|Pile of coins|
  chest|Chest|
  book|Book|
  letter|Letter|
  lantern|Lantern|
  potion|Potion|
  heart|Heart|
  tear|Tear|
  apple|Apple|
  bread|Bread|
  cake|Cake|
  flower|Flower|
  mirror|Mirror|
  door|Door|
  sign|Sign|
  bell|Bell|
  clock|Clock|
  candle|Candle|
  mask|Mask|
  bone|Bone|
  cage|Cage|
  chains|Chains|
  rope|Rope|
  cart|Cart|
  table|Table|
  bed|Bed|
  fire|Campfire|
  grave|Gravestone|
  statue|Statue|
  tablet|Glowing stone|
  box|Box|
  phone|Phone|
  balloon|Balloon|
  mushroom|Mushroom|
  feather|Feather|
  hat|Hat|
`);
/** What is in the air. */
export const AIRS = list(`
  none|Nothing|
  sparkles|Sparkles|
  dust|Dust|
  embers|Embers|
  rain|Rain|
  snow|Snow|
  leaves|Leaves|
  confetti|Confetti|
  coins|Coins|
  smoke|Smoke|
  hearts|Hearts|
  bubbles|Bubbles|
  lightning|Lightning|
`);
export const HAIRS = list(`
  short|Short|
  messy|Messy|
  long|Long|
  bun|Bun|
  ponytail|Ponytail|
  curly|Curly|
  spiky|Spiky|
  bald|None|
`);
export const HATS = list(`
  none|None|
  cap|Cap|
  wide|Wide hat|
  straw|Straw hat|
  beanie|Beanie|
  hood|Hood|
  helmet|Helmet|
  crown|Crown|
  wizard|Pointed hat|
  top|Top hat|
  horns|Horns|
  halo|Halo|
`);

/** Somebody who looks the same in every shot. */
export interface Role {
  id: string;
  name: string;
  kind: string;
  /** In their own kind, 1 is usual. */
  size: number;
  top: string; bottom: string; skin: string; hairColor: string;
  hair: string; hat: string;
  cape?: string | null;
  beard?: boolean;
  /** For pictures and clips that a model makes: who this is, in a few words. */
  looks?: string;
}
export interface Part { role: string; do: string; face: string; at: string; turn: string; hold: string | null }
/** What one shot shows. */
export interface Play {
  set: string; light: string; frame: string; cam: string;
  parts: Part[];
  /** How many townspeople stand around, from 0 to 1, and what they do. */
  crowd: number; crowdDo: string;
  thing: string | null;
  air: string;
}
export const FOLK = 'folk';
export const MOST_PARTS = 5;
