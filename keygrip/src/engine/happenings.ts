/** Things that can happen in an AI clip. Each is written so that it works with almost any subject, and the person can change the words afterwards. */
export interface Happening { id: string; label: string; group: string; action: string; /** The camera move that shows it best. */ camera?: string }
const h = (group: string) => (id: string, label: string, action: string, camera?: string): Happening => ({ id, label, group, action, camera });
const body = h('It changes'), alive = h('It comes alive'), world = h('The world turns'), force = h('Something hits');
export const HAPPENINGS: Happening[] = [
  body('dust', 'Turns to dust', 'The subject breaks up into millions of fine glowing particles from one side to the other, and the wind carries them away until only the background is left.', 'dolly-in'),
  body('melt', 'Melts', 'The subject softens and melts like hot wax. Thick glossy drops run down, pool on the ground and spread.', 'creep'),
  body('gold', 'Turns to gold', 'Liquid gold creeps over the subject from below, covers every detail and hardens into a polished statue that catches the light.', 'arc-left'),
  body('stone', 'Turns to stone', 'Grey stone spreads across the subject, cracks run over the surface, and small pieces crumble off and fall.', 'arc-right'),
  body('ice', 'Freezes over', 'Frost races across the subject and the ground. Ice crystals grow, breath hangs in the air, and everything stops moving except falling snow.', 'dolly-in'),
  body('glass', 'Shatters like glass', 'The subject turns to clear glass, a crack shoots through it, and it bursts into thousands of shards that fly past the camera in slow motion.', 'arc-left'),
  body('flowers', 'Blooms', 'Buds push out all over the subject and open into hundreds of bright flowers, petals tumble through the air, and vines reach for the ground.', 'crane-up'),
  body('ages', 'Ages a hundred years', 'A hundred years pass in seconds. Paint peels, metal rusts, dust settles, plants grow through the cracks, and the light races from day to night and back.', 'dolly-out'),
  body('giant', 'Grows giant', 'The subject grows and grows until it towers over everything around it. The ground shakes, dust falls, and the camera has to look up at it.', 'crane-up'),
  body('tiny', 'Is a tiny toy', 'A giant human hand reaches into the frame, picks the subject up like a toy between two fingers and lifts it out of its world.', 'dolly-out'),
  alive('looks', 'Looks at us', 'The subject slowly turns its head, its eyes find the camera, and it stares straight at us without blinking.', 'creep'),
  alive('walks', 'Comes at us', 'The subject starts to move and comes straight toward the camera, step by step, faster and faster, until it fills the frame.', 'dolly-out'),
  alive('runs', 'Runs for its life', 'The subject bursts into a full sprint, kicking up dust and debris, and the camera races along beside it.', 'truck-right'),
  alive('dances', 'Dances', 'The subject breaks into an energetic, perfectly timed dance with big loose movements and a spin.', 'arc-right'),
  alive('roars', 'Roars', 'The subject rears back, opens its mouth wide and lets out a huge roar. Spit flies, the air shakes, and everything loose is blown toward the camera.', 'crash-zoom-in'),
  alive('floats', 'Floats away', 'Gravity switches off. The subject and everything loose around it lift off the ground, tumble slowly and drift upward.', 'crane-up'),
  world('storm', 'A storm arrives', 'The sky turns black within seconds, wind tears at everything, rain comes in sideways, and lightning strikes close behind the subject.', 'handheld'),
  world('night', 'Night falls', 'Day turns to night in seconds. Shadows race across the scene, stars wheel overhead, and lights flicker on one after another.'),
  world('jungle', 'Nature takes over', 'Roots and vines burst out of the ground, climb over everything and swallow it, until only leaves, moss and a few birds are left.', 'dolly-out'),
  world('gravity', 'The ground folds up', 'The horizon bends and the ground curls upward like a wave, streets, trees and water included, until the world hangs overhead.', 'dolly-in'),
  world('underwater', 'Goes underwater', 'Water rushes in from both sides and closes over the scene. Hair and cloth begin to float, bubbles rise, light ripples, and fish swim past.', 'dolly-in'),
  world('space', 'The air is gone', 'The sky peels away to reveal black space with a giant planet hanging behind the scene, and dust lifts silently off the ground.', 'dolly-out'),
  world('frozen', 'Time stops', 'In the middle of the movement everything freezes: drops hang in the air, sparks stand still, and only the camera keeps gliding around the subject.', 'arc-left'),
  force('explodes', 'Explodes', 'A huge explosion goes off right behind the subject. A ball of fire rolls outward, the shock wave bends the air, and burning debris flies past the camera.', 'dolly-out'),
  force('fire', 'Catches fire', 'Flames lick up over the subject and spread fast, sparks swirl, heat bends the air, and the light turns deep orange.', 'creep'),
  force('wave', 'A giant wave', 'A wall of water as high as a tower rises behind the scene, curls over it, and comes crashing down toward the camera.'),
  force('meteor', 'Something falls from the sky', 'A burning rock tears through the clouds, trailing smoke, and slams into the ground behind the subject. The shock wave races toward us.', 'handheld'),
  force('monster', 'Something huge wakes up', 'Far behind the subject the landscape begins to move: a creature the size of a mountain lifts its head out of the mist and turns toward us.', 'creep'),
  force('collapse', 'The ground opens', 'The ground cracks open between us and the subject, whole slabs tip into the dark, and dust shoots up.', 'handheld'),
];
export const happeningById = new Map(HAPPENINGS.map((x) => [x.id, x]));
