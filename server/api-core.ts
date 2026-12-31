import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { all, get, getMeta, run, setMeta, tx } from './db.ts';
import {
  checkSetupCode, clearMisses, clearSetupCode, countTry, currentDeviceId, endSession, forgive, isParent,
  pairDevice, requireAuth, requireParent, sessionMember, startSession,
} from './auth.ts';
import { COLORS, Emoji, type Env, body, emit, fail, idParam, subscribe } from './http.ts';
import { hashSecret, newToken, verifySecret } from './secrets.ts';
import { getZone, setZone } from './time.ts';
import { assistantName, isAssistantName, people, parseAliases } from './names.ts';
import { parseSchool, schoolJson } from './school.ts';

export const core = new Hono<Env>();

const Name = z.string().trim().min(1).max(30);
const Color = z.enum(COLORS);
function checkSecret(role: string, secret: string) {
  if (role === 'kid') {
    if (!/^\d{4,8}$/.test(secret)) fail(400, 'A kid PIN is 4 to 8 digits');
  } else if (secret.length < 8 || secret.length > 200) fail(400, 'A parent password needs at least 8 characters');
}
/** Other names (real names on tickets) go to parents only; kids and the kitchen display never receive them. */
const publicMembers = (parent = false) =>
  all<any>('SELECT id, name, role, color, emoji, aliases, school FROM members WHERE archived=0 ORDER BY role DESC, id')
    .map(({ aliases, school, ...m }) => (parent
      ? { ...m, aliases: parseAliases(aliases ?? ''), ...(m.role === 'kid' ? { school: parseSchool(school) } : {}) }
      : m));
const IP_TRIES = 25; // misses from one address, whoever they were for
const clientIp = (c: any) => c.env?.incoming?.socket?.remoteAddress ?? 'unknown';

core.get('/bootstrap', (c) => {
  const needsSetup = !get('SELECT 1 FROM members LIMIT 1');
  const me = sessionMember(c);
  const paired = currentDeviceId(c) !== null;
  return c.json({
    needsSetup,
    paired,
    familyName: paired || me ? (getMeta('family.name') ?? 'Huddlenest') : null,
    members: paired || me ? publicMembers(me?.role === 'parent') : [],
    me: me ? { id: me.id, name: me.name, role: me.role, color: me.color, emoji: me.emoji } : null,
    timezone: getZone(),
    kioskTick: getMeta('kiosk.tick') !== '0',
    assistantName: me ? assistantName() : '', // the menu's name for Ask
  });
});

core.post('/setup', async (c) => {
  if (get('SELECT 1 FROM members LIMIT 1')) fail(409, 'Huddlenest is already set up');
  const b = await body(c, z.object({
    code: z.string().max(40), familyName: z.string().trim().min(1).max(40),
    name: Name, password: z.string(), color: Color, emoji: Emoji,
    timezone: z.string().max(60).optional(),
  }));
  countTry('setup');
  if (!checkSetupCode(b.code)) fail(403, 'That setup code is not right. It is printed in the server log and saved in data/setup-code.txt.');
  clearMisses('setup');
  checkSecret('parent', b.password);
  if (b.timezone) {
    try { setZone(b.timezone); setMeta('timezone', b.timezone); } catch { /* keep default */ }
  }
  const hash = await hashSecret(b.password);
  const id = tx(() => {
    const id = run('INSERT INTO members(name,role,color,emoji,secret_hash,ics_token) VALUES(?,?,?,?,?,?)',
      b.name, 'parent', b.color, b.emoji, hash, newToken(24));
    setMeta('family.name', b.familyName);
    run(`INSERT INTO lists(title,emoji,position) VALUES('Groceries','🛒',0),('To-do','✅',1)`);
    return id;
  });
  clearSetupCode();
  startSession(c, id, pairDevice(c, id));
  return c.json({ ok: true });
});

core.post('/login', async (c) => {
  const b = await body(c, z.object({
    memberId: z.number().int().optional(), name: z.string().max(30).optional(), secret: z.string().max(200),
  }));
  const ipKey = `ip:${clientIp(c)}`;
  countTry(ipKey, IP_TRIES); // counted before checking, see countTry
  let deviceId = currentDeviceId(c);
  const m = b.memberId != null
    ? (deviceId ? get<any>('SELECT * FROM members WHERE id=? AND archived=0', b.memberId) : undefined)
    : get<any>('SELECT * FROM members WHERE name=? AND archived=0', (b.name ?? '').trim());
  // A browser that no parent has signed in on can only be used by a parent.
  const allowed = m && (deviceId || m.role === 'parent');
  // On a paired device the lock is per person. A browser nobody has paired is counted by the name it typed, real
  // or not: it cannot find out who is in the family from which names lock, and it cannot lock a parent out of
  // the family's own devices.
  const lockKey = deviceId ? (m ? `m:${m.id}` : null) : `name:${(b.name ?? '').trim().toLowerCase()}`;
  if (lockKey) countTry(lockKey);
  const ok = allowed
    ? await verifySecret(b.secret, m.secret_hash)
    : (await hashSecret(b.secret), false); // spend the same time either way
  if (!ok) fail(401, m?.role === 'kid' && deviceId ? 'That PIN is not right' : 'That name or password is not right');
  forgive(ipKey, IP_TRIES);
  if (lockKey) clearMisses(lockKey);
  if (!deviceId && m.role === 'parent') deviceId = pairDevice(c, m.id);
  endSession(c);
  startSession(c, m.id, deviceId);
  return c.json({ ok: true });
});

core.post('/logout', (c) => {
  endSession(c);
  return c.json({ ok: true });
});

// ---------- everything below needs a signed-in member ----------
core.use('*', requireAuth);

core.get('/stream', (c) =>
  streamSSE(c, async (stream) => {
    const pending = new Set<string>();
    let wake: (() => void) | null = null;
    const off = subscribe((t) => { pending.add(t); wake?.(); });
    stream.onAbort(() => { off(); wake?.(); });
    await stream.writeSSE({ event: 'hello', data: '1' });
    while (!stream.aborted) {
      if (pending.size === 0) {
        await new Promise<void>((r) => { wake = r; setTimeout(r, 25_000); });
        wake = null;
      }
      if (stream.aborted) break;
      if (pending.size) {
        const topics = [...pending];
        pending.clear();
        await stream.writeSSE({ event: 'change', data: topics.join(',') });
      } else await stream.writeSSE({ event: 'ping', data: '1' });
    }
  }),
);

core.get('/members', (c) => c.json(publicMembers(isParent(c))));

core.post('/members', requireParent, async (c) => {
  const b = await body(c, z.object({
    name: Name, role: z.enum(['parent', 'kid']), color: Color, emoji: Emoji, secret: z.string(),
  }));
  checkSecret(b.role, b.secret);
  if (get('SELECT 1 FROM members WHERE name=?', b.name)) fail(409, 'Someone already has that name');
  if (isAssistantName(b.name)) fail(409, `${assistantName()} is already the assistant’s name`);
  const id = run('INSERT INTO members(name,role,color,emoji,secret_hash,ics_token) VALUES(?,?,?,?,?,?)',
    b.name, b.role, b.color, b.emoji, await hashSecret(b.secret), newToken(24));
  emit('members');
  return c.json({ id });
});

core.patch('/members/:id', async (c) => {
  const id = idParam(c);
  const me = c.get('member');
  const b = await body(c, z.object({
    name: Name.optional(), color: Color.optional(), emoji: Emoji.optional(),
    aliases: z.array(z.string().max(40)).max(10).optional(),
    school: z.object({
      grade: z.string().max(40), cls: z.string().max(40),
      teachers: z.array(z.string().max(60)).max(12), groups: z.array(z.string().max(60)).max(12),
    }).optional(),
  }));
  if (!isParent(c) && (id !== me.id || b.name !== undefined || b.aliases !== undefined || b.school !== undefined)) fail(403, 'Only a parent can do that');
  const m = get<any>('SELECT * FROM members WHERE id=? AND archived=0', id) ?? fail(404, 'No such member');
  if (b.name && get('SELECT 1 FROM members WHERE name=? AND id<>?', b.name, id)) fail(409, 'Someone already has that name');
  if (b.name && isAssistantName(b.name)) fail(409, `${assistantName()} is already the assistant’s name`);
  let aliases: string = m.aliases ?? '';
  if (b.aliases) {
    const list = parseAliases(b.aliases.join(','));
    // A name can only point at one person, or "who's going" and the assistant could pick the wrong one.
    const own = (b.name ?? m.name).toLowerCase();
    for (const a of list) {
      const clash = people().find((p) => p.id !== id && [p.name, ...p.aliases].some((x) => x.toLowerCase() === a.toLowerCase()));
      if (clash) fail(409, `${a} is already a name for ${clash.name}`);
      if (isAssistantName(a)) fail(409, `${a} is already the assistant’s name`);
    }
    aliases = list.filter((a) => a.toLowerCase() !== own).join(', ');
  }
  const school = b.school && m.role === 'kid' ? schoolJson(b.school) : (m.school ?? '');
  run('UPDATE members SET name=?, color=?, emoji=?, aliases=?, school=? WHERE id=?', b.name ?? m.name, b.color ?? m.color, b.emoji ?? m.emoji, aliases, school, id);
  emit('members');
  return c.json({ ok: true });
});

core.post('/members/:id/secret', async (c) => {
  const id = idParam(c);
  const me = c.get('member');
  const b = await body(c, z.object({ secret: z.string(), current: z.string().max(200).optional() }));
  const m = get<any>('SELECT * FROM members WHERE id=? AND archived=0', id) ?? fail(404, 'No such member');
  if (id === me.id) {
    countTry(`m:${id}`);
    if (!(await verifySecret(b.current ?? '', m.secret_hash))) fail(403, 'Your current password is not right');
    clearMisses(`m:${id}`);
  } else if (!isParent(c)) fail(403, 'Only a parent can do that');
  checkSecret(m.role, b.secret);
  run('UPDATE members SET secret_hash=? WHERE id=?', await hashSecret(b.secret), id);
  run('DELETE FROM sessions WHERE member_id=? AND id<>?', id, c.get('sessionId'));
  return c.json({ ok: true });
});

core.delete('/members/:id', requireParent, (c) => {
  const id = idParam(c);
  if (id === c.get('member').id) fail(400, 'You cannot remove yourself');
  run('UPDATE members SET archived=1, name=name || ? WHERE id=?', ` (removed ${Date.now().toString(36)})`, id);
  run('DELETE FROM sessions WHERE member_id=?', id);
  run('DELETE FROM push_subs WHERE member_id=?', id); // and no more notifications on their phone
  emit('members', 'events', 'chores', 'stars');
  return c.json({ ok: true });
});

core.get('/settings', (c) =>
  c.json({ familyName: getMeta('family.name') ?? 'Huddlenest', timezone: getZone(), kioskTick: getMeta('kiosk.tick') !== '0' }));
core.put('/settings/kiosk', requireParent, async (c) => {
  const b = await body(c, z.object({ kioskTick: z.boolean() }));
  setMeta('kiosk.tick', b.kioskTick ? '1' : '0');
  emit('settings');
  return c.json({ ok: true });
});
// Where devices can reach this server; shown (with QR codes) under Settings → Connect a device.
const Url = z.string().trim().max(200).refine((u) => u === '' || /^https?:\/\/[^\s/]+\/?$/.test(u), 'Use an address like http://192.168.1.20:3001');
const serverInfo = () => ({
  lanUrl: (getMeta('server.lan_url') ?? process.env.LAN_URL ?? '').replace(/\/$/, ''),
  httpsUrl: (getMeta('server.https_url') ?? process.env.HTTPS_URL ?? '').replace(/\/$/, ''),
});
core.get('/server-info', requireParent, (c) => c.json(serverInfo()));
core.put('/server-info', requireParent, async (c) => {
  const b = await body(c, z.object({ lanUrl: Url, httpsUrl: Url }));
  setMeta('server.lan_url', b.lanUrl);
  setMeta('server.https_url', b.httpsUrl);
  return c.json(serverInfo());
});
// Turns this browser into the shared kitchen display: the person is signed out and a restricted session starts.
// Anyone in the family may, kids too. What the display can do is the same whoever started it (KIOSK_MAY in auth.ts).
core.post('/kiosk/start', (c) => {
  const me = c.get('member');
  const deviceId = c.get('deviceId');
  endSession(c);
  startSession(c, me.id, deviceId, true);
  return c.json({ ok: true });
});
core.put('/settings', requireParent, async (c) => {
  const b = await body(c, z.object({ familyName: z.string().trim().min(1).max(40), timezone: z.string().max(60) }));
  try { setZone(b.timezone); } catch { fail(400, 'Unknown time zone'); }
  setMeta('family.name', b.familyName);
  setMeta('timezone', b.timezone);
  emit('settings');
  return c.json({ ok: true });
});

core.get('/devices', requireParent, (c) =>
  c.json(all(
    `SELECT d.id, d.label, d.created_at AS createdAt, d.last_seen AS lastSeen, d.id = ? AS current,
       (SELECT group_concat(DISTINCT CASE WHEN s.kiosk THEN 'Kitchen display' ELSE m.name END) FROM sessions s JOIN members m ON m.id=s.member_id
        WHERE s.device_id=d.id AND s.expires_at > datetime('now')) AS signedIn
     FROM devices d ORDER BY d.last_seen DESC`, c.get('deviceId'))),
);
core.delete('/devices/:id', requireParent, (c) => {
  run('DELETE FROM devices WHERE id=?', idParam(c)); // sessions on it cascade
  return c.json({ ok: true });
});

core.get('/me/feed', (c) => {
  const t = get<{ ics_token: string }>('SELECT ics_token FROM members WHERE id=?', c.get('member').id)!;
  return c.json({ path: `/ics/${t.ics_token}.ics`, familyPath: `/ics/${t.ics_token}.ics?all=1` });
});
core.post('/me/feed/rotate', (c) => {
  run('UPDATE members SET ics_token=? WHERE id=?', newToken(24), c.get('member').id);
  return c.json({ ok: true });
});
