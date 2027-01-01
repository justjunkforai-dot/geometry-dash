/** Who may use this server: the page it served, and when a password is set, only people who know it. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { Problem } from './problem.ts';

const COOKIE = 'keygrip';
const MONTH = 30 * 86_400;

const hostOf = (c: Context) => (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase();

/**
 * Any website can make a browser send requests to localhost. Browsers say where a request came from,
 * so one that changes something (or spends credits) must come from our own page.
 * Requests without either header come from a script or terminal, not from someone else's website.
 */
export const sameOriginOnly: MiddlewareHandler = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const site = c.req.header('sec-fetch-site'), origin = c.req.header('origin');
    let own = true;
    if (site) own = site === 'same-origin' || site === 'none';
    else if (origin !== undefined) own = URL.canParse(origin) && new URL(origin).host.toLowerCase() === hostOf(c);
    if (!own) throw new Problem(403, 'This request came from another website, so it was blocked. Open Keygrip directly and try again.');
  }
  await next();
};

/**
 * A hostile domain can point its own name at 127.0.0.1 and then pass the check above as "same origin".
 * It cannot fake the Host header, so without a password only names that belong to a private network are served.
 */
export function privateNamesOnly(password: string | null, allowed: string[]): MiddlewareHandler {
  return async (c, next) => {
    const name = hostOf(c).replace(/:\d+$/, '').replace(/^\[|\]$/g, '').replace(/\.$/, '');
    const isPrivate = isIP(name) > 0 || !name.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(name) || allowed.includes(name);
    if (!password && !isPrivate) throw new Problem(403, `Keygrip does not answer to the name "${name.slice(0, 100)}" without a password. Set KEYGRIP_PASSWORD, or add the name to KEYGRIP_ALLOWED_HOSTS.`);
    await next();
  };
}

export function createAuth(db: DatabaseSync, password: string | null) {
  const failures = new Map<string, { count: number; until: number }>();
  const digest = (text: string) => createHash('sha256').update(text).digest();
  // Mixing in the password signs everyone out when it changes.
  const fingerprint = (token: string) => createHmac('sha256', password ?? '').update(token).digest('hex');
  const address = (c: Context) => { try { return getConnInfo(c).remote.address ?? 'unknown'; } catch { return 'unknown'; } };

  const open = (c: Context): boolean => {
    if (!password) return true;
    const token = getCookie(c, COOKIE);
    return !!token && !!db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?').get(fingerprint(token), Date.now());
  };

  const require: MiddlewareHandler = async (c, next) => {
    if (!open(c)) throw new Problem(401, 'Enter the password to open this studio.');
    await next();
  };

  const login = (c: Context, attempt: string): void => {
    if (!password) return;
    const from = address(c), now = Date.now(), before = failures.get(from);
    if (before && before.until > now) {
      const wait = Math.ceil((before.until - now) / 1000);
      c.header('Retry-After', String(wait));
      throw new Problem(429, `Too many wrong passwords. Wait ${wait} seconds and try again.`);
    }
    if (!timingSafeEqual(digest(attempt), digest(password))) {
      if (failures.size > 5000) failures.clear();
      const count = (before?.count ?? 0) + 1;
      failures.set(from, { count, until: count >= 5 ? now + Math.min(15 * 2 ** (count - 5), 900) * 1000 : 0 });
      throw new Problem(401, 'That password is not right.');
    }
    failures.delete(from);
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
    db.prepare('INSERT INTO sessions (hash, expires) VALUES (?, ?)').run(fingerprint(token), now + MONTH * 1000);
    const secure = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: MONTH, secure });
  };

  return { open, require, login };
}
