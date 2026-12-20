// Local AI. Talks the OpenAI-compatible API that both Ollama and LM Studio serve, so nothing leaves the house.
import { z } from 'zod';
import { openAICompatible } from '../assistant/src/index.ts';
import { all, getMeta } from './db.ts';
import { addDays, isDate, nowLocal, today, weekday } from './time.ts';
import { memberNamed, namesForAI, people } from './names.ts';
import { hintsFor, hintsForAI, kids, kidsForAI, strongKids } from './school.ts';

export const aiConfig = () => ({
  baseUrl: (getMeta('ai.base_url') || process.env.LLM_BASE_URL || 'http://host.docker.internal:11434/v1').replace(/\/+$/, ''),
  model: getMeta('ai.model') || process.env.LLM_MODEL || '',
});

export async function aiStatus(): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const { baseUrl } = aiConfig();
  try {
    const r = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ok: false, models: [], error: `The AI server answered ${r.status}` };
    const j = (await r.json()) as any;
    return { ok: true, models: (j.data ?? []).map((m: any) => String(m.id)).slice(0, 50) };
  } catch {
    return { ok: false, models: [], error: `Nothing is answering at ${baseUrl}` };
  }
}

/** The model, shared by email import, quick-add and the assistant (any OpenAI-compatible server). */
export const model = openAICompatible(() => aiConfig());
/** fast = skip the model's private reasoning; right for quick sorting, wrong for careful extraction. */
export const chatJson = (system: string, user: string, schema: object, fast = false) => model.json(system, user, schema, { fast });

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['events'],
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'date', 'end_date', 'all_day', 'start_time', 'end_time', 'location', 'notes', 'people'],
        properties: {
          title: { type: 'string' }, date: { type: 'string' }, end_date: { type: 'string' },
          all_day: { type: 'boolean' }, start_time: { type: 'string' }, end_time: { type: 'string' },
          location: { type: 'string' }, notes: { type: 'string' },
          people: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};
const Raw = z.object({
  events: z.array(z.object({
    title: z.string(), date: z.string(), end_date: z.string().optional().default(''),
    all_day: z.boolean().optional().default(false), start_time: z.string().optional().default(''),
    end_time: z.string().optional().default(''), location: z.string().optional().default(''),
    notes: z.string().optional().default(''), people: z.array(z.string()).optional().default([]),
  })),
});

export type Audience = 'ours' | 'school' | 'other';
export const AUDIENCES: Audience[] = ['ours', 'school', 'other'];
export interface Draft {
  title: string; date: string; endDate: string | null; allDay: boolean;
  startTime: string | null; endTime: string | null; location: string; notes: string; memberIds: number[];
  /** Email drafts only: who the event is for, and the group as the email writes it ("Middle school"). */
  audience?: Audience; group?: string;
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(s.trim());
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
};

/** Never trust model output: keep only well-formed, plausible events. */
export function cleanDrafts(raw: unknown, now = today()): Draft[] {
  const parsed = Raw.safeParse(raw);
  if (!parsed.success) return [];
  const family = people();
  const out: Draft[] = [];
  for (const e of parsed.data.events.slice(0, 25)) {
    const title = e.title.trim().slice(0, 120);
    if (!title || !isDate(e.date)) continue;
    if (e.date < addDays(now, -1) || e.date > addDays(now, 550)) continue;
    const startTime = e.all_day ? null : time(e.start_time);
    const endDate = isDate(e.end_date) && e.end_date > e.date && e.end_date <= addDays(e.date, 60) ? e.end_date : null;
    const endTime = startTime ? time(e.end_time) : null;
    out.push({
      title, date: e.date, endDate, allDay: e.all_day || !startTime,
      startTime, endTime: endTime && (endDate || endTime > startTime!) ? endTime : null,
      location: e.location.trim().slice(0, 200), notes: e.notes.trim().slice(0, 1000),
      // By app name or another name ("Jen" is Mom); each person once.
      memberIds: [...new Set(e.people.map((p) => memberNamed(p, family)).filter((id): id is number => id !== null))],
    });
  }
  return out;
}

export function context(): string {
  const now = today();
  const names = namesForAI();
  // Small models are unreliable at date arithmetic, so hand them the next three weeks to look up.
  const upcoming = Array.from({ length: 21 }, (_, i) => addDays(now, i + 1));
  const table = upcoming.map((d) => `${DAYS[weekday(d)].slice(0, 3)} ${d}`).join(', ');
  return `Today is ${DAYS[weekday(now)]}, ${now}. Family members: ${names}.
Upcoming dates: ${table}.
Use that list only to resolve weekday phrases: "Friday", "this Friday" and "next Friday" all mean the first Friday in the list.
Dates that are written out ("December 10", "12/10") are used exactly as written, including dates later than the list.`;
}
const DATE_RULES = `Rules:
- Dates are YYYY-MM-DD. Times are 24-hour HH:MM. Use "" when a time, end date or location is unknown.
- Work out relative dates ("next Friday", "tomorrow") from today's date. If a year is missing, use the next time that date occurs.
- all_day is true when no time is given. end_date is only for events that span several days.
- end_time is "" unless an end time is actually written. Never guess a duration.
- notes is one short sentence of the useful details (what to bring, cost, who to contact). No greetings.`;
export const RULES = `${DATE_RULES}
- people lists only family members named above that the event is clearly about; otherwise [].`;

const EVENT_PROPS = (SCHEMA.properties.events.items as any).properties;
const EMAIL_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['audience', 'for', 'events'],
  properties: {
    audience: { type: 'string', enum: AUDIENCES },
    for: { type: 'array', items: { type: 'string' } },
    events: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'group', 'audience', 'date', 'end_date', 'all_day', 'start_time', 'end_time', 'location', 'notes', 'people'],
        // group and audience come before the date so the model decides who it is for first.
        properties: { title: EVENT_PROPS.title, group: { type: 'string' }, audience: { type: 'string', enum: AUDIENCES }, ...EVENT_PROPS },
      },
    },
  },
};
const RawEmail = z.object({
  audience: z.string().optional().default(''),
  for: z.array(z.string()).optional().default([]),
  events: z.array(z.object({ audience: z.string().optional().default(''), group: z.string().optional().default('') }).passthrough()).optional().default([]),
});

export interface EmailRead { audience: Audience | null; forIds: number[]; drafts: Draft[] }
const audienceOf = (s: string): Audience | null => (AUDIENCES as string[]).includes(s) ? (s as Audience) : null;

/**
 * Turn the model's answer into a checked result, then let the hard facts win: an email from a child's teacher or
 * addressed to their class is that child's, whatever the model thought. `strong` = those children's ids.
 */
// A club or activity session by its title ("Chess Club", "Chorus", "Wrestling practice"). Small models often call
// these whole-school; they only count when the club is in a child's clubs/teams list. A club's show for families
// ("Spring musical performance") doesn't match, so it still comes through.
const CLUB_TITLE = /\b(club|chorus|choir|practice|rehearsal|tryouts?|bible study|tri-m)\b/i;

/** groups: every child's clubs/teams, from their school details. */
export function readEmailResult(raw: unknown, strong: number[], now = today(), groups: string[] = []): EmailRead {
  const p = RawEmail.safeParse(raw);
  if (!p.success) return { audience: null, forIds: [...strong], drafts: [] };
  const family = people();
  const named = (names: string[]) => names.map((n) => memberNamed(n, family)).filter((id): id is number => id !== null);
  const everyone = family.length > 2 ? family.length : Infinity;
  const drafts: Draft[] = [];
  for (const r of p.data.events.slice(0, 25)) {
    const d = cleanDrafts({ events: [r] }, now)[0];
    if (!d) continue;
    let audience = audienceOf(r.audience);
    let ids = d.memberIds.length >= everyone ? [] : d.memberIds; // "the whole family" from a small model means "don't know"
    const ourClub = groups.some((g) => g.length >= 3 && `${d.title} ${r.group}`.toLowerCase().includes(g.toLowerCase()));
    if (!strong.length && CLUB_TITLE.test(d.title) && !ourClub) audience = 'other';
    if (strong.length) {
      // From the child's teacher or to their class: theirs, unless it is a whole-school item passed along.
      if (audience !== 'school') audience = 'ours';
      if (audience === 'ours' && !ids.length) ids = [...strong];
    }
    // Not ours, or a whole-school item the model tagged on the kids without anything in the email saying so.
    if (audience === 'other' || (audience === 'school' && !strong.length)) ids = [];
    if (ids.length && !audience) audience = 'ours';
    d.memberIds = ids;
    d.audience = audience ?? undefined;
    d.group = r.group.trim().slice(0, 60) || undefined;
    drafts.push(d);
  }
  let audience = audienceOf(p.data.audience);
  if (strong.length) audience = 'ours';
  // A whole-school email is for everyone, so it is not tagged on a child unless it is clearly about them.
  const forIds = [...new Set([...strong, ...(audience === 'ours' ? named(p.data.for) : [])])];
  return { audience, forIds, drafts };
}

/** sentAt: when the email was sent (ISO). "Tomorrow" in an email means the day after it was sent, not after today. */
export async function extractFromEmail(subject: string, sender: string, text: string, sentAt?: string): Promise<EmailRead> {
  const sent = sentAt && !Number.isNaN(Date.parse(sentAt)) ? nowLocal(new Date(sentAt)).date : null;
  const sentLine = sent && sent !== today()
    ? `\nThis email was sent on ${DAYS[weekday(sent)]}, ${sent}. Words like "tomorrow", "this week" and "Friday" in it count from that day, not from today.`
    : '';
  const list = kids();
  const hints = hintsFor(subject, sender, text, list);
  const facts = hintsForAI(hints, list);
  const system = `You read school, sports and activity emails for a family and work out what matters to them.
${context()}${sentLine}
The family's children and their school details:
${kidsForAI(list)}
${facts ? `Facts already found in this email (trust them):\n${facts}\n` : ''}
Who something is for ("audience"):
- "ours": one of the children above personally, or their class, teacher or grade, or a club/team in their clubs/teams list.
- "school": all students or all families (whole-school days, school closures, Mass, newsletters, fundraisers).
- "other": only a grade, class, team, club, choir or activity none of the children above is in. A club or activity meeting (drama, chess, chorus, Bible study, sports practice) is "other" unless it is in a child's clubs/teams list.
A grade range includes every grade in it ("PreK-6" and "grades 1-8" include 2nd grade). "Middle school" usually means grades 6-8, "lower school" or "elementary" K-5.

Return:
- audience: who the whole email is for.
- for: names of the children above the email is for; [] for whole-school or other emails.
- events: every real, dated event or deadline a parent might want on the calendar; [] if none. Skip marketing, vague "coming soon" mentions and anything already past. For each event:
  - group: who the event is for, as the email writes it ("Middle school", "2nd grade", "Chorus", "All students"); "" if not said.
  - audience: who this event is for, using the choices above.
  - people: the children above this event is for; [] if it is for the whole school or not for them.
${DATE_RULES}`;
  const raw = await chatJson(system, `From: ${sender}\nSubject: ${subject}\n\n${text.slice(0, 12_000)}`, EMAIL_SCHEMA);
  return readEmailResult(raw, strongKids(hints), today(), list.flatMap((k) => k.school.groups));
}

export async function quickAdd(text: string): Promise<Draft | null> {
  const system = `You turn one short note from a parent into a single calendar event.
${context()}
Return exactly one event in "events".
${RULES}`;
  return cleanDrafts(await chatJson(system, text.slice(0, 500), SCHEMA))[0] ?? null;
}
