import { guessLang, langOf, type Lang } from './languages.ts';

/** Voices that run in the browser: Kokoro 82M, Apache-2.0. `local:<id>` in a film. */
export interface Voice { id: string; name: string; /** What the list is sorted by. */ accent: string; hint: string }
export const VOICES: Voice[] = [
  { id: 'am_michael', name: 'Michael', accent: 'American', hint: 'Even and unhurried' },
  { id: 'af_heart', name: 'Heart', accent: 'American', hint: 'Warm and natural' },
  { id: 'am_fenrir', name: 'Fenrir', accent: 'American', hint: 'Firm' },
  { id: 'af_bella', name: 'Bella', accent: 'American', hint: 'Bright and expressive' },
  { id: 'bm_george', name: 'George', accent: 'British', hint: 'Measured' },
  { id: 'bf_emma', name: 'Emma', accent: 'British', hint: 'Calm and clear' },
  { id: 'am_puck', name: 'Puck', accent: 'American', hint: 'Lively' },
  { id: 'af_nicole', name: 'Nicole', accent: 'American', hint: 'Close, almost whispering' },
  { id: 'bm_fable', name: 'Fable', accent: 'British', hint: 'Tells stories' },
  { id: 'af_aoede', name: 'Aoede', accent: 'American', hint: 'Light' },
  { id: 'af_kore', name: 'Kore', accent: 'American', hint: 'Steady' },
  { id: 'af_sarah', name: 'Sarah', accent: 'American', hint: 'Soft' },
  { id: 'hm_omega', name: 'Omega', accent: 'Hindi', hint: 'Deep' }, { id: 'hf_alpha', name: 'Alpha', accent: 'Hindi', hint: 'High' }, { id: 'hm_psi', name: 'Psi', accent: 'Hindi', hint: 'Deep' }, { id: 'hf_beta', name: 'Beta', accent: 'Hindi', hint: 'High' },
  { id: 'em_alex', name: 'Alex', accent: 'Spanish', hint: 'Deep' }, { id: 'ef_dora', name: 'Dora', accent: 'Spanish', hint: 'High' },
  { id: 'ff_siwis', name: 'Siwis', accent: 'French', hint: 'High' },
  { id: 'im_nicola', name: 'Nicola', accent: 'Italian', hint: 'Deep' }, { id: 'if_sara', name: 'Sara', accent: 'Italian', hint: 'High' },
  { id: 'pm_alex', name: 'Alex', accent: 'Portuguese', hint: 'Deep' }, { id: 'pf_dora', name: 'Dora', accent: 'Portuguese', hint: 'High' },
];
export const voiceById = new Map(VOICES.map((v) => [v.id, v]));
/** A voice that can read this text. The chosen one stays unless it speaks another language. */
export const voiceFor = (voice: string, text: string): string => { const has = langOf(voice), needs = guessLang(text); return has && needs && has !== needs ? `local:${voicesIn(needs)[0].id}` : voice; };
/** The voices of a language, best first. */
export const voicesIn = (lang: Lang) => VOICES.filter((v) => langOf(`local:${v.id}`) === lang);
