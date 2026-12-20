import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, run, tx } from './db.ts';
import { requireAuth, requireParent } from './auth.ts';
import { DateStr, type Env, TimeStr, body, emit, fail, idParam } from './http.ts';
import { occurrences } from './recur.ts';
import { addDays, diffDays } from './time.ts';

export const calendar = new Hono<Env>();
calendar.use('*', requireAuth);

export const EventIn = z.object({
  title: z.string().trim().min(1).max(120),
  notes: z.string().max(2000).default(''),
  location: z.string().trim().max(200).default(''),
  allDay: z.boolean().default(false),
  date: DateStr,
  endDate: DateStr.nullable().default(null),
  startTime: TimeStr.nullable().default(null),
  endTime: TimeStr.nullable().default(null),
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']).nullable().default(null),
  interval: z.number().int().min(1).max(52).default(1),
  byday: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  until: DateStr.nullable().default(null),
  memberIds: z.array(z.number().int()).max(30).default([]),
  driverId: z.number().int().nullable().default(null),
}).superRefine((e, ctx) => {
  if (!e.allDay && !e.startTime) ctx.addIssue({ code: 'custom', message: 'Pick a start time, or make it all-day' });
  if (e.endDate && e.endDate < e.date) ctx.addIssue({ code: 'custom', message: 'The end date is before the start' });
  if (e.endDate && diffDays(e.endDate, e.date) > 60) ctx.addIssue({ code: 'custom', message: 'An event can span 60 days at most' });
  if (e.until && e.until < e.date) ctx.addIssue({ code: 'custom', message: 'The repeat ends before it starts' });
  if (!e.endDate && e.startTime && e.endTime && e.endTime < e.startTime)
    ctx.addIssue({ code: 'custom', message: 'The end time is before the start' });
});
export type EventInput = z.infer<typeof EventIn>;

export function insertEvent(e: EventInput, createdBy: number | null, emailId: number | null = null): number {
  return tx(() => {
    const id = run(
      `INSERT INTO events(title,notes,location,all_day,date,end_date,start_time,end_time,freq,interval,byday,until,driver_id,created_by,email_id)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      e.title, e.notes, e.location, e.allDay ? 1 : 0, e.date, e.endDate && e.endDate > e.date ? e.endDate : null,
      e.allDay ? null : e.startTime, e.allDay ? null : e.endTime,
      e.freq, e.interval, e.freq === 'weekly' && e.byday.length ? [...new Set(e.byday)].sort().join(',') : null,
      e.freq ? e.until : null, e.driverId, createdBy, emailId);
    setMembers(id, e.memberIds);
    return id;
  });
}
function setMembers(eventId: number, ids: number[]) {
  run('DELETE FROM event_members WHERE event_id=?', eventId);
  for (const m of new Set(ids)) {
    if (get('SELECT 1 FROM members WHERE id=? AND archived=0', m))
      run('INSERT INTO event_members(event_id,member_id) VALUES(?,?)', eventId, m);
  }
}

export interface Occurrence { row: any; occDate: string; occEndDate: string | null; memberIds: number[] }
/** Every occurrence overlapping [from, to], sorted for display. */
export function expand(from: string, to: string): Occurrence[] {
  const rows = all<any>(
    `SELECT * FROM events WHERE date <= ? AND
       ((freq IS NOT NULL AND (until IS NULL OR until >= ?)) OR COALESCE(end_date, date) >= ?)`,
    to, addDays(from, -60), from);
  const members = new Map<number, number[]>();
  for (const r of all<any>('SELECT event_id, member_id FROM event_members')) {
    members.set(r.event_id, [...(members.get(r.event_id) ?? []), r.member_id]);
  }
  const skips = new Map<number, Set<string>>();
  for (const r of all<any>('SELECT event_id, date FROM event_skips')) {
    if (!skips.has(r.event_id)) skips.set(r.event_id, new Set());
    skips.get(r.event_id)!.add(r.date);
  }
  const out: Occurrence[] = [];
  for (const row of rows) {
    const span = row.end_date ? diffDays(row.end_date, row.date) : 0;
    for (const d of occurrences(row, from, to, skips.get(row.id))) {
      out.push({ row, occDate: d, occEndDate: span ? addDays(d, span) : null, memberIds: members.get(row.id) ?? [] });
    }
  }
  const key = (o: Occurrence) => `${o.occDate} ${o.row.all_day ? '00:00' : o.row.start_time} ${o.row.title}`;
  return out.sort((a, b) => key(a).localeCompare(key(b)));
}
const toJson = (o: Occurrence) => ({
  id: o.row.id, title: o.row.title, notes: o.row.notes, location: o.row.location, allDay: !!o.row.all_day,
  date: o.row.date, endDate: o.row.end_date, startTime: o.row.start_time, endTime: o.row.end_time,
  freq: o.row.freq, interval: o.row.interval, byday: o.row.byday ? o.row.byday.split(',').map(Number) : [],
  until: o.row.until, driverId: o.row.driver_id, memberIds: o.memberIds, fromEmail: o.row.email_id != null,
  occDate: o.occDate, occEndDate: o.occEndDate,
});

calendar.get('/events', (c) => {
  const q = z.object({ from: DateStr, to: DateStr }).parse(c.req.query());
  if (diffDays(q.to, q.from) > 400 || q.to < q.from) fail(400, 'Bad date range');
  return c.json(expand(q.from, q.to).map(toJson));
});

calendar.post('/events', requireParent, async (c) => {
  const e = await body(c, EventIn);
  const id = insertEvent(e, c.get('member').id);
  emit('events');
  return c.json({ id });
});

// scope 'all' rewrites the series; scope 'one' detaches a single day into its own event.
calendar.patch('/events/:id', requireParent, async (c) => {
  const id = idParam(c);
  const b = await body(c, z.object({ scope: z.enum(['all', 'one']).default('all'), occDate: DateStr.optional(), event: EventIn }));
  const row = get<any>('SELECT * FROM events WHERE id=?', id) ?? fail(404, 'That event is gone');
  const e = b.event;
  tx(() => {
    if (b.scope === 'one' && row.freq) {
      if (!b.occDate) fail(400, 'Which day?');
      run('INSERT OR IGNORE INTO event_skips(event_id,date) VALUES(?,?)', id, b.occDate!);
      insertEvent({ ...e, freq: null, until: null, byday: [] }, c.get('member').id, row.email_id);
    } else {
      run(
        `UPDATE events SET title=?,notes=?,location=?,all_day=?,date=?,end_date=?,start_time=?,end_time=?,
           freq=?,interval=?,byday=?,until=?,driver_id=?,updated_at=datetime('now') WHERE id=?`,
        e.title, e.notes, e.location, e.allDay ? 1 : 0, e.date, e.endDate && e.endDate > e.date ? e.endDate : null,
        e.allDay ? null : e.startTime, e.allDay ? null : e.endTime,
        e.freq, e.interval, e.freq === 'weekly' && e.byday.length ? [...new Set(e.byday)].sort().join(',') : null,
        e.freq ? e.until : null, e.driverId, id);
      setMembers(id, e.memberIds);
      if (e.date !== row.date || e.freq !== row.freq) run('DELETE FROM event_skips WHERE event_id=?', id);
    }
  });
  emit('events');
  return c.json({ ok: true });
});

calendar.delete('/events/:id', requireParent, (c) => {
  const id = idParam(c);
  const q = z.object({ scope: z.enum(['all', 'one', 'future']).default('all'), date: DateStr.optional() }).parse(c.req.query());
  const row = get<any>('SELECT * FROM events WHERE id=?', id) ?? fail(404, 'That event is gone');
  if (q.scope === 'all' || !row.freq) run('DELETE FROM events WHERE id=?', id);
  else if (!q.date) fail(400, 'Which day?');
  else if (q.scope === 'one') run('INSERT OR IGNORE INTO event_skips(event_id,date) VALUES(?,?)', id, q.date);
  else if (q.date <= row.date) run('DELETE FROM events WHERE id=?', id);
  else run('UPDATE events SET until=? WHERE id=?', addDays(q.date, -1), id);
  emit('events');
  return c.json({ ok: true });
});
