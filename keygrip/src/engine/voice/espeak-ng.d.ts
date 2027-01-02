declare module '@echogarden/espeak-ng-emscripten' {
  interface Speaker { set_voice(name: string): number; text_to_phonemes(text: string, ipa: number): { ptr: number } }
  interface Loaded { HEAPU8: Uint8Array; eSpeakNGWorker: new () => Speaker }
  export default function load(o: { getPreloadedPackage(name: string, size: number): ArrayBuffer }): Promise<Loaded>;
}
