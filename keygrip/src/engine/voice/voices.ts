/** Voices that run in the browser: Kokoro 82M, Apache-2.0. `local:<id>` in a film. */
export interface Voice { id: string; name: string; accent: 'American' | 'British'; hint: string }
export const VOICES: Voice[] = [
  { id: 'am_michael', name: 'Michael', accent: 'American', hint: 'Even and unhurried' },
  { id: 'af_heart', name: 'Heart', accent: 'American', hint: 'Warm, the most natural of the set' },
  { id: 'am_fenrir', name: 'Fenrir', accent: 'American', hint: 'Firm' },
  { id: 'af_bella', name: 'Bella', accent: 'American', hint: 'Bright and expressive' },
  { id: 'bm_george', name: 'George', accent: 'British', hint: 'Measured' },
  { id: 'bf_emma', name: 'Emma', accent: 'British', hint: 'Calm and clear' },
  { id: 'am_puck', name: 'Puck', accent: 'American', hint: 'Lively' },
  { id: 'af_nicole', name: 'Nicole', accent: 'American', hint: 'Close to the microphone, almost whispering' },
  { id: 'bm_fable', name: 'Fable', accent: 'British', hint: 'Tells stories' },
  { id: 'af_aoede', name: 'Aoede', accent: 'American', hint: 'Light' },
  { id: 'af_kore', name: 'Kore', accent: 'American', hint: 'Steady' },
  { id: 'af_sarah', name: 'Sarah', accent: 'American', hint: 'Soft' },
];
export const voiceById = new Map(VOICES.map((v) => [v.id, v]));
