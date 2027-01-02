/** What the voices on this device can speak. */
export type Lang = 'en' | 'hi' | 'es' | 'fr' | 'it' | 'pt';
export interface Language { id: Lang; label: string; /** What a writer is asked for. */ writing: string; /** The same language for eSpeak. */ sounds: string; hello: string }
export const LANGUAGES: Language[] = [
  { id: 'en', label: 'English', writing: 'English', sounds: 'en-us', hello: 'This is how I sound when I read your script.' },
  { id: 'hi', label: 'Hindi', writing: 'everyday spoken Hindi, in Devanagari script', sounds: 'hi', hello: 'आपकी कहानी मैं कुछ इस तरह पढ़ूँगी।' },
  { id: 'es', label: 'Spanish', writing: 'Spanish', sounds: 'es', hello: 'Así sueno cuando leo tu guion.' },
  { id: 'fr', label: 'French', writing: 'French', sounds: 'fr', hello: 'Voilà comment je lis votre texte.' },
  { id: 'it', label: 'Italian', writing: 'Italian', sounds: 'it', hello: 'Ecco come leggo il tuo testo.' },
  { id: 'pt', label: 'Portuguese', writing: 'Brazilian Portuguese', sounds: 'pt-br', hello: 'É assim que eu leio o seu texto.' },
];
export const languageById = new Map(LANGUAGES.map((l) => [l.id, l]));
const FIRST: Record<string, Lang> = { a: 'en', b: 'en', e: 'es', f: 'fr', h: 'hi', i: 'it', p: 'pt' };
/** The language of a voice on this device, from the first letter of its name. Other voices speak whatever they are given. */
export const langOf = (voice: string): Lang | null => (voice.startsWith('local:') ? FIRST[voice[6]] ?? 'en' : null);

/* Small words nobody can avoid. Words that two of the languages share count for both and so for neither. */
const SMALL: [Lang, string][] = [
  ['en', 'the and of is was were it you that this they with for have has had not are from what when would your his her their there but one all into a in to on by if nobody never'],
  ['es', 'el la los las de del que y en un una es era por con para no se su lo como más pero sus le ya o fue este sí porque esta entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante uno ni contra ese eso había nadie nunca años'],
  ['fr', 'le la les de des du que et en un une est était par avec pour ne pas se son sa ses il elle ce cette qui dans au aux sur plus mais ou où nous vous ils elles je tu on y a ont été être fait tout sans jamais personne ans'],
  ['it', 'il lo la gli le di del della dei che e in un una è era per con non si suo sua come più ma o anche al alla nel nella dal dalla sono ha hanno questo questa quando dove chi tutto senza mai nessuno anni io noi fu ogni'],
  ['pt', 'o a os as de do da dos das que e em um uma é era por com para não se seu sua como mais mas ou também ao à no na nos nas pelo pela são foi tem têm este esta isso quando onde quem tudo sem nunca ninguém anos você ele ela há já até'],
];
const KNOWN = new Map<string, Lang[]>(); for (const [lang, list] of SMALL) for (const w of list.split(' ')) KNOWN.set(w, [...(KNOWN.get(w) ?? []), lang]);
const HINDI = new Set('है हैं था थी थे हो गया गई गए का की के को में से पर ने और या तो ही भी यह वह ये वे इस उस एक कि जो क्या कोई कुछ नहीं मत अगर जब तब तक लिए साथ आप आपको हम मैं तुम उसका उसकी इसका इसकी उनके अपने अपनी अपना बाद पहले फिर यहाँ वहाँ रहा रही रहे होगा होगी होंगे जाता जाती जाते जाएँ जाए कर करता करती करते हुआ हुई हुए लेकिन मगर बस सब'.split(' '));
/** True for words that carry no weight of their own in this language. */
export const isFiller = (word: string, lang: Lang | null) => { const w = word.toLowerCase().normalize('NFC'); return lang === 'hi' ? HINDI.has(w) : !!lang && lang !== 'en' && !!KNOWN.get(w)?.includes(lang); };
/** A guess at the language of a text, or null when it gives nothing away. */
export function guessLang(text: string): Lang | null {
  const letters = text.match(/\p{L}/gu)?.length ?? 0; if (!letters) return null;
  if ((text.match(/[\u0900-\u097f]/g)?.length ?? 0) > letters * 0.3) return 'hi';
  const score = new Map<Lang, number>(), words = text.toLowerCase().normalize('NFC').match(/\p{L}+/gu) ?? []; let hits = 0;
  for (const w of words) { const langs = KNOWN.get(w); if (!langs) continue; hits++; for (const l of langs) score.set(l, (score.get(l) ?? 0) + 1 / langs.length); }
  if (/[ñ¿¡]/.test(text)) score.set('es', (score.get('es') ?? 0) + 2); if (/[ãõ]/i.test(text)) score.set('pt', (score.get('pt') ?? 0) + 2); if (/[œêûç]|\b[ljdcn]['’]/i.test(text)) score.set('fr', (score.get('fr') ?? 0) + 0.7);
  const [best, next] = [...score].sort((a, b) => b[1] - a[1]); if (!best || (hits < 2 && best[1] < 2)) return null;
  return best[1] > (next?.[1] ?? 0) * 1.15 ? best[0] : null;
}
/** What to write in: the language someone typed in, or else the one the voice speaks. Nothing for English. */
export const writeIn = (text: string, voice: string): Lang | undefined => { const typed = guessLang(text), l = typed && typed !== 'en' ? typed : langOf(voice); return l && l !== 'en' ? l : undefined; };
/** Instructions for a writer, or nothing for English. */
export const writeRule = (lang: string | undefined, what: string, rest = '') => { const l = languageById.get(lang as Lang); return l && l.id !== 'en' ? `Write ${what} in ${l.writing}, the way a native speaker tells it and never like a translation.${rest}` : ''; };
/** Letters that need more room above and below than Latin ones. */
export const TALL = /[\u0900-\u097f]/;
