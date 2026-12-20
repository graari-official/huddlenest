// Date helpers. Dates are 'YYYY-MM-DD' strings in the family's time zone; weekday 0 = Monday.
let zone = process.env.TZ_NAME || 'America/New_York';
export function setZone(z: string) {
  new Intl.DateTimeFormat('en-CA', { timeZone: z }); // throws on an invalid zone
  zone = z;
}
export const getZone = () => zone;

export function nowLocal(at = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}
export const today = () => nowLocal().date;

const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const isDate = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(ms(d)).toISOString().slice(0, 10) === d;
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((ms(a) - ms(b)) / 86400000);
export const weekday = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7;
export const mondayOf = (d: string) => addDays(d, -weekday(d));
