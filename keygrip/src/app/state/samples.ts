export interface Sample { id: string; label: string; width: number; height: number; by: string; /** What can be seen, for matching it to a spoken line. */ words: string; /** Belongs to a ready-made story and is kept out of the general shelf. */ set?: string }
/** Pictures that ship with the app, already turned into scenes. Full credits are in public/samples/CREDITS.md. */
export const SAMPLES: Sample[] = [
  { id: 'highland', label: 'Highland', width: 1600, height: 1067, words: 'cow cattle bull animal beast farm fur scotland field grass shore', by: 'Elias Carlsson' },
  { id: 'taxis', label: 'Taxis', width: 1600, height: 1064, words: 'taxi cab car traffic street road city new york manhattan skyscraper building america crowd', by: 'Andrew Ruiz' },
  { id: 'lake', label: 'Lake', width: 1600, height: 1067, words: 'man person lake water reflection mountain sky cloud nature alone silence lonely evening', by: 'Joshua Earle' },
  { id: 'camera', label: 'Camera', width: 1600, height: 1067, words: 'photo photograph picture film lens piano key music old vintage memory past', by: 'Nicola Perantoni' },
  { id: 'bust', label: 'Aphrodite', width: 791, height: 900, words: 'statue sculpture face head woman goddess greek greece roman rome ancient marble art history museum beauty', by: 'Cleveland Museum of Art' },
  { id: 'ridge', label: 'Ridge', width: 1600, height: 1164, words: 'hiker man person mountain climb journey walk sunrise sun morning fog valley nature adventure success goal', by: 'Danka & Peter' },
  { id: 'rover', label: 'Perseverance', width: 1920, height: 1412, words: 'mars planet space robot machine nasa desert science technology dust future rock', by: 'NASA/JPL-Caltech/MSSS' },
  { id: 'alley', label: 'Alley', width: 1200, height: 1600, words: 'street night dark light lamp city lane town evening party restaurant walk quiet', by: 'Matthew Skinner' },
  { id: 'pug', label: 'Pug', width: 1600, height: 1067, words: 'dog puppy animal pet blanket bed sleep tired cold sick sad home', by: 'Matthew Wiebe' },
  { id: 'lighthouse', label: 'Lighthouse', width: 1600, height: 1066, words: 'tower coast sea ocean storm island keeper cloud stone ship sailor wind', by: 'Tony Naccarato' },
  { id: 'jupiter-planet', label: 'Jupiter', width: 1600, height: 1600, words: 'jupiter planet space giant gas solar', by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY)', set: 'jupiter' },
  { id: 'jupiter-alone', label: 'Alone', width: 1600, height: 1600, words: 'astronaut space earth orbit alone float void', by: 'NASA', set: 'jupiter' },
  { id: 'jupiter-entry', label: 'Entry', width: 1600, height: 1067, words: 'meteor asteroid comet atmosphere fire fall burn speed space', by: 'NASA Ames', set: 'jupiter' },
  { id: 'jupiter-newyork', label: 'New York', width: 1600, height: 1064, words: 'new york city night satellite space lights map', by: 'NASA, Chris Hadfield', set: 'jupiter' },
  { id: 'jupiter-sun', label: 'Sun', width: 1016, height: 1017, words: 'sun star solar heat fire burn hot', by: 'NASA/GSFC/SDO', set: 'jupiter' },
  { id: 'jupiter-drift', label: 'Adrift', width: 1600, height: 1156, words: 'astronaut space suit float drift earth', by: 'NASA', set: 'jupiter' },
  { id: 'jupiter-clouds', label: 'Clouds', width: 1600, height: 898, words: 'jupiter cloud storm gas', by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY 3.0)', set: 'jupiter' },
  { id: 'jupiter-winds', label: 'Winds', width: 1600, height: 1351, words: 'jupiter wind storm hurricane red spot', by: 'NASA/JPL', set: 'jupiter' },
  { id: 'jupiter-lightning', label: 'Lightning', width: 1236, height: 1600, words: 'lightning thunder storm jupiter', by: 'NASA/JPL-Caltech/SwRI/JunoCam', set: 'jupiter' },
  { id: 'jupiter-probe', label: 'Probe', width: 1069, height: 1382, words: 'parachute probe capsule fall space', by: 'NASA Ames, C. Kallas', set: 'jupiter' },
  { id: 'jupiter-silence', label: 'Silence', width: 1024, height: 1024, words: 'jupiter cloud swirl', by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY)', set: 'jupiter' },
  { id: 'jupiter-ocean', label: 'Ocean', width: 1014, height: 1014, words: 'ocean wave liquid sea', by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Gary Eason (CC BY)', set: 'jupiter' },
  { id: 'jupiter-metal', label: 'Heat', width: 1066, height: 1071, words: 'lava heat hot metal core', by: 'NASA/JPL-Caltech/SwRI/ASI/INAF/JIRAM', set: 'jupiter' },
  { id: 'jupiter-face', label: 'Edge', width: 913, height: 1600, words: 'jupiter planet pole', by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Vladimir Tarasov (CC BY)', set: 'jupiter' },
];
export const sampleById = new Map(SAMPLES.map((s) => [s.id, s]));
export const sampleUrl = (id: string) => `${import.meta.env.BASE_URL}samples/${id}.jpg`;
/** The general shelf: everything that is not part of a ready-made story. */
export const SHELF = SAMPLES.filter((s) => !s.set);
