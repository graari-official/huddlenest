import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { dataDir, get, run } from './db.ts';
import { type Ctx, type Env, type Member, fail } from './http.ts';
import { newToken, sha256 } from './secrets.ts';

const SESSION_COOKIE = 'fh_session';
const DEVICE_COOKIE = 'fh_device';
const SESSION_DAYS = 30;

const isHttps = (c: Ctx) => c.req.header('x-forwarded-proto') === 'https' || new URL(c.req.url).protocol === 'https:';
const cookieOpts = (c: Ctx, days: number) => ({
  httpOnly: true, sameSite: 'Strict' as const, path: '/', secure: isHttps(c), maxAge: days * 86400,
});

// ---- Devices: a browser becomes "paired" the first time a parent signs in on it.
// Only paired devices see the family picker or accept a kid's PIN.
export function currentDeviceId(c: Ctx): number | null {
  const tok = getCookie(c, DEVICE_COOKIE);
  if (!tok) return null;
  return get<{ id: number }>('SELECT id FROM devices WHERE token_hash=?', sha256(tok))?.id ?? null;
}
function deviceLabel(ua = ''): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os} · ${br}`;
}
export function pairDevice(c: Ctx, memberId: number): number {
  const tok = newToken();
  const id = run('INSERT INTO devices(token_hash,label,paired_by) VALUES(?,?,?)',
    sha256(tok), deviceLabel(c.req.header('user-agent')), memberId);
  setCookie(c, DEVICE_COOKIE, tok, cookieOpts(c, 400));
  return id;
}

// ---- Sessions: random token in an HttpOnly cookie; only its hash is stored.
export function startSession(c: Ctx, memberId: number, deviceId: number | null, kiosk = false) {
  const tok = newToken();
  run(`INSERT INTO sessions(token_hash,member_id,device_id,kiosk,expires_at) VALUES(?,?,?,?,datetime('now',?))`,
    sha256(tok), memberId, deviceId, kiosk ? 1 : 0, `+${SESSION_DAYS} days`);
  setCookie(c, SESSION_COOKIE, tok, cookieOpts(c, SESSION_DAYS));
}
export function endSession(c: Ctx) {
  const tok = getCookie(c, SESSION_COOKIE);
  if (tok) {
    // Signing out also stops this person's notifications on this device.
    const s = get<any>('SELECT member_id, device_id, kiosk FROM sessions WHERE token_hash=?', sha256(tok));
    if (s && !s.kiosk && s.device_id) run('DELETE FROM push_subs WHERE member_id=? AND device_id=?', s.member_id, s.device_id);
    run('DELETE FROM sessions WHERE token_hash=?', sha256(tok));
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}
export function sessionMember(c: Ctx): (Member & { sessionId: number; deviceId: number | null }) | null {
  const tok = getCookie(c, SESSION_COOKIE);
  if (!tok) return null;
  const row = get<any>(
    `SELECT s.id AS sessionId, s.device_id AS deviceId, s.last_seen, s.kiosk, m.id, m.name, m.role, m.color, m.emoji
     FROM sessions s JOIN members m ON m.id = s.member_id
     WHERE s.token_hash=? AND s.expires_at > datetime('now') AND m.archived=0`, sha256(tok));
  if (!row) return null;
  if (Date.now() - Date.parse(row.last_seen + 'Z') > 3600_000) {
    run(`UPDATE sessions SET last_seen=datetime('now'), expires_at=datetime('now',?) WHERE id=?`,
      `+${SESSION_DAYS} days`, row.sessionId);
    if (row.deviceId) run(`UPDATE devices SET last_seen=datetime('now') WHERE id=?`, row.deviceId);
  }
  delete row.last_seen;
  // A kitchen-display session belongs to nobody: it gets a placeholder identity with its own narrow role.
  if (row.kiosk) Object.assign(row, KIOSK);
  delete row.kiosk;
  return row;
}

export const KIOSK = { id: 0, name: 'Kitchen', role: 'kiosk' as const, color: 'teal', emoji: '🏠' };
// Everything the kitchen display is allowed to call. Anything not listed is refused.
const KIOSK_MAY = [
  /^GET \/api\/(stream|members|events|chores|stars|lists|messages|settings)$/,
  /^GET \/api\/photos(\/[0-9a-fA-F-]{36})?$/,
  /^POST \/api\/chores\/\d+\/done$/,
  /^POST \/api\/lists\/\d+\/items$/,
  /^PATCH \/api\/items\/\d+$/,
];
/** Modules add what the kitchen display may call for them (see modules.ts). */
export const allowForKiosk = (...patterns: RegExp[]) => { KIOSK_MAY.push(...patterns); };

export const requireAuth: MiddlewareHandler<Env> = async (c, next) => {
  const m = sessionMember(c);
  if (!m) return c.json({ error: 'Please sign in' }, 401);
  const { sessionId, deviceId, ...member } = m;
  if (member.role === 'kiosk' && !KIOSK_MAY.some((re) => re.test(`${c.req.method} ${c.req.path}`))) {
    return c.json({ error: 'The kitchen display cannot do that' }, 403);
  }
  c.set('member', member);
  c.set('sessionId', sessionId);
  c.set('deviceId', deviceId);
  await next();
};
export const requireParent: MiddlewareHandler<Env> = async (c, next) => {
  if (c.get('member').role !== 'parent') return c.json({ error: 'Only a parent can do that' }, 403);
  await next();
};
export const isParent = (c: Ctx) => c.get('member').role === 'parent';

// ---- Brute-force protection: 5 misses locks that key, doubling up to 15 minutes.
// Misses are forgotten after a quiet half hour, so a few typos a week never add up to a lock.
const FORGET_MS = 30 * 60_000;
const misses = new Map<string, { n: number; until: number; last: number }>();
function current(key: string, now = Date.now()) {
  const f = misses.get(key);
  if (f && f.until <= now && now - f.last > FORGET_MS) {
    misses.delete(key);
    return undefined;
  }
  return f;
}
export function assertNotLocked(key: string) {
  const f = current(key);
  if (f && f.until > Date.now()) {
    fail(429, `Too many tries. Wait ${Math.ceil((f.until - Date.now()) / 1000)} seconds and try again.`);
  }
}
export function recordMiss(key: string, threshold = 5) {
  const now = Date.now();
  const f = current(key, now) ?? { n: 0, until: 0, last: now };
  f.n++;
  f.last = now;
  if (f.n >= threshold) f.until = now + Math.min(15 * 60_000, 30_000 * 2 ** (f.n - threshold));
  misses.set(key, f);
  if (misses.size > 5000) for (const k of misses.keys()) current(k, now); // drop what has been forgotten
}
/** Test hook: moves every counted miss back in time, as if `ms` had passed. */
export function ageMisses(ms: number) {
  for (const f of misses.values()) { f.last -= ms; f.until -= ms; }
}
/**
 * Counts a guess BEFORE it is checked, so many guesses sent at the same moment cannot all slip past the lock while
 * the (slow) password check runs. A right answer then calls clearMisses or forgive.
 */
export function countTry(key: string, threshold = 5) {
  assertNotLocked(key);
  recordMiss(key, threshold);
}
/** Takes back one counted try that turned out to be right. */
export function forgive(key: string, threshold = 5) {
  const f = misses.get(key);
  if (!f) return;
  if (--f.n <= 0) misses.delete(key);
  else if (f.n < threshold) f.until = 0;
}
export const clearMisses = (key: string) => misses.delete(key);

// ---- First-run setup code: creating the first parent needs a code only the server owner can read.
const codeFile = path.join(dataDir, 'setup-code.txt');
let setupCode: string | null = null;
export function ensureSetupCode() {
  if (get('SELECT 1 FROM members LIMIT 1')) {
    fs.rmSync(codeFile, { force: true });
    return;
  }
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const pick = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join('');
  setupCode = `${pick()}-${pick()}`;
  fs.writeFileSync(codeFile, setupCode + '\n', { mode: 0o600 });
  console.log(`\n  First-run setup code: ${setupCode}   (also saved to data/setup-code.txt)\n`);
}
export function checkSetupCode(code: string): boolean {
  const norm = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !!setupCode && norm === setupCode.replace('-', '');
}
export function clearSetupCode() {
  setupCode = null;
  fs.rmSync(codeFile, { force: true });
}
