// Who a school email is for. Each child can have school details (grade, class, teachers, clubs) that parents fill
// in. From those, plain code finds the hard facts in an email before the AI reads it: "from Ava's teacher",
// "addressed to class 4C", "mentions Ben's swim team". The AI gets these as hints, and the code uses them
// again afterwards, so a "Hello 4C parents" email lands on the right child even when the model is unsure.
import { convert } from 'html-to-text';
import { Parser } from 'htmlparser2';
import { all } from './db.ts';
import { people } from './names.ts';

export interface School { grade: string; cls: string; teachers: string[]; groups: string[] }
export const EMPTY_SCHOOL: School = { grade: '', cls: '', teachers: [], groups: [] };

const list = (v: unknown, max: number) => {
  const out: string[] = [];
  for (const raw of Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)) {
    const s = String(raw).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, max);
};
/** Never trust stored JSON: always returns a well-formed profile. */
export function parseSchool(s: string | null | undefined): School {
  let j: any = {};
  try { j = JSON.parse(s || '{}') ?? {}; } catch { /* empty */ }
  return {
    grade: String(j.grade ?? '').trim().slice(0, 40), cls: String(j.cls ?? '').trim().slice(0, 40),
    teachers: list(j.teachers, 8), groups: list(j.groups, 10),
  };
}
export const schoolJson = (s: Partial<School>) => {
  const p = parseSchool(JSON.stringify(s));
  return p.grade || p.cls || p.teachers.length || p.groups.length ? JSON.stringify(p) : '';
};

export interface Kid { id: number; name: string; aliases: string[]; school: School }
export const kids = (): Kid[] => {
  const named = new Map(people().map((p) => [p.id, p]));
  return all<any>("SELECT id, name, school FROM members WHERE archived=0 AND role='kid' ORDER BY id")
    .map((m) => ({ id: m.id, name: m.name, aliases: named.get(m.id)?.aliases ?? [], school: parseSchool(m.school) }));
};

/** For the AI: "Ava: 4th grade, class 4C, teachers Mrs. Hill; clubs/teams: Chess club." */
export function kidsForAI(list = kids()): string {
  const lines = list.map((k) => {
    const s = k.school;
    const bits = [s.grade, s.cls && `class ${s.cls}`, s.teachers.length && `teachers ${s.teachers.join(', ')}`].filter(Boolean);
    if (!bits.length && !s.groups.length) return `- ${k.name}: no school details given`;
    return `- ${k.name}: ${[...bits, `clubs/teams: ${s.groups.length ? s.groups.join(', ') : 'none'}`].join('; ')}`;
  });
  return lines.length ? lines.join('\n') : '- (no children listed)';
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (text: string, w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
/** "Mrs. Karen Hill" in a profile matches a sender "Karen Hill" or "khill@…": by email, full name or surname. */
function teacherMatches(sender: string, teacher: string): boolean {
  const t = teacher.trim();
  if (!t) return false;
  if (t.includes('@')) return sender.toLowerCase().includes(t.toLowerCase());
  const name = t.replace(/^(mrs?|ms|miss|mx|dr|coach|fr|sr)\.?\s+/i, '').trim();
  if (!name) return false;
  const display = sender.replace(/<[^>]*>/g, ' ');
  if (word(display, name)) return true;
  const parts = name.split(/\s+/);
  const surname = parts[parts.length - 1];
  // A surname alone only counts when the profile gives just a surname ("Mrs. Hill"), to avoid matching
  // another Hill on the staff when the parent wrote the full name.
  return parts.length === 1 && surname.length >= 3 && word(display, surname);
}

export interface Hint { kidId: number; why: 'teacher' | 'class' | 'group' | 'named'; detail: string }
/** Hard facts about who an email is for, found by plain matching. */
export function hintsFor(subject: string, sender: string, text: string, list = kids()): Hint[] {
  const head = `${subject}\n${text.slice(0, 600)}`; // greeting and first lines: "Hello 4C parents"
  const all = `${subject}\n${text}`;
  const out: Hint[] = [];
  for (const k of list) {
    const s = k.school;
    const t = s.teachers.find((x) => teacherMatches(sender, x));
    if (t) out.push({ kidId: k.id, why: 'teacher', detail: t });
    // Class codes are short ("4C"), so only count them near the top, where emails say who they are for.
    if (s.cls && s.cls.length >= 2 && word(head, s.cls)) out.push({ kidId: k.id, why: 'class', detail: s.cls });
    const g = s.groups.find((x) => x.length >= 3 && word(all, x));
    if (g) out.push({ kidId: k.id, why: 'group', detail: g });
    if ([k.name, ...k.aliases].some((n) => word(all, n))) out.push({ kidId: k.id, why: 'named', detail: k.name });
  }
  return out;
}
export function hintsForAI(hints: Hint[], list = kids()): string {
  const name = (id: number) => list.find((k) => k.id === id)?.name ?? '?';
  const say = { teacher: (d: string) => `is from their teacher/coach (${d})`, class: (d: string) => `is addressed to their class ${d}`,
    group: (d: string) => `mentions their club/team (${d})`, named: () => 'names them' };
  return hints.map((h) => `- This email ${say[h.why](h.detail)}: ${name(h.kidId)}.`).join('\n');
}
/** Kids the email is clearly about from the sender or class alone (a name or club mention is weaker). */
export const strongKids = (hints: Hint[]) => [...new Set(hints.filter((h) => h.why === 'teacher' || h.why === 'class').map((h) => h.kidId))];

// Limits for email text, far above any real newsletter. The app is one process, so slow work on one email holds up everyone.
export const MAX_EMAIL_CHARS = 2_000_000;
const MAX_HTML_DEPTH = 250;

/** Whether HTML nests deeper than the converter can handle. Stops reading as soon as it does. */
function tooDeep(html: string): boolean {
  let depth = 0;
  let deep = false;
  const parser = new Parser({
    onopentag() { if (++depth > MAX_HTML_DEPTH && !deep) { deep = true; parser.reset(); parser.pause(); } },
    onclosetag() { depth--; },
  });
  parser.end(html);
  return deep;
}

/**
 * Readable text from an email. Many school systems send HTML even in the "plain text" part, and newsletters are
 * full of tracking links; both waste the AI's attention and make the stored copy unreadable.
 */
export function emailText(text: string | undefined, html: string | false | undefined): string {
  let t = (text || '').slice(0, MAX_EMAIL_CHARS);
  const looksHtml = /<(html|body|p|div|br|table|span)\b[^<>]*>/i.test(t);
  if ((!t.trim() || looksHtml) && (looksHtml || html)) {
    const source = looksHtml ? t : String(html).slice(0, MAX_EMAIL_CHARS);
    t = tooDeep(source) ? source.replace(/<[^<>]*>/g, ' ') : convert(source, {
      wordwrap: false,
      selectors: [
        { selector: 'a', options: { ignoreHref: true } },
        { selector: 'img', format: 'skip' },
        { selector: 'style', format: 'skip' },
        { selector: 'script', format: 'skip' },
        { selector: 'h1', options: { uppercase: false } }, { selector: 'h2', options: { uppercase: false } },
        { selector: 'h3', options: { uppercase: false } }, { selector: 'table', format: 'dataTable' },
      ],
    });
  }
  // Each pattern must stay linear on hostile text: none may rescan the same run from every position in it.
  return t
    .replace(/\[(?:https?:|cid:|mailto:)[^[\]\s]*\]/gi, '') // "[https://tracker…]" and "[cid:image001.png]"
    .replace(/<(?:https?:|mailto:)[^<>\s]*>/gi, '')
    .replace(/https?:\/\/\S{80,}/g, '') // very long tracking URLs
    .replace(/^[ \t]*I'?m an image[ \t]*$/gim, '')
    .replace(/^[ \t]*View in browser[ \t]*$/gim, '')
    .replace(/(?<![ \t ])[ \t ]+\n/g, '\n')
    .replace(/[ \t ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
