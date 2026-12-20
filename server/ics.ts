// Read-only calendar feed that Apple / Google Calendar can subscribe to over the tailnet.
import { all, get, getMeta } from './db.ts';
import { addDays, getZone } from './time.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/([,;])/g, '\\$1');
const d = (date: string) => date.replaceAll('-', '');
const dt = (date: string, time: string) => `${d(date)}T${time.replace(':', '')}00`;
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
function fold(line: string): string {
  const out: string[] = [];
  while (line.length > 73) {
    out.push(line.slice(0, 73));
    line = ' ' + line.slice(73);
  }
  return [...out, line].join('\r\n');
}

/** Returns null for an unknown token. With everyone=false, only events for that member (or for nobody in particular). */
export function feed(token: string, everyone: boolean): string | null {
  const m = get<any>('SELECT id, name FROM members WHERE ics_token=? AND archived=0', token);
  if (!m) return null;
  const tz = getZone();
  const rows = all<any>(
    `SELECT e.* FROM events e WHERE COALESCE(e.until, e.end_date, e.date) >= ? OR (e.freq IS NOT NULL AND e.until IS NULL)`,
    addDays(new Date().toISOString().slice(0, 10), -90),
  ).filter((e) => {
    if (everyone) return true;
    const who = all<any>('SELECT member_id FROM event_members WHERE event_id=?', e.id).map((r) => r.member_id);
    return who.length === 0 || who.includes(m.id);
  });
  const L: string[] = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Huddlenest//EN', 'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${esc(everyone ? (getMeta('family.name') ?? 'Family') : `${m.name} · ${getMeta('family.name') ?? 'Family'}`)}`,
    `X-WR-TIMEZONE:${tz}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of rows) {
    const stamp = (e.updated_at as string).replace(/[-: ]/g, '').replace(/(\d{8})(\d{6})/, '$1T$2Z');
    // '@family-hub' (the app's first name) stays: a new UID would look like a new event to subscribed calendars.
    L.push('BEGIN:VEVENT', `UID:event-${e.id}@family-hub`, `DTSTAMP:${stamp}`, `SUMMARY:${esc(e.title)}`);
    if (e.all_day) {
      L.push(`DTSTART;VALUE=DATE:${d(e.date)}`, `DTEND;VALUE=DATE:${d(addDays(e.end_date ?? e.date, 1))}`);
    } else {
      L.push(`DTSTART;TZID=${tz}:${dt(e.date, e.start_time)}`);
      if (e.end_time) L.push(`DTEND;TZID=${tz}:${dt(e.end_date ?? e.date, e.end_time)}`);
    }
    if (e.freq) {
      let r = `RRULE:FREQ=${e.freq.toUpperCase()}`;
      if (e.interval > 1) r += `;INTERVAL=${e.interval}`;
      if (e.freq === 'weekly' && e.byday) r += `;BYDAY=${e.byday.split(',').map((n: string) => BYDAY[+n]).join(',')}`;
      if (e.until) r += `;UNTIL=${e.all_day ? d(e.until) : `${d(e.until)}T235959`}`;
      L.push(r);
      for (const s of all<any>('SELECT date FROM event_skips WHERE event_id=?', e.id)) {
        L.push(e.all_day ? `EXDATE;VALUE=DATE:${d(s.date)}` : `EXDATE;TZID=${tz}:${dt(s.date, e.start_time)}`);
      }
    }
    if (e.location) L.push(`LOCATION:${esc(e.location)}`);
    if (e.notes) L.push(`DESCRIPTION:${esc(e.notes)}`);
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
