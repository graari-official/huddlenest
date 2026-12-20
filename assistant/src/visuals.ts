// Picture cards: after an answer, the model may describe ONE simple educational visual from a fixed menu.
// The host app draws it from this checked data. The model never writes HTML, SVG or code, and every number is
// validated here, so a picture can only ever be one of these shapes with sane values.
import { isOffline } from './llm.ts';
import type { LLM, Speaker } from './types.ts';

export type Visual =
  | { kind: 'fraction'; title: string; caption: string; parts: number; shaded: number; emoji: string }
  | { kind: 'groups'; title: string; caption: string; groups: number; each: number; emoji: string }
  | { kind: 'numberline'; title: string; caption: string; from: number; to: number; step: number; marks: { value: number; label: string }[]; jumps: { from: number; to: number; label: string }[] }
  | { kind: 'compare'; title: string; caption: string; unit: string; items: { label: string; value: number; emoji: string }[] }
  | { kind: 'steps'; title: string; caption: string; cycle: boolean; items: { label: string; emoji: string }[] }
  | { kind: 'parts'; title: string; caption: string; emoji: string; items: { label: string; note: string; emoji: string }[] }
  | { kind: 'timeline'; title: string; caption: string; items: { when: string; label: string; emoji: string }[] };

export const VISUAL_KINDS = ['fraction', 'groups', 'numberline', 'compare', 'steps', 'parts', 'timeline'] as const;

/** Cheap pre-check: is this the kind of question a picture might help with? Skips chit-chat and plans. */
export function mightWantVisual(message: string, s: Speaker): boolean {
  const m = message.trim();
  if (m.length < 8) return false;
  if (/\b(show me|draw|picture|diagram|chart|visual|explain|how (does|do|did|is|are|many|much|big|far|tall|long|old)|why (does|do|is|are)|what (is|are) (a|an|the)?|difference between|compare|bigger|smaller|steps?|life cycle|cycle|parts of|times|divided|plus|minus|fraction|half|quarter|percent|timeline|when did)\b/i.test(m)) return true;
  if (/\d\s*[x×*÷/+\-]\s*\d/.test(m)) return true; // a sum
  return s.audience === 'child' && /\?\s*$/.test(m); // kids: any real question is worth a look
}

const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['kind', 'title', 'caption', 'emoji', 'unit', 'parts', 'shaded', 'groups', 'each', 'from', 'to', 'step', 'cycle', 'items', 'jumps'],
  properties: {
    kind: { type: 'string', enum: ['none', ...VISUAL_KINDS] },
    title: { type: 'string' }, caption: { type: 'string' }, emoji: { type: 'string' }, unit: { type: 'string' },
    parts: { type: 'integer' }, shaded: { type: 'integer' }, groups: { type: 'integer' }, each: { type: 'integer' },
    from: { type: 'number' }, to: { type: 'number' }, step: { type: 'number' }, cycle: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['label', 'value', 'emoji', 'note', 'when'],
        properties: { label: { type: 'string' }, value: { type: 'number' }, emoji: { type: 'string' }, note: { type: 'string' }, when: { type: 'string' } },
      },
    },
    jumps: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['from', 'to', 'label'], properties: { from: { type: 'number' }, to: { type: 'number' }, label: { type: 'string' } } },
    },
  },
};

const MENU = `kinds of picture (pick at most one):
- "fraction": a whole cut into equal parts with some shaded. parts = how many equal parts (2-12), shaded = how many are shaded. emoji = a round thing if it is about food (pizza, pie, cake), else "".
- "groups": equal groups of things, for multiplication, division or counting. groups (1-10), each (1-12), emoji = the thing being counted (one emoji).
- "numberline": a number line. You MUST set "from", "to" and "step" (for example from 0 to 10, step 1; at most 20 ticks). items = marked numbers (value + short label). jumps = hops along the line (from, to, label like "+3" or "-1"), for adding, subtracting or counting on or back.
- "compare": bars comparing a few amounts in the SAME unit (sizes, distances, heights, speeds, ages). items = label + value (number) + emoji, 2-8 of them; unit = the unit, e.g. "km" or "times as wide as Earth".
- "steps": a process in order, 2-8 steps, each item = short label + emoji. cycle = true if it loops round (water cycle, life cycle).
- "parts": the parts of one thing (a plant, a flower, the body, a castle), 2-8 parts; emoji = the whole thing; each item = label + one short note + emoji.
- "timeline": events in time order, 2-8; each item = when (a year, era or age as written) + label + emoji.`;

/** Asks the model whether a picture would help, and validates what it describes. Never throws except when offline. */
export async function planVisual(llm: LLM, s: Speaker, question: string, answer: string): Promise<Visual | null> {
  const system = `You add an optional picture to a helper's answer${s.audience === 'child' ? ' for a young child' : ''}. Decide whether ONE simple picture would clearly help understand THIS answer, and if so describe it.
${MENU}
Use kind "none" when a picture would not clearly help: chit-chat, opinions, advice, feelings, plans, schedules, recipes, lists of ideas, anything about the family's own calendar or chores, or when you are not sure of the facts.
Only use facts and numbers that are correct and match the answer. Labels are 1 to 4 words; notes and caption at most 12 words; title at most 6 words. Use one emoji per item. Fill every field; use "" , 0, false or [] for fields the chosen kind does not use.`;
  let raw: any;
  try {
    raw = await llm.json(system, `Question: ${question.slice(0, 500)}\n\nAnswer: ${answer.slice(0, 1500)}`, PLAN_SCHEMA, { fast: true });
  } catch (e) {
    if (isOffline(e)) throw e;
    return null;
  }
  const v = cleanVisual(raw);
  return v && consistent(v, `${question}\n${answer}`) ? v : null;
}

// ---- consistency: a picture whose numbers contradict the answer is worse than no picture ----
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fourth: 4, fourths: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6, eighth: 8, eighths: 8, tenth: 10, tenths: 10 };
const N = String.raw`(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
const toNum = (s: string) => (/^\d+$/.test(s) ? Number(s) : WORDS[s.toLowerCase()]);
function pairs(text: string, re: RegExp): [number, number][] {
  return [...text.matchAll(re)].map((m) => [toNum(m[1]), toNum(m[2])] as [number, number]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}
const mentions = (text: string, n: number) => new RegExp(String.raw`(^|[^\d])${n}([^\d]|$)`).test(text)
  || Object.entries(WORDS).some(([w, v]) => v === n && new RegExp(String.raw`\b${w}\b`, 'i').test(text));

/** For pictures built on exact numbers (fractions, groups), the numbers must match the ones in the conversation. */
export function consistent(v: Visual, text: string): boolean {
  if (v.kind === 'fraction') {
    const said = [...pairs(text, new RegExp(String.raw`\b${N}\s*(?:/|out of|of the|of)\s*${N}\b`, 'gi'))];
    if (said.length) return said.some(([a, b]) => a === v.shaded && b === v.parts);
    return mentions(text, v.parts) && mentions(text, v.shaded) && v.shaded !== v.parts;
  }
  if (v.kind === 'groups') {
    const said = pairs(text, new RegExp(String.raw`\b${N}\s*(?:x|×|\*|times|groups? of|lots of|rows of)\s*${N}\b`, 'gi'));
    if (said.length) return said.some(([a, b]) => (a === v.groups && b === v.each) || (a === v.each && b === v.groups));
    return mentions(text, v.groups) && mentions(text, v.each);
  }
  return true;
}

// ---- validation: everything the app draws passes through here ----
// eslint-disable-next-line no-control-regex
const txt = (v: unknown, max: number) => (typeof v === 'string'
  ? v.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  : '');
const safeTxt = (v: unknown, max: number) => {
  const t = txt(v, max);
  return /https?:|www\.|@[a-z0-9-]+\./i.test(t) ? '' : t;
};
const EMOJI = /\p{Extended_Pictographic}(️)?(‍\p{Extended_Pictographic}️?)*/u;
const emo = (v: unknown) => (typeof v === 'string' ? (v.match(EMOJI)?.[0] ?? '') : '');
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : NaN) as number;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const inRange = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;

export function cleanVisual(raw: any): Visual | null {
  if (!raw || typeof raw !== 'object' || !VISUAL_KINDS.includes(raw.kind)) return null;
  const title = safeTxt(raw.title, 60);
  const caption = safeTxt(raw.caption, 140);
  const items: any[] = Array.isArray(raw.items) ? raw.items.slice(0, 8) : [];
  switch (raw.kind as Visual['kind']) {
    case 'fraction': {
      const parts = int(raw.parts, 2, 12);
      const shaded = int(raw.shaded, 0, 12);
      if (!inRange(parts, 2, 12) || !inRange(shaded, 0, parts)) return null;
      return { kind: 'fraction', title, caption, parts, shaded, emoji: emo(raw.emoji) };
    }
    case 'groups': {
      const groups = int(raw.groups, 1, 10);
      const each = int(raw.each, 1, 12);
      const emoji = emo(raw.emoji) || emo(items[0]?.emoji);
      if (!inRange(groups, 1, 10) || !inRange(each, 1, 12) || groups * each > 60 || !emoji) return null;
      return { kind: 'groups', title, caption, groups, each, emoji };
    }
    case 'numberline': {
      let from = num(raw.from);
      let to = num(raw.to);
      let step = num(raw.step);
      const rawMarks = items.map((i) => ({ value: num(i?.value), label: safeTxt(i?.label, 20) })).filter((m) => Number.isFinite(m.value));
      let rawJumps = (Array.isArray(raw.jumps) ? raw.jumps : []).slice(0, 8)
        .map((j: any) => ({ from: num(j?.from), to: num(j?.to), label: safeTxt(j?.label, 12) }))
        .filter((j: { from: number; to: number }) => Number.isFinite(j.from) && Number.isFinite(j.to) && j.from !== j.to);
      // The model often lists the numbers but forgets the range: derive it from them (whole-number lines only).
      const values = [...rawMarks.map((m) => m.value), ...rawJumps.flatMap((j: { from: number; to: number }) => [j.from, j.to])];
      if (!(to > from) || !(step > 0)) {
        if (values.length < 2 || !values.every(Number.isInteger)) return null;
        from = Math.min(0, Math.min(...values));
        to = Math.max(...values) + 1;
        step = 1;
        while ((to - from) / step > 20) step = step === 1 ? 2 : step === 2 ? 5 : step * 2;
        to = Math.ceil(to / step) * step;
      }
      if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from) || !(step > 0) || (to - from) / step > 20 + 1e-9) return null;
      const within = (n: number) => Number.isFinite(n) && n >= from && n <= to;
      const marks = rawMarks.filter((m) => within(m.value)).slice(0, 10);
      // Evenly spaced marks with no hops given ("7, 6, 5, 4") are counting on or back: draw them as hops.
      if (!rawJumps.length && marks.length >= 2 && marks.length <= 9) {
        const d = marks[1].value - marks[0].value;
        if (d !== 0 && marks.every((m, i) => i === 0 || m.value - marks[i - 1].value === d)) {
          rawJumps = marks.slice(1).map((m, i) => ({ from: marks[i].value, to: m.value, label: `${d > 0 ? '+' : '−'}${Math.abs(d)}` }));
        }
      }
      const jumps = rawJumps.filter((j: { from: number; to: number }) => within(j.from) && within(j.to));
      return { kind: 'numberline', title, caption, from, to, step, marks, jumps };
    }
    case 'compare': {
      const list = items.map((i) => ({ label: safeTxt(i?.label, 30), value: num(i?.value), emoji: emo(i?.emoji) }))
        .filter((i) => i.label && Number.isFinite(i.value) && i.value >= 0 && i.value < 1e15);
      if (list.length < 2 || !list.some((i) => i.value > 0)) return null;
      return { kind: 'compare', title, caption, unit: safeTxt(raw.unit, 30), items: list };
    }
    case 'steps': {
      const list = items.map((i) => ({ label: safeTxt(i?.label, 40), emoji: emo(i?.emoji) })).filter((i) => i.label);
      if (list.length < 2) return null;
      return { kind: 'steps', title, caption, cycle: raw.cycle === true, items: list };
    }
    case 'parts': {
      const list = items.map((i) => ({ label: safeTxt(i?.label, 30), note: safeTxt(i?.note, 80), emoji: emo(i?.emoji) })).filter((i) => i.label);
      if (list.length < 2) return null;
      return { kind: 'parts', title, caption, emoji: emo(raw.emoji), items: list };
    }
    case 'timeline': {
      const list = items.map((i) => ({ when: safeTxt(i?.when, 30), label: safeTxt(i?.label, 40), emoji: emo(i?.emoji) })).filter((i) => i.label && i.when);
      if (list.length < 2) return null;
      return { kind: 'timeline', title, caption, items: list };
    }
  }
  return null;
}
