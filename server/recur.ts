import { addDays, diffDays, mondayOf, weekday } from './time.ts';

export interface Recurring {
  date: string;
  end_date?: string | null;
  freq?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
  interval?: number | null;
  byday?: string | null; // "0,2,4" with 0 = Monday
  until?: string | null;
}

/** Does the series have an occurrence starting on day d? */
export function occursOn(ev: Recurring, d: string): boolean {
  if (d < ev.date) return false;
  if (!ev.freq) return d === ev.date;
  if (ev.until && d > ev.until) return false;
  const n = Math.max(1, ev.interval || 1);
  switch (ev.freq) {
    case 'daily':
      return diffDays(d, ev.date) % n === 0;
    case 'weekly': {
      const days = ev.byday ? ev.byday.split(',').map(Number) : [weekday(ev.date)];
      if (!days.includes(weekday(d))) return false;
      return (diffDays(mondayOf(d), mondayOf(ev.date)) / 7) % n === 0;
    }
    case 'monthly': {
      if (d.slice(8) !== ev.date.slice(8)) return false;
      const months = (+d.slice(0, 4) - +ev.date.slice(0, 4)) * 12 + (+d.slice(5, 7) - +ev.date.slice(5, 7));
      return months % n === 0;
    }
    case 'yearly':
      return d.slice(5) === ev.date.slice(5) && (+d.slice(0, 4) - +ev.date.slice(0, 4)) % n === 0;
  }
}

/** Start dates of every occurrence that overlaps [from, to], minus skipped dates. */
export function occurrences(ev: Recurring, from: string, to: string, skips?: Set<string>): string[] {
  const span = ev.end_date && ev.end_date > ev.date ? diffDays(ev.end_date, ev.date) : 0;
  const out: string[] = [];
  let d = addDays(from, -span);
  if (d < ev.date) d = ev.date;
  for (; d <= to; d = addDays(d, 1)) {
    if (occursOn(ev, d) && !skips?.has(d)) out.push(d);
  }
  return out;
}
