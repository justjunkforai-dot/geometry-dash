/** From written text to what the voice model reads, and back from its timing to the written words. */

const SCALE = /^(hundred|thousand|million|billion|trillion)([.,;:!?"')\]]*)$/i;
const SHORT: Record<string, string> = { 'dr.': 'Doctor', 'mr.': 'Mister', 'mrs.': 'Missus', 'ms.': 'Miz', 'prof.': 'Professor', 'vs.': 'versus', 'vs': 'versus', 'etc.': 'et cetera', 'st.': 'Saint', 'no.': 'number', 'approx.': 'approximately', 'e.g.': 'for example', 'i.e.': 'that is', 'km/h': 'kilometres per hour', 'mph': 'miles per hour', 'km': 'kilometres', 'kg': 'kilograms', 'cm': 'centimetres', 'mm': 'millimetres', 'ft': 'feet', 'lbs': 'pounds', '&': 'and', 'w/': 'with' };
const COIN: Record<string, [string, string, string]> = { $: ['dollar', 'dollars', 'cents'], '£': ['pound', 'pounds', 'pence'], '€': ['euro', 'euros', 'cents'] };
const two = (v: string) => (v[0] === '0' ? `oh ${v[1]}` : v);

/** "1977" is said as two halves, "2005" is not. */
function year(y: string, s: string): string {
  const n = +y;
  if (n < 1100 || n > 2099 || (n % 1000 < 10)) return y + (s ? 's' : '');
  const a = y.slice(0, 2), b = y.slice(2);
  return b === '00' ? `${a} hundred${s ? 's' : ''}` : `${a} ${two(b)}${s ? 's' : ''}`;
}
function number(v: string): string {
  const plain = v.replace(/,(?=\d{3})/g, '');
  const [a, b] = plain.split('.');
  return b ? `${a} point ${[...b].join(' ')}` : a;
}

/** What is said for each written word. Same length as `words`, so captions always show the text as written. */
export function spokenForms(words: string[]): string[] {
  const out = words.map((w) => w.replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/…/g, '...'));
  for (let i = 0; i < out.length; i++) {
    const bare = out[i].toLowerCase().replace(/^["'(]+|["')\],;:!?]+$/g, ''), tail = out[i].match(/[.,;:!?"')\]]*$/)![0];
    if (SHORT[bare]) { out[i] = SHORT[bare] + (bare.endsWith('.') ? tail.replace(/^\./, '') : tail); continue; }
    const money = out[i].match(/^(["'(]*)([$£€])(\d[\d,]*(?:\.\d+)?)([kmb]?)([.,;:!?"')\]]*)$/i);
    if (money) {
      // "a $20 bill", but "it cost $20".
      const [, open, sign, amount, unit, end] = money, describes = /^(a|an|the|this|that|every|per|another)$/i.test(words[i - 1] ?? ''), [one, plural, small] = COIN[sign], next = out[i + 1]?.match(SCALE), big = { k: ' thousand', m: ' million', b: ' billion' }[unit.toLowerCase()];
      const many = describes && !(next ? next[2] : end) ? one : plural;
      if (next) { out[i] = open + number(amount); out[i + 1] = `${next[1]} ${many}${next[2]}`; i++; }
      else if (big) out[i] = `${open}${number(amount)}${big} ${many}${end}`;
      else { const [whole, cents] = amount.replace(/,/g, '').split('.'); out[i] = `${open}${whole} ${whole === '1' ? one : many}${cents ? ` and ${+cents.padEnd(2, '0').slice(0, 2)} ${small}` : ''}${end}`; }
      continue;
    }
    out[i] = out[i]
      .replace(/^#(?=\d)/, 'number ')
      .replace(/\b(\d{1,2}):(\d{2})\b/, (_, h, m) => (m === '00' ? `${h} o'clock` : `${h} ${two(m)}`))
      .replace(/^(\d+(?:\.\d+)?)[-–](\d+(?:\.\d+)?)/, '$1 to $2')
      .replace(/°\s*c\b/i, ' degrees Celsius').replace(/°\s*f\b/i, ' degrees Fahrenheit').replace(/°/, ' degrees')
      .replace(/(\d)%/, '$1 percent').replace(/(\d)\+/, '$1 plus').replace(/(\d)x\b/i, '$1 times')
      .replace(/(^|[^\d.,])(\d{4})(s?)(?![\d,]|\.\d)/, (_, a, y, s) => a + year(y, s))
      .replace(/\d[\d,]*\.\d+|\d{1,3}(?:,\d{3})+/g, number)
      .replace(/^[-–—]+$/, ',').replace(/[–—]/g, ', ');
  }
  return out;
}

/** Other languages bring their own rules for numbers and short forms. Only signs the voices do not know are changed. */
const plainForms = (words: string[]): string[] => words.map((w) => w.replace(/[‘’]/g, "'").replace(/[“”„«»]/g, '"').replace(/…/g, '...').replace(/[¿¡]/g, '').replace(/[।॥]/g, '.').replace(/^[-–—]+$/, ',').replace(/[–—]/g, ', ')
  // Nineteen hundred ninety-five, as years are said in Hindi.
  .replace(/^(1[1-9])(\d\d)(?![\d,.]\d|\d)/, (all, a, b) => (/[\u0900-\u097f]/.test(words.join('')) ? `${a} सौ${b === '00' ? '' : ` ${+b}`}` : all)));

const MARKS = /[;:,.!?"()]+/g;
/** Everything the model has a sound for. Other characters are dropped. */
export const SOUNDS: Record<string, number> = { $: 0, ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16, '\u0303': 17, ʣ: 18, ʥ: 19, ʦ: 20, ʨ: 21, ᵝ: 22, ꭧ: 23, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, ᵊ: 42, a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, ɑ: 69, ɐ: 70, ɒ: 71, æ: 72, β: 75, ɔ: 76, ɕ: 77, ç: 78, ɖ: 80, ð: 81, ʤ: 82, ə: 83, ɚ: 85, ɛ: 86, ɜ: 87, ɟ: 90, ɡ: 92, ɥ: 99, ɨ: 101, ɪ: 102, ʝ: 103, ɯ: 110, ɰ: 111, ŋ: 112, ɳ: 113, ɲ: 114, ɴ: 115, ø: 116, ɸ: 118, θ: 119, œ: 120, ɹ: 123, ɾ: 125, ɻ: 126, ʁ: 128, ɽ: 129, ʂ: 130, ʃ: 131, ʈ: 132, ʧ: 133, ʊ: 135, ʋ: 136, ʌ: 138, ɣ: 139, ɤ: 140, χ: 142, ʎ: 143, ʒ: 147, ʔ: 148, ˈ: 156, ˌ: 157, ː: 158, ʰ: 162, ʲ: 164, '↓': 169, '→': 171, '↗': 172, '↘': 173, ᵻ: 177 };

export type Phonemizer = (text: string) => Promise<string>;
const tidy = (p: string, british: boolean) => {
  let s = p.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l').replace(/g/g, 'ɡ').replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ').replace(/ z(?=[;:,.!?" ]|$)/g, 'z');
  if (!british) s = s.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
  return [...s].filter((c) => c in SOUNDS && c !== '$').join('');
};

export interface Read { /** What the model reads. */ sounds: string; /** For every character of `sounds`, which written word it belongs to, or -1. */ owner: Int16Array }

/** Turns written words into sounds, and keeps track of which sound belongs to which word. */
export async function read(words: string[], phonemize: Phonemizer, how: 'american' | 'british' | 'other'): Promise<Read> {
  const other = how === 'other', clean = (p: string) => (other ? [...p.replace(/g/g, 'ɡ')].filter((c) => c in SOUNDS && c !== '$').join('') : tidy(p, how === 'british')), forms = other ? plainForms(words) : spokenForms(words), text = forms.join(' ').replace(/\.{3,}/g, '…').replace(/\s+/g, ' ').trim();
  // The voice needs whole phrases for its rhythm; punctuation goes through untouched.
  const parts: string[] = []; let at = 0;
  for (const m of text.matchAll(/\s*[;:,.!?"()…]+\s*/g)) {
    const before = text.slice(at, m.index);
    if (before.trim()) parts.push(await phonemize(before.trim()));
    parts.push(m[0]); at = m.index + m[0].length;
  }
  if (text.slice(at).trim()) parts.push(await phonemize(text.slice(at).trim()));
  const sounds = clean(parts.join('')).trim();
  const single: string[] = [];
  for (const f of forms) { const bare = f.replace(MARKS, ' ').replace(/\s+/g, ' ').trim(); single.push(other && !bare ? '' : clean(await phonemize(bare || ' '))); }
  return { sounds, owner: align(sounds, single) };
}

const SKIP = /[ˈˌː ;:,.!?"()“”…—\u0303]/, VOWEL = /[aeiouyøœɑɐɒæɔəɚɛɜɪʊʌᵻᵊɨɯAIOQWY]/;
/** Lines the full reading up with the words read one by one; connected speech changes sounds, so this is an edit distance. */
export function align(sounds: string, single: string[]): Int16Array {
  const all = [...sounds], a: number[] = [], b: string[] = [], word: number[] = [], owner = new Int16Array(all.length).fill(-1);
  all.forEach((c, i) => { if (!SKIP.test(c)) a.push(i); });
  single.forEach((s, w) => { for (const c of s) if (!SKIP.test(c)) { b.push(c); word.push(w); } });
  const n = a.length, m = b.length, W = m + 1, cost = new Float32Array((n + 1) * W), GAP = 0.8;
  for (let i = 1; i <= n; i++) cost[i * W] = i * GAP;
  for (let j = 1; j <= m; j++) cost[j] = j * GAP;
  const swap = (x: string, y: string) => (x === y ? 0 : VOWEL.test(x) && VOWEL.test(y) ? 0.5 : 1.1);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) cost[i * W + j] = Math.min(cost[(i - 1) * W + j - 1] + swap(all[a[i - 1]], b[j - 1]), cost[(i - 1) * W + j] + GAP, cost[i * W + j - 1] + GAP);
  for (let i = n, j = m; i > 0;) {
    const here = cost[i * W + j];
    if (j > 0 && Math.abs(here - cost[(i - 1) * W + j - 1] - swap(all[a[i - 1]], b[j - 1])) < 1e-4) { owner[a[i - 1]] = word[j - 1]; i--; j--; }
    else if (j > 0 && Math.abs(here - cost[i * W + j - 1] - GAP) < 1e-4) j--;
    else { owner[a[i - 1]] = word[Math.max(0, j - 1)] ?? 0; i--; }
  }
  // Stress marks belong to the sound after them, length marks to the one before.
  for (let i = all.length - 2; i >= 0; i--) if (owner[i] < 0 && /[ˈˌ]/.test(all[i])) owner[i] = owner[i + 1];
  for (let i = 1; i < all.length; i++) if (owner[i] < 0 && /[ː\u0303]/.test(all[i])) owner[i] = owner[i - 1];
  return owner;
}

/** Splits long text where a speaker would breathe. The model reads at most about 400 sounds in one go. */
export function breaths(words: string[], most = 42): string[][] {
  const out: string[][] = [[]];
  words.forEach((w, i) => {
    const cur = out[out.length - 1]; cur.push(w);
    const left = words.length - i - 1;
    if (left && ((/[.!?…।]["')]*$/.test(w) && cur.length >= most / 3 && left > 3) || (/[,;:]["')]*$/.test(w) && cur.length >= most * 0.7) || cur.length >= most)) out.push([]);
  });
  return out.filter((c) => c.length);
}
/** Written words, the way captions show them. */
/* French puts a space before ? and inside « ». Such a sign still belongs to its word, so that space becomes one that does not break. */
export const wordsOf = (text: string) => text.replace(/\u00a0/g, ' ').trim().replace(/\s+(?=[?!:;»%]+(?:\s|$))/g, '\u00a0').replace(/«\s+/g, '«\u00a0').split(/[^\S\u00a0]+/).filter(Boolean);
/** About how long a line takes to say, before it has been spoken. */
export const guess = (text: string, speed = 1) => Math.max(0.6, (text.replace(/\s+/g, ' ').trim().length / 15.5 + (text.match(/[.,;:!?।]/g)?.length ?? 0) * 0.16) / speed);
