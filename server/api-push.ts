import { Hono } from 'hono';
import { z } from 'zod';
import { get, run } from './db.ts';
import { requireAuth } from './auth.ts';
import { type Env, body, fail } from './http.ts';
import { isPushEndpoint, notify, prefsOf, vapidKeys } from './push.ts';

export const pushApi = new Hono<Env>();
pushApi.use('*', requireAuth);

pushApi.get('/push', (c) => {
  const me = c.get('member');
  return c.json({
    publicKey: vapidKeys().publicKey,
    prefs: prefsOf(me.id),
    devices: get<{ n: number }>('SELECT COUNT(*) AS n FROM push_subs WHERE member_id=?', me.id)!.n,
  });
});

pushApi.post('/push/subscribe', async (c) => {
  const b = await body(c, z.object({
    endpoint: z.string().max(1000),
    keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
  }));
  if (!isPushEndpoint(b.endpoint)) fail(400, 'That is not a push service this app can use');
  // One row per browser; signing in as someone else on the same browser moves it to them.
  run(
    `INSERT INTO push_subs(member_id,device_id,endpoint,p256dh,auth) VALUES(?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET member_id=excluded.member_id, device_id=excluded.device_id,
       p256dh=excluded.p256dh, auth=excluded.auth, fails=0`,
    c.get('member').id, c.get('deviceId'), b.endpoint, b.keys.p256dh, b.keys.auth);
  return c.json({ ok: true });
});

pushApi.post('/push/unsubscribe', async (c) => {
  const b = await body(c, z.object({ endpoint: z.string().max(1000) }));
  run('DELETE FROM push_subs WHERE endpoint=? AND member_id=?', b.endpoint, c.get('member').id);
  return c.json({ ok: true });
});

pushApi.put('/push/prefs', async (c) => {
  const b = await body(c, z.object({
    events: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]),
    messages: z.boolean(), mentions: z.boolean().default(true), rewards: z.boolean(), inbox: z.boolean(), chores: z.boolean(),
  }));
  run('INSERT INTO push_prefs(member_id,data) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET data=excluded.data',
    c.get('member').id, JSON.stringify(b));
  return c.json({ ok: true });
});

pushApi.post('/push/test', async (c) =>
  c.json({ sent: await notify([c.get('member').id], 'test', { title: 'Huddlenest', body: 'Notifications are working 🎉', url: '/', tag: 'test' }) }));
