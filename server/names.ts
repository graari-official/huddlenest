// Who's who. Each person has the name the app shows ("Dad") and, optionally, other names they go by
// ("Sam", "Sam Rivera") as they appear on tickets, bookings and emails. Those are only used to
// recognise people in text; the app never shows them in place of the app name.
import { all, getMeta } from './db.ts';

export const MAX_ALIASES = 5;

/** "Samuel, Sam" → ["Samuel", "Sam"]: trimmed, no blanks or repeats, at most five, each up to 40 characters. */
export function parseAliases(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.split(/[,\n]/)) {
    const a = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (a && !out.some((x) => x.toLowerCase() === a.toLowerCase())) out.push(a);
  }
  return out.slice(0, MAX_ALIASES);
}

export interface Named { id: number; name: string; aliases: string[] }
export const people = (): Named[] =>
  all<any>("SELECT id, name, aliases FROM members WHERE archived=0 AND role IN ('parent','kid') ORDER BY id")
    .map((m) => ({ id: m.id, name: m.name, aliases: parseAliases(m.aliases ?? '') }));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word, case-insensitive: "Sam's flight" names Sam; "Samantha" does not. */
const mentions = (text: string, name: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);

/** Everyone named in the text, by their app name or any other name. */
export function membersIn(text: string, list = people()): number[] {
  return list.filter((p) => [p.name, ...p.aliases].some((n) => mentions(text, n))).map((p) => p.id);
}

/** The person a single name refers to ("Jen" or "Mom" → Mom's id), or null. */
export function memberNamed(name: string, list = people()): number | null {
  const n = name.trim().toLowerCase();
  return list.find((p) => [p.name, ...p.aliases].some((x) => x.toLowerCase() === n))?.id ?? null;
}

/** What the family calls the assistant ("Sunny"), or '' when they have not named it. Set in More → AI management. */
export const assistantName = () => getMeta('assistant.name') ?? '';
/** True when this is the assistant's name: people can't share it, or "Sunny" could mean either. */
export const isAssistantName = (name: string) => !!assistantName() && name.trim().toLowerCase() === assistantName().toLowerCase();

/** For the AI: "Dad (also called Sam), Mom (also called Jen), Ava, Ben". */
export const namesForAI = (list = people()) =>
  list.map((p) => (p.aliases.length ? `${p.name} (also called ${p.aliases.join(', ')})` : p.name)).join(', ');
