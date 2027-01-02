import { isCard, withCard } from './cards.ts';
import { newId } from './shot.ts';
import type { Film, Hook, Shot } from './types.ts';

/** Several first shots for one film, to find out which of them keeps people watching. Everything after the first shot is shared. */
export const MOST_OPENINGS = 6;
export interface Opening { i: number; name: string; shot: Shot; /** In the film right now. */ on: boolean }
/** The place of the one that is in the film is empty in the list, so that nothing exists twice. */
export function openingsOf(f: Film): Opening[] {
  const first = f.shots[0]; if (!first) return [];
  return (f.openings ?? [null]).map((s, i) => ({ i, name: String.fromCharCode(65 + i), shot: s ?? first, on: !s }));
}
/** Puts another opening into the film. The cut that follows the first shot stays. */
export function withOpening(f: Film, i: number): Film {
  const next = f.openings?.[i], first = f.shots[0]; if (!next || !first) return f;
  const { [first.id]: join, ...joins } = f.joins;
  return { ...f, shots: [next, ...f.shots.slice(1)], joins: join ? { ...joins, [next.id]: join } : joins, openings: f.openings!.map((s, n) => (n === i ? null : s ?? first)) };
}
/** The film once with each of its openings. */
export const versionsOf = (f: Film): { name: string; film: Film }[] => openingsOf(f).map((o) => ({ name: o.name, film: withOpening(f, o.i) }));

/** What the file of one version is called. */
export const versionName = (f: Film, opening: string) => (f.openings ? `${f.name}, opening ${opening}` : f.name);

/** The same shot with other words. Picture and camera stay, so a comparison says something about the words. */
const other = (first: Shot, h: Hook): Shot => withCard({ ...structuredClone(first), id: newId(), line: h.say, pause: undefined }, h.card ?? '');
export function addOpenings(f: Film, hooks: Hook[]): Film {
  const first = f.shots[0], had = new Set(openingsOf(f).map((o) => o.shot.line)), fresh = hooks.filter((h, i) => h.say && !had.has(h.say) && hooks.findIndex((x) => x.say === h.say) === i); if (!first || !fresh.length) return f;
  return { ...f, openings: [...(f.openings ?? [null]), ...fresh.map((h) => other(first, h))].slice(0, MOST_OPENINGS) };
}
/** Takes one out. When it is the one in the film, a neighbour takes its place. */
export function dropOpening(f: Film, i: number): Film {
  const list = f.openings; if (!list || list.length < 2 || i < 0 || i >= list.length) return f;
  const g = list[i] ? f : withOpening(f, i ? i - 1 : 1), rest = g.openings!.filter((_, n) => n !== i);
  return { ...g, openings: rest.length > 1 ? rest : undefined };
}
export function patchOpening(f: Film, i: number, change: (s: Shot) => Shot): Film {
  const list = f.openings ?? [null]; if (i < 0 || i >= list.length) return f;
  return list[i] ? { ...f, openings: list.map((s, n) => (n === i ? change(s!) : s)) } : { ...f, shots: f.shots.map((s, n) => (n ? s : change(s))) };
}
export const cardOf = (s: Shot) => s.titles.find(isCard)?.text.replace(/\n/g, ' ') ?? '';
/** Keeps a stored list usable: exactly one empty place, and nothing that is also in the film. */
export function tidyOpenings(list: unknown, shots: Shot[], read: (s: Shot) => Shot): (Shot | null)[] | undefined {
  if (!Array.isArray(list)) return undefined; let open = false; const out: (Shot | null)[] = [], ids = new Set(shots.map((s) => s.id));
  for (const s of list as (Shot | null)[]) { if (!s) { if (!open) out.push(null); open = true; } else if (typeof s.source === 'string') { const r = read(s); if (ids.has(r.id)) r.id = newId(); ids.add(r.id); out.push(r); } }
  if (!open) out.unshift(null); return out.length > 1 ? out.slice(0, MOST_OPENINGS) : undefined;
}
