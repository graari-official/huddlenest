import { createContext, useContext } from 'react';

/** aliases: other names the person goes by (real names on tickets); sent to parents only. */
/** A child's school details, used to tell which school emails are for them. Parents only. */
export interface School { grade: string; cls: string; teachers: string[]; groups: string[] }
export interface Member { id: number; name: string; role: 'parent' | 'kid' | 'kiosk'; color: string; emoji: string; aliases?: string[]; school?: School }

/** Everyone named in the text by their app name or another name, whole words only (same rule as the server). */
export function membersNamedIn(text: string, members: Member[]): number[] {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hit = (n: string) => new RegExp(String.raw`(^|[^\p{L}\p{N}])` + esc(n) + String.raw`($|[^\p{L}\p{N}])`, 'iu').test(text);
  return members.filter((m) => m.role !== 'kiosk' && [m.name, ...(m.aliases ?? [])].some(hit)).map((m) => m.id);
}
export interface Occ {
  id: number; title: string; notes: string; location: string; allDay: boolean;
  date: string; endDate: string | null; startTime: string | null; endTime: string | null;
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly' | null; interval: number; byday: number[]; until: string | null;
  driverId: number | null; memberIds: number[]; fromEmail: boolean; occDate: string; occEndDate: string | null;
}
export type EventDraft = Omit<Occ, 'id' | 'fromEmail' | 'occDate' | 'occEndDate'>;

export const COLORS: Record<string, string> = {
  tomato: '#E5484D', orange: '#F2711C', amber: '#D99A00', green: '#2FA36B',
  teal: '#0FA3A3', blue: '#3E7BE0', violet: '#8B5BD6', pink: '#DB4E9E',
};
export const colorOf = (m?: Member | null) => COLORS[m?.color ?? ''] ?? 'var(--accent)';

// ---- Dates are 'YYYY-MM-DD' strings; weekday 0 = Monday (matches the server) ----
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((ms(a) - ms(b)) / 86400000);
export const weekday = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7;
export const mondayOf = (d: string) => addDays(d, -weekday(d));
export const sundayOf = (d: string) => addDays(d, -((weekday(d) + 1) % 7));
export const monthStart = (d: string) => d.slice(0, 8) + '01';
export function addMonths(d: string, n: number) {
  const dt = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1));
  return dt.toISOString().slice(0, 10);
}
export function nowIn(tz: string): { date: string; time: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}`, hour: +g('hour') };
}
export const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { ...o, timeZone: 'UTC' }).format(new Date(ms(d)));
export const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function fmtTime(t: string | null) {
  if (!t) return '';
  const h = +t.slice(0, 2), m = t.slice(3);
  return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'AM' : 'PM'}`;
}
export function timeRange(o: { allDay: boolean; startTime: string | null; endTime: string | null }) {
  if (o.allDay) return 'All day';
  return o.endTime ? `${fmtTime(o.startTime).replace(/ (AM|PM)$/, (s) => (fmtTime(o.endTime).endsWith(s) ? '' : s))} – ${fmtTime(o.endTime)}` : fmtTime(o.startTime);
}
export function relDay(d: string, today: string) {
  const n = diffDays(d, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return fmt(d, { weekday: 'long' });
  return fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
}
export const covers = (o: Occ, d: string) => o.occDate <= d && (o.occEndDate ?? o.occDate) >= d;
export function repeatLabel(o: Pick<Occ, 'freq' | 'interval' | 'byday' | 'until'>) {
  if (!o.freq) return '';
  const every = o.interval > 1 ? `Every ${o.interval} ` : 'Every ';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[o.freq] + (o.interval > 1 ? 's' : '');
  let s = every + unit;
  if (o.freq === 'weekly' && o.byday.length) s += ' on ' + o.byday.map((d) => DAY_NAMES[d]).join(', ');
  if (o.until) s += ` until ${fmt(o.until, { month: 'short', day: 'numeric' })}`;
  return s;
}
export function ago(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---- API ----
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: { 'X-Family-Hub': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the Family Hub. Check that this device is connected.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/login')) window.dispatchEvent(new Event('fh-signed-out'));
    throw new ApiError(res.status, json.error ?? 'Something went wrong');
  }
  return json as T;
}

// ---- App context ----
export interface AppCtx {
  me: Member; members: Member[]; byId: (id: number | null | undefined) => Member | undefined;
  kids: Member[]; parents: Member[]; isParent: boolean; today: string; tz: string; familyName: string;
  toast: (msg: string, kind?: 'ok' | 'error') => void; signOut: () => void; go: (tab: string) => void;
}
export const App = createContext<AppCtx>(null as any);
export const useApp = () => useContext(App);

export const EMOJI = {
  people: ['🦊', '🐻', '🐼', '🦁', '🐯', '🐨', '🐸', '🐙', '🦄', '🐝', '🦋', '🐢', '🦖', '🐬', '🦉', '🐧', '🚀', '⚽', '🎨', '🎸', '🌈', '🌻', '🍓', '⭐'],
  chores: ['🛏️', '🧹', '🍽️', '🐱', '🐶', '🪥', '📚', '🎒', '🧺', '🗑️', '🌱', '🧸', '🚿', '🎹', '👟', '✨'],
  rewards: ['🎬', '🍦', '🎮', '🍕', '📱', '🛝', '🎁', '🧁', '🎢', '💵', '📖', '🛹'],
  lists: ['🛒', '✅', '🎒', '🏕️', '🎂', '🧳', '🛠️', '📝', '🎁', '🏠'],
};

// ---- Theme: a per-device choice; 'auto' follows the device's own light/dark setting ----
export type Theme = 'auto' | 'light' | 'dark';
export function getTheme(): Theme {
  try {
    const t = localStorage.getItem('fh-theme');
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch {
    return 'auto';
  }
}
export function setTheme(t: Theme) {
  try {
    if (t === 'auto') localStorage.removeItem('fh-theme');
    else localStorage.setItem('fh-theme', t);
  } catch { /* private mode: applies until reload */ }
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  // Keep the phone's browser bar in step: Auto restores the two device-dependent colours.
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m) => m.setAttribute('content', t === 'dark' ? '#0B1611' : t === 'light' ? '#FBF7F3' : /dark/.test(m.media) ? '#0B1611' : '#FBF7F3'));
}
