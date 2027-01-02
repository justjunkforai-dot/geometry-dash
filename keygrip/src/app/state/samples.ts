export interface Sample { id: string; label: string; width: number; height: number; by: string; /** Belongs to a ready-made story and is kept out of the general shelf. */ set?: string }
/** Pictures that ship with the app, already turned into scenes. Full credits are in public/samples/CREDITS.md. */
export const SAMPLES: Sample[] = [
  { id: 'highland', label: 'Highland', width: 1600, height: 1067, by: 'Elias Carlsson' },
  { id: 'taxis', label: 'Taxis', width: 1600, height: 1064, by: 'Andrew Ruiz' },
  { id: 'lake', label: 'Lake', width: 1600, height: 1067, by: 'Joshua Earle' },
  { id: 'camera', label: 'Camera', width: 1600, height: 1067, by: 'Nicola Perantoni' },
  { id: 'bust', label: 'Aphrodite', width: 791, height: 900, by: 'Cleveland Museum of Art' },
  { id: 'ridge', label: 'Ridge', width: 1600, height: 1164, by: 'Danka & Peter' },
  { id: 'rover', label: 'Perseverance', width: 1920, height: 1412, by: 'NASA/JPL-Caltech/MSSS' },
  { id: 'alley', label: 'Alley', width: 1200, height: 1600, by: 'Matthew Skinner' },
  { id: 'pug', label: 'Pug', width: 1600, height: 1067, by: 'Matthew Wiebe' },
  { id: 'lighthouse', label: 'Lighthouse', width: 1600, height: 1066, by: 'Tony Naccarato' },
];
export const sampleById = new Map(SAMPLES.map((s) => [s.id, s]));
export const sampleUrl = (id: string) => `${import.meta.env.BASE_URL}samples/${id}.jpg`;
