import { align, type Found, type Reference, type Sound } from './align.ts';

export interface AlignRequest { voice: Sound; lines: Reference[] }
export type AlignReply = { found: Found[] } | { error: string };
self.onmessage = (e: MessageEvent<AlignRequest>) => {
  let reply: AlignReply; try { reply = { found: align(e.data.voice, e.data.lines) }; } catch (x) { reply = { error: x instanceof Error ? x.message : 'The recording could not be read.' }; }
  postMessage(reply);
};
