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
  { id: 'jupiter-planet', label: 'Jupiter', width: 1600, height: 1600, by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY)', set: 'jupiter' },
  { id: 'jupiter-alone', label: 'Alone', width: 1600, height: 1600, by: 'NASA', set: 'jupiter' },
  { id: 'jupiter-entry', label: 'Entry', width: 1600, height: 1067, by: 'NASA Ames', set: 'jupiter' },
  { id: 'jupiter-newyork', label: 'New York', width: 1600, height: 1064, by: 'NASA, Chris Hadfield', set: 'jupiter' },
  { id: 'jupiter-sun', label: 'Sun', width: 1016, height: 1017, by: 'NASA/GSFC/SDO', set: 'jupiter' },
  { id: 'jupiter-drift', label: 'Adrift', width: 1600, height: 1156, by: 'NASA', set: 'jupiter' },
  { id: 'jupiter-clouds', label: 'Clouds', width: 1600, height: 898, by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY 3.0)', set: 'jupiter' },
  { id: 'jupiter-winds', label: 'Winds', width: 1600, height: 1351, by: 'NASA/JPL', set: 'jupiter' },
  { id: 'jupiter-lightning', label: 'Lightning', width: 1236, height: 1600, by: 'NASA/JPL-Caltech/SwRI/JunoCam', set: 'jupiter' },
  { id: 'jupiter-probe', label: 'Probe', width: 1069, height: 1382, by: 'NASA Ames, C. Kallas', set: 'jupiter' },
  { id: 'jupiter-silence', label: 'Silence', width: 1024, height: 1024, by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Kevin M. Gill (CC BY)', set: 'jupiter' },
  { id: 'jupiter-ocean', label: 'Ocean', width: 1014, height: 1014, by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Gary Eason (CC BY)', set: 'jupiter' },
  { id: 'jupiter-metal', label: 'Heat', width: 1066, height: 1071, by: 'NASA/JPL-Caltech/SwRI/ASI/INAF/JIRAM', set: 'jupiter' },
  { id: 'jupiter-face', label: 'Edge', width: 913, height: 1600, by: 'NASA/JPL-Caltech/SwRI/MSSS, edited by Vladimir Tarasov (CC BY)', set: 'jupiter' },
];
export const sampleById = new Map(SAMPLES.map((s) => [s.id, s]));
export const sampleUrl = (id: string) => `${import.meta.env.BASE_URL}samples/${id}.jpg`;
/** The general shelf: everything that is not part of a ready-made story. */
export const SHELF = SAMPLES.filter((s) => !s.set);
