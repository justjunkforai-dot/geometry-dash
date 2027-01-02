/** eSpeak NG for the languages other than English. It weighs a few megabytes, so it comes only when somebody needs it. */
export async function otherLanguages(data: ArrayBuffer): Promise<(text: string, voice: string) => string> {
  const { default: load } = await import('@echogarden/espeak-ng-emscripten');
  // The package expects all languages of the world in one large file. Ours holds the few that are used; the rest stays empty.
  const head = new Uint32Array(data, 0, 2), ranges = new Uint32Array(data, 8, head[1] * 2), whole = new Uint8Array(head[0]); let at = 8 + head[1] * 8;
  for (let i = 0; i < ranges.length; i += 2) { const n = ranges[i + 1] - ranges[i]; whole.set(new Uint8Array(data, at, n), ranges[i]); at += n; }
  const m = await load({ getPreloadedPackage: () => whole.buffer }), speaker = new m.eSpeakNGWorker(), reader = new TextDecoder(); let now = '';
  return (text, voice) => {
    if (voice !== now) { if (speaker.set_voice(voice) !== 0) throw new Error(`This language is missing: ${voice}`); now = voice; }
    const from = speaker.text_to_phonemes(text, 1).ptr, all = m.HEAPU8; let to = from; while (all[to]) to++;
    return joined(reader.decode(all.slice(from, to)));
  };
}
const PAIRS: Record<string, string> = { aɪ: 'I', aʊ: 'W', dz: 'ʣ', dʒ: 'ʤ', eɪ: 'A', oʊ: 'O', əʊ: 'Q', ss: 'S', ts: 'ʦ', tʃ: 'ʧ', ɔɪ: 'Y' };
/** eSpeak puts a _ between sounds. Two letters without one are a single sound, and the voices learned a letter of its own for it. */
export const joined = (p: string) => p.replace(/\([a-z-]+\)/g, '').replace(/aɪ|aʊ|dz|dʒ|eɪ|oʊ|əʊ|ss|ts|tʃ|ɔɪ/g, (m) => PAIRS[m]).replace(/[_-]/g, '').replace(/[|\n]/g, ' ').replace(/\s+/g, ' ').trim();
