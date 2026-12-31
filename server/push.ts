// Web Push. Payloads are encrypted end to end (RFC 8291): Apple's and Google's relay services
// deliver them but cannot read them.
import * as webpush from 'web-push';
import { all, get, getMeta, run, setMeta } from './db.ts';
import { expand } from './api-calendar.ts';
import { decrypt, encrypt } from './secrets.ts';
import { addDays, diffDays, nowLocal, weekday } from './time.ts';

export interface Prefs { events: number; messages: boolean; mentions: boolean; rewards: boolean; inbox: boolean; chores: boolean }
export const DEFAULT_PREFS: Prefs = { events: 30, messages: true, mentions: true, rewards: true, inbox: true, chores: true };
export interface Payload { title: string; body?: string; url?: string; tag?: string }

// The server will POST to whatever endpoint a browser hands it, so only real push services are accepted.
const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && (u.port === '' || u.port === '443') && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

let vapid: { publicKey: string; privateKey: string } | undefined;
export function vapidKeys() {
  if (vapid) return vapid;
  const pub = getMeta('push.public');
  const priv = getMeta('push.private');
  if (pub && priv) return (vapid = { publicKey: pub, privateKey: decrypt(priv) });
  vapid = webpush.generateVAPIDKeys();
  setMeta('push.public', vapid.publicKey);
  setMeta('push.private', encrypt(vapid.privateKey));
  return vapid;
}
// Push services require a contact in the signed header; a placeholder keeps the family's address private.
const subject = () => process.env.VAPID_SUBJECT || 'mailto:huddlenest@example.com';

export function prefsOf(memberId: number): Prefs {
  const row = get<{ data: string }>('SELECT data FROM push_prefs WHERE member_id=?', memberId);
  try {
    return { ...DEFAULT_PREFS, ...(row ? JSON.parse(row.data) : {}) };
  } catch {
    return DEFAULT_PREFS;
  }
}
export const parentIds = () => all<{ id: number }>(`SELECT id FROM members WHERE role='parent' AND archived=0`).map((m) => m.id);

/** Test hook: replaced in tests so nothing is sent over the network. */
export const transport = {
  send: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, body: string) =>
    webpush.sendNotification(sub, body, { vapidDetails: { subject: subject(), ...vapidKeys() }, TTL: 6 * 3600 }),
};

/** Sends to every subscribed device of the given members who have this kind switched on. Never throws. */
export async function notify(memberIds: number[], kind: keyof Prefs | 'test', payload: Payload): Promise<number> {
  let sent = 0;
  for (const memberId of new Set(memberIds)) {
    if (kind !== 'test' && !prefsOf(memberId)[kind]) continue;
    for (const s of all<any>('SELECT * FROM push_subs WHERE member_id=?', memberId)) {
      try {
        await transport.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
        if (s.fails) run('UPDATE push_subs SET fails=0 WHERE id=?', s.id);
        sent++;
      } catch (e: any) {
        // 404/410: the browser dropped the subscription. Otherwise give it a few chances.
        if (e?.statusCode === 404 || e?.statusCode === 410 || s.fails >= 8) run('DELETE FROM push_subs WHERE id=?', s.id);
        else run('UPDATE push_subs SET fails=fails+1 WHERE id=?', s.id);
      }
    }
  }
  return sent;
}

const clock = (t: string) => {
  const h = +t.slice(0, 2);
  return `${h % 12 || 12}${t.slice(3) === '00' ? '' : ':' + t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
};
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3);

/** Runs every minute: event reminders ahead of start time, and one evening nudge for unfinished chores. */
export async function sendReminders(at = new Date()): Promise<number> {
  if (!get('SELECT 1 FROM push_subs LIMIT 1')) return 0;
  const { date, time } = nowLocal(at);
  const now = mins(time);
  let sent = 0;

  for (const o of expand(date, addDays(date, 1))) {
    if (o.row.all_day || !o.row.start_time) continue;
    const until = diffDays(o.occDate, date) * 1440 + mins(o.row.start_time) - now;
    if (until <= 0 || until > 60) continue;
    const who = new Set<number>(o.memberIds);
    if (o.row.driver_id) who.add(o.row.driver_id);
    const targets = who.size ? [...who] : parentIds();
    const driver = o.row.driver_id ? get<any>('SELECT name FROM members WHERE id=?', o.row.driver_id)?.name : null;
    for (const id of targets) {
      const lead = prefsOf(id).events;
      if (!lead || until > lead) continue;
      if (!markSent(`ev:${o.row.id}:${o.occDate}:${id}`)) continue;
      sent += await notify([id], 'events', {
        title: `${o.row.title} at ${clock(o.row.start_time)}`,
        body: [`In ${until} min`, o.row.location, driver && `${driver} is driving`].filter(Boolean).join(' · '),
        url: '/#/today', tag: `ev-${o.row.id}`,
      });
    }
  }

  if (time >= '17:00' && time < '20:00') {
    const kids = all<{ id: number }>(`SELECT id FROM members WHERE role='kid' AND archived=0`);
    for (const k of kids) {
      const left = all<any>(
        `SELECT c.days FROM chores c JOIN chore_members cm ON cm.chore_id=c.id AND cm.member_id=?
         WHERE c.archived=0 AND (c.freq='daily' OR (c.freq='once' AND c.due_on<=?))
           AND NOT EXISTS (SELECT 1 FROM completions x WHERE x.chore_id=c.id AND x.member_id=? AND x.period=CASE c.freq WHEN 'once' THEN 'once' ELSE ? END)`, k.id, date, k.id, date,
      ).filter((c) => !c.days || c.days.split(',').map(Number).includes(weekday(date))).length;
      if (!left || !markSent(`ch:${date}:${k.id}`)) continue;
      sent += await notify([k.id], 'chores', {
        title: left === 1 ? '1 chore left today' : `${left} chores left today`,
        body: 'Finish them to keep your streak going ⭐', url: '/#/stars', tag: 'chores',
      });
    }
  }
  run(`DELETE FROM push_sent WHERE at < datetime('now','-7 days')`);
  return sent;
}
/** True the first time a key is seen, so each reminder goes out once. */
function markSent(key: string): boolean {
  if (get('SELECT 1 FROM push_sent WHERE key=?', key)) return false;
  run('INSERT INTO push_sent(key) VALUES(?)', key);
  return true;
}
