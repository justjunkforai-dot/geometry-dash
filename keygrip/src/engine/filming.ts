/** What a video model is told, and how long its clips should be. */

/** Added to the instructions for the writer when a video model films the shots. */
export const ACTION = `A video model films each picture as a clip of a few seconds. "action" says in one or two plain English sentences what moves during the line: one clear action that fits into three to five seconds, and how the surroundings and the light move with it. Make it big, physical and surprising, never somebody who just stands there. It continues "picture", names who or what acts, and brings in nothing that is not in the picture. Nobody speaks.`;

const end = (s: string) => { const t = s.replace(/\*/g, '').replace(/\s+/g, ' ').trim(); return t && (/[.!?]["'”]?$/.test(t) ? t : `${t}.`); };
const upper = (s: string) => s && s[0].toUpperCase() + s.slice(1);
export interface Direction { /** What is in the picture. */ scene?: string; /** What moves. */ action?: string; /** How the camera moves, from the catalogue of moves. */ camera?: string; /** The model makes sound as well. */ sound?: boolean; /** A narrator speaks over it. */ narrated?: boolean; /** The clip starts from a picture that shows the scene already. */ fromPicture?: boolean }
/** One description in the order video models read best: what happens, where, and only then the camera. */
export function filmPrompt(d: Direction): string {
  const scene = end(d.scene ?? ''), action = end(d.action ?? '') || 'The scene is alive: everything that can move does, with weight and momentum.';
  return [d.fromPicture ? action : scene, d.fromPicture ? scene : action, d.camera ? `Camera: ${upper(end(d.camera))}` : '', 'One continuous shot, realistic physics.',
    d.sound ? (d.narrated ? 'Only the natural sounds of the scene are heard. Nobody speaks and there is no music.' : 'The natural sounds of the scene are heard.') : ''].filter(Boolean).join(' ');
}
/** The shortest clip that covers a shot. A longer shot plays the longest one a little slower. */
export function clipLength(durations: string[], seconds: number): string {
  const all = durations.filter((d) => Number(d) > 0).sort((a, b) => Number(a) - Number(b)); return all.find((d) => Number(d) >= seconds - 0.15) ?? all[all.length - 1] ?? '5';
}
export const gigabytes = (bytes: number) => { const v = bytes / 1e9; return v >= 10 ? `${Math.round(v)} GB` : v >= 1 ? `${v.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`; };
/** How long a download still takes, in words. */
export const remaining = (bytes: number, speed: number | null): string => { if (!speed || speed < 1) return ''; const m = bytes / speed / 60; return m < 1 ? 'less than a minute left' : m < 90 ? `about ${Math.max(1, Math.round(m))} ${Math.round(m) === 1 ? 'minute' : 'minutes'} left` : `about ${Math.round(m / 60)} hours left`; };
