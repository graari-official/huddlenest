// Huddlenest's assistant: the generic engine in ../assistant, plus what is specific to this app —
// three drafting tools (event, list, chore), the family calendar as context, the parents' note, and where memory lives.
// Tools only DRAFT: a person confirms each draft through the normal, permission-checked API.
import {
  DEFAULT_KID_SITES, createAssistant, mayUseWeb as engineMayUseWeb, normaliseSites, sqliteMemory, type Safety, type Speaker, type Tool, type Turn, type WebResult,
} from '../assistant/src/index.ts';
import { all, db, getMeta } from './db.ts';
import { expand } from './api-calendar.ts';
import { balanceOf, isDue, periodFor } from './api-stars.ts';
import { modules } from './modules.ts';
import type { FactsContext } from './sdk.ts';
import { chatStore } from './chats.ts';
import { DateStr, type Member } from './http.ts';
import { assistantName } from './names.ts';
import { RULES, cleanDrafts, context, model } from './llm.ts';
import { searchConfigured, searchEnabled, searchProvider } from './search.ts';
import { addDays, today, weekday } from './time.ts';

export type { Turn };

// ---- People ↔ speakers ----
export const speakerOf = (m: Pick<Member, 'id' | 'name' | 'role'>): Speaker =>
  ({ id: `m${m.id}`, name: m.name, audience: m.role === 'kid' ? 'child' : 'adult', label: m.role === 'kid' ? 'a child' : 'a parent' });
export const memberIdOf = (speakerId: string | null) => (speakerId && /^m\d+$/.test(speakerId) ? Number(speakerId.slice(1)) : null);
const memberOf = (s: Speaker) => ({ id: memberIdOf(s.id)!, name: s.name, role: s.audience === 'child' ? 'kid' : 'parent' });

export const usable = (member: Member) => member.role === 'parent' || (member.role === 'kid' && getMeta('assistant.kids') !== '0');
export const memoryOn = (s: Speaker) => getMeta(s.audience === 'child' ? 'assistant.memory_kids' : 'assistant.memory_parents') !== '0';

export const llm = model;

// Kids' web search: off unless a parent turns it on; only the allow-listed kids' sites (editable in Settings).
export const kidsWeb = () => getMeta('assistant.web_kids') === '1' && searchConfigured();
export function kidSites(): string[] {
  const raw = getMeta('assistant.kid_sites');
  if (raw === undefined) return DEFAULT_KID_SITES;
  try {
    return normaliseSites(raw.split('\n'));
  } catch {
    return DEFAULT_KID_SITES;
  }
}
export const memories = sqliteMemory(db);

// ---- Context: what is in the app (calendar, chores, stars, lists, plus what modules add), as the person asking may see it ----
// Everything here is something that person can already see in the app. Kids get their own chores and stars only;
// modules must follow the same rule (the trip module never gives kids confirmation numbers, costs or private notes).
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const clock = (t: string) => `${+t.slice(0, 2) % 12 || 12}${t.slice(3) === '00' ? '' : ':' + t.slice(3)}${+t.slice(0, 2) < 12 ? 'am' : 'pm'}`;
const day = (d: string) => `${DAYS[weekday(d)]} ${d}`;
const NEAR = 10, FAR = 60;
export function familyFacts(s: Speaker): string {
  const m = memberOf(s);
  const parent = m.role === 'parent';
  const now = today();
  const people = all<any>("SELECT id, name, role FROM members WHERE archived=0 AND role IN ('parent','kid') ORDER BY id");
  const names = new Map(people.map((x) => [x.id, x.name]));
  const who = (ids: number[]) => ids.map((id) => names.get(id)).filter(Boolean).join(', ');
  const parts: string[] = [];

  // Calendar: the next 10 days in detail, then up to two months more in short form.
  const occ = expand(now, addDays(now, FAR));
  const line = (o: (typeof occ)[number], full: boolean) => {
    const w = who(o.memberIds);
    const time = o.row.all_day ? 'all day' : clock(o.row.start_time) + (full && o.row.end_time ? `-${clock(o.row.end_time)}` : '');
    const until = o.occEndDate && o.occEndDate !== o.occDate ? ` until ${day(o.occEndDate)}` : '';
    return `- ${day(o.occDate)} ${time}${until}: ${o.row.title}${w ? ` (${w})` : ' (whole family)'}${full && o.row.location ? ` at ${o.row.location}` : ''}`;
  };
  const near = occ.filter((o) => o.occDate <= addDays(now, NEAR)).slice(0, 40).map((o) => line(o, true));
  // Later repeats of a weekly class would crowd out one-off plans, so the long view lists each series once.
  const seen = new Set<number>();
  const far = occ.filter((o) => o.occDate > addDays(now, NEAR) && (!o.row.freq || (!seen.has(o.row.id) && seen.add(o.row.id))))
    .slice(0, 40).map((o) => line(o, false) + (o.row.freq ? ` (repeats ${o.row.freq})` : ''));
  parts.push(`Family calendar, next ${NEAR} days:\n${near.length ? near.join('\n') : '- nothing planned'}`);
  if (far.length) parts.push(`Later (to ${addDays(now, FAR)}):\n${far.join('\n')}`);

  // Modules (trips, for example): each adds its own block, limited to what this person may see.
  for (const mod of modules) {
    const block = mod.assistantFacts?.({ member: m as FactsContext['member'], parent, today: now, who, day });
    if (block) parts.push(block);
  }

  // Chores and stars: parents see everyone's; a child sees their own.
  const chores = all<any>('SELECT * FROM chores WHERE archived=0 ORDER BY freq, id');
  const assigned = all<any>('SELECT chore_id, member_id FROM chore_members');
  const kids = people.filter((p) => p.role === 'kid' && (parent || p.id === m.id));
  const choreLines = kids.map((k) => {
    const doneOn = (c: any) => all<any>('SELECT day FROM completions WHERE chore_id=? AND member_id=? AND period=?', c.id, k.id, periodFor(c, now))[0]?.day;
    const mine = chores.filter((c) => assigned.some((a) => a.chore_id === c.id && a.member_id === k.id)
      && !(c.freq === 'once' && doneOn(c) < now)); // one-time and done on an earlier day: over
    if (!mine.length) return `- ${k.name}: no chores`;
    const list = mine.map((c) => {
      const due = isDue(c, now);
      const done = !!doneOn(c);
      const state = c.freq === 'weekly' ? (done ? 'done this week' : 'not done yet this week') : !due ? 'not due today' : done ? 'done today' : 'not done yet today';
      const freq = c.freq === 'once' ? `one time, from ${c.due_on}` : c.freq;
      return `${c.title} (${freq}, ${c.points} stars, ${state})`;
    });
    return `- ${k.name}: ${list.join('; ')}`;
  });
  if (choreLines.length) parts.push(`Chores:\n${choreLines.join('\n')}`);
  if (kids.length) parts.push(`Stars right now: ${kids.map((k) => `${k.name} ${balanceOf(k.id)}`).join(', ')}.`);

  // Lists: what is still to get or do.
  const lists = all<any>('SELECT id, title FROM lists ORDER BY position, id LIMIT 8');
  const items = all<any>('SELECT list_id, text FROM list_items WHERE done=0 ORDER BY id');
  if (lists.length) {
    parts.push('Lists (items not yet ticked off):\n' + lists.map((l) => {
      const open = items.filter((i) => i.list_id === l.id).map((i) => i.text);
      return `- ${l.title}: ${open.length ? open.slice(0, 20).join(', ') + (open.length > 20 ? ` and ${open.length - 20} more` : '') : 'empty'}`;
    }).join('\n'));
  }
  return parts.join('\n');
}
const capabilities = (s: Speaker) => {
  // What modules add, worded for this audience ("trips, " / "trips (who is away when), ").
  const extra = modules.map((m) => m.assistantSees?.[s.audience === 'child' ? 'kid' : 'parent']).filter(Boolean).map((x) => `${x}, `).join('');
  const sees = s.audience === 'child'
    ? `You can see the family calendar, ${extra}the lists, and ${s.name}'s own chores and stars (below)`
    : `You can see the family calendar, ${extra}everyone's chores and stars, and the lists (below)`;
  return `${sees}. For questions about the family's own plans, answer from that information, and if a family detail is not there, say you don't see it rather than guessing. Everything else (general knowledge, school questions, ideas, how things work) you answer normally from what you know. ${
    s.audience === 'child' ? 'You cannot change anything yourself.' : 'To add an event, list items or a chore, the parent just asks and the app drafts it for them to confirm; you cannot change anything yourself.'}`;
};

// ---- Tools ----
export type Action =
  | { type: 'event'; event: Record<string, unknown> }
  | { type: 'list'; listId: number; listTitle: string; items: string[] }
  | { type: 'chore'; chore: { title: string; emoji: string; points: number; freq: ChoreFreq; days: number[] | null; dueOn: string | null; memberIds: number[] } };
type ChoreFreq = 'daily' | 'weekly' | 'once';

const str = { type: 'string' };
const DAY_ENUM = { type: 'string', enum: DAYS };
const EVENT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['events'],
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'date', 'end_date', 'all_day', 'start_time', 'end_time', 'location', 'notes', 'people', 'repeat', 'repeat_days'],
        properties: {
          title: str, date: str, end_date: str, all_day: { type: 'boolean' }, start_time: str, end_time: str, location: str, notes: str,
          people: { type: 'array', items: str },
          repeat: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly', 'yearly'] },
          repeat_days: { type: 'array', items: DAY_ENUM },
        },
      },
    },
  },
};
const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DAY_SHORT: Record<string, number> = { mon: 0, tue: 1, tues: 1, wed: 2, thu: 3, thur: 3, thurs: 3, fri: 4, sat: 5, sun: 6 };
/** Reads an explicit repeat out of plain words: "every Tuesday", "Mondays and Wednesdays", "daily", "every month". */
export function repeatCue(text: string): { freq: 'daily' | 'weekly' | 'monthly' | 'yearly'; byday: number[] } | null {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean); // whole words only, so "everyone" is not "every"
  const has = (...w: string[]) => w.some((x) => words.includes(x));
  const every = has('every', 'each');
  const days = new Set<number>();
  let plural = false;
  for (const w of words) {
    const full = DAY_NAMES.indexOf(w);
    const plur = w.endsWith('s') ? DAY_NAMES.indexOf(w.slice(0, -1)) : -1;
    if (full >= 0) days.add(full);
    else if (plur >= 0) { days.add(plur); plural = true; } // "Tuesdays" means every Tuesday
    else if (w in DAY_SHORT) days.add(DAY_SHORT[w]);
  }
  const byday = [...days].sort();
  if ((every && byday.length) || plural) return { freq: 'weekly', byday };
  if (every && has('weekday', 'weekdays')) return { freq: 'weekly', byday: [0, 1, 2, 3, 4] };
  if ((every && has('week')) || has('weekly')) return { freq: 'weekly', byday };
  if ((every && has('day')) || has('daily')) return { freq: 'daily', byday: [] };
  if ((every && has('month')) || has('monthly')) return { freq: 'monthly', byday: [] };
  if ((every && has('year')) || has('yearly', 'annual', 'annually')) return { freq: 'yearly', byday: [] };
  return null;
}
const ask = (transcript: (t: Turn[]) => string, turns: Turn[], message: string) => (turns.length ? `Conversation so far:\n${transcript(turns)}\n\n` : '') + `Request: ${message}`;

const eventTool: Tool<Action> = {
  name: 'event',
  when: 'they want something put on the calendar: an appointment, practice, game, party, trip, or a change to a draft just discussed.',
  async draft({ message, turns, speaker: s, llm: model, transcript }) {
    const system = `You turn a ${s.audience === 'child' ? 'child' : 'parent'}'s request into events for the family calendar. The person asking is ${s.name}.
${context()}
Return each event they asked for in "events" (usually one). If the request names no date or day at all, return {"events": []}.
${RULES}
- "my", "me" or "I" means ${s.name}.
- repeat is "none" unless they clearly say it repeats (every week, each Tuesday, daily, every month). For a weekly repeat, repeat_days lists the weekdays; otherwise it is [].`;
    const raw = (await model.json(system, ask(transcript, turns, message), EVENT_SCHEMA)) as any;
    const out: Extract<Action, { type: 'event' }>[] = [];
    for (const e of Array.isArray(raw?.events) ? raw.events.slice(0, 6) : []) {
      const d = cleanDrafts({ events: [e] })[0];
      if (!d) continue;
      const freq = ['daily', 'weekly', 'monthly', 'yearly'].includes(e.repeat) ? e.repeat : null;
      const byday = freq === 'weekly' && Array.isArray(e.repeat_days)
        ? [...new Set<number>(e.repeat_days.map((x: string) => DAYS.indexOf(x)).filter((i: number) => i >= 0))].sort()
        : [];
      out.push({ type: 'event', event: { ...d, freq, interval: 1, byday, until: null, driverId: null } });
    }
    // Backstop: the small model sometimes drops a repeat that the request states plainly. Fill it in from the words.
    const cue = repeatCue(message);
    const sameTitle = out.every((a) => String(a.event.title).toLowerCase() === String(out[0]?.event.title).toLowerCase());
    if (cue && out.length && sameTitle && out.every((a) => !a.event.freq)) {
      // "every Monday and Wednesday" sometimes comes back as two separate one-off events: fold them into one series.
      const first = out.reduce((a, b) => (String(b.event.date) < String(a.event.date) ? b : a));
      Object.assign(first.event, { freq: cue.freq, byday: cue.byday });
      return [first];
    }
    return out;
  },
  reply: (d, s) => (s.audience === 'child'
    ? `Here’s what I wrote down. Check it looks right, then tap the button and I’ll send ${d.length > 1 ? 'them' : 'it'} to your parents to add.`
    : `Here’s what I drafted. Check the details, then add ${d.length > 1 ? 'them' : 'it'} to the calendar.`),
  note: (d) => `[Drafted event: ${d.map((x) => (x.type === 'event' ? `${x.event.title} on ${x.event.date}` : '')).join('; ')}]`,
};

const listTool: Tool<Action> = {
  name: 'list',
  when: 'they want items added to a shopping, to-do or packing list.',
  async draft({ message, turns, llm: model, transcript }) {
    const lists = all<{ id: number; title: string }>('SELECT id, title FROM lists ORDER BY position, id');
    if (!lists.length) return [];
    const schema = {
      type: 'object', additionalProperties: false, required: ['list', 'items'],
      properties: { list: { type: 'string', enum: lists.map((l) => l.title) }, items: { type: 'array', items: str } },
    };
    const system = `You add things to one of a family's lists: ${lists.map((l) => `"${l.title}"`).join(', ')}.
Pick the list that fits best (shopping and food go on the groceries list). Split the request into separate items, one thing each, written short the way a person would jot it down. Keep amounts ("2 litres of milk"). Do not invent items.`;
    // A simple pick: no reasoning needed, and without it the server enforces the schema.
    const raw = (await model.json(system, ask(transcript, turns, message), schema, { fast: true })) as any;
    const list = lists.find((l) => l.title === raw?.list);
    const items = (Array.isArray(raw?.items) ? raw.items : [])
      .filter((x: unknown): x is string => typeof x === 'string').map((x: string) => x.trim().slice(0, 120)).filter(Boolean).slice(0, 25);
    return list && items.length ? [{ type: 'list', listId: list.id, listTitle: list.title, items }] : [];
  },
  reply: () => 'Here’s what I’d add. Tap the button to put them on the list.',
  note: (d) => (d[0]?.type === 'list' ? `[Drafted for ${d[0].listTitle}: ${d[0].items.join(', ')}]` : ''),
};

/** When a drafted chore happens. The words win where they are plain: the small model sometimes mixes up repeats and one-offs. */
export function choreWhen(message: string, r: { frequency?: unknown; days?: unknown; date?: unknown }, now = today()): { freq: ChoreFreq; days: number[] | null; dueOn: string | null } {
  const cue = repeatCue(message);
  // "one-time", "just once", but not "one time a week".
  const saidOnce = !cue && /\b(one[- ]?(time|off)|just (this )?once)\b(?!\s+(a|an|per|each|every)\b)/i.test(message);
  let freq: ChoreFreq = saidOnce || r.frequency === 'once' ? 'once' : r.frequency === 'weekly' ? 'weekly' : 'daily';
  let days = Array.isArray(r.days) ? [...new Set<number>(r.days.map((x) => DAYS.indexOf(x)).filter((i) => i >= 0))].sort() : [];
  // "every Tuesday" is a chore on Tuesdays (daily, some days); a weekly chore has no day and would lose it.
  if (cue && (freq === 'once' || (cue.byday.length && (freq === 'weekly' || !days.length)))) {
    freq = cue.byday.length || cue.freq === 'daily' ? 'daily' : 'weekly';
    days = cue.byday;
  }
  const date = typeof r.date === 'string' && DateStr.safeParse(r.date).success && r.date >= now && r.date <= addDays(now, 550) ? r.date : now;
  return { freq, days: freq === 'daily' && days.length && days.length < 7 ? days : null, dueOn: freq === 'once' ? date : null };
}

const choreTool: Tool<Action> = {
  name: 'chore',
  audiences: ['adult'],
  when: 'they want a NEW chore or job created for a child, regular or one-time ("set up a chore...", "make feeding the cat a daily job", "one-time chore for Saturday: wash the car"). Asking about existing chores ("what chores are left?", "did Ava do her chores?") is "chat".',
  async draft({ message, turns, llm: model, transcript }) {
    const kids = all<{ id: number; name: string }>(`SELECT id, name FROM members WHERE role='kid' AND archived=0`);
    if (!kids.length) return [];
    const schema = {
      type: 'object', additionalProperties: false, required: ['title', 'emoji', 'stars', 'frequency', 'days', 'date', 'kids'],
      properties: {
        title: str, emoji: str, stars: { type: 'integer' }, frequency: { type: 'string', enum: ['daily', 'weekly', 'once'] },
        days: { type: 'array', items: DAY_ENUM }, date: str, kids: { type: 'array', items: { type: 'string', enum: kids.map((k) => k.name) } },
      },
    };
    const system = `You set up one chore for the children in a family: ${kids.map((k) => k.name).join(', ')}.
${context()}
title: short, like "Feed the cat". emoji: one emoji that fits. stars: the reward they said, or 2 if they did not say.
frequency: "once" if it is a single job: they say one time or just once, or name one day or date without "every" ("today", "tomorrow", "on Saturday"). "weekly" if it is done once a week. Otherwise "daily".
days: for a daily chore only on some days, list them; [] means every day.
date: only for "once": the day to do it, as YYYY-MM-DD. If they name no day, or only a deadline ("by Friday"), use today. For "daily" and "weekly" use "".
kids: who does it; if they did not say, list every child.`;
    const r = (await model.json(system, ask(transcript, turns, message), schema)) as any;
    const title = typeof r?.title === 'string' ? r.title.replace(/\p{Extended_Pictographic}|️/gu, '').trim().slice(0, 80) : '';
    if (!title) return [];
    const memberIds = kids.filter((k) => Array.isArray(r.kids) && r.kids.includes(k.name)).map((k) => k.id);
    return [{
      type: 'chore',
      chore: {
        title, emoji: typeof r.emoji === 'string' && r.emoji.trim() ? r.emoji.trim().slice(0, 8) : '✨',
        points: Math.min(100, Math.max(0, Number.isInteger(r.stars) ? r.stars : 2)),
        ...choreWhen(message, r), memberIds: memberIds.length ? memberIds : kids.map((k) => k.id),
      },
    }];
  },
  reply: () => 'Here’s the chore. Tap Create chore to set it up, or tell me what to change.',
  note: (d) => (d[0]?.type === 'chore' ? `[Drafted chore: ${d[0].chore.title}${d[0].chore.dueOn ? `, one time on ${d[0].chore.dueOn}` : ''}]` : ''),
};

// ---- The assistant ----
export const hub = createAssistant({
  place: () => `${getMeta('family.name') ?? 'the family'}'s private family planner app`,
  name: assistantName,
  llm,
  tools: [eventTool, listTool, choreTool],
  conversation: chatStore, // saved chats (server/chats.ts)
  context: (s) => `${capabilities(s)}\n${context()}\n${familyFacts(s)}`,
  notes: (s) => {
    const note = (getMeta('assistant.kid_note') ?? '').trim();
    return note ? (s.audience === 'child' ? `Notes from the parents (follow them): ${note}` : `Notes from the parents: ${note}`) : '';
  },
  router: {
    chat: 'asking what is on the calendar or what chores are left',
    notWeb: 'Questions about the family\'s own plans are never web questions, even though they sound current: "what\'s on this week?", "what do we have tomorrow?", "am I free on Friday?", "what chores are left?", "what\'s on the grocery list?", "who is travelling next week?", "when is our Vegas trip?", "what\'s the confirmation number for my flight?", "which hotel are we in?", "how many stars does Ben have?". Those are answered from the family\'s calendar, trips, chores and lists, so web is false.',
  },
  search: {
    provider: searchProvider,
    allowed: (s) => (s.audience === 'child' ? kidsWeb() : searchEnabled()),
    childSites: () => (kidsWeb() ? kidSites() : []),
  },
  memory: { store: memories, enabled: memoryOn },
  visuals: { enabled: () => getMeta('assistant.visuals') !== '0' },
});

// ---- Small wrappers kept for the tests and the eval ----
export const mayUseWeb = (m: Pick<Member, 'role'>, intent: string, web: boolean, mode: 'auto' | 'on' | 'off' = 'auto') =>
  engineMayUseWeb({ audience: m.role === 'kid' ? 'child' : 'adult' }, intent, web, mode);
export const chatSystem = (m: Member, safety: Safety, web?: { query: string; results: WebResult[] }) => hub.systemPrompt(speakerOf(m), { safety, web });
