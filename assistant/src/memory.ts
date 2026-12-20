// Long-term memory: after each message the assistant may save lasting facts the person stated, and later it
// brings the relevant ones into its answers. Only the person's OWN words are ever read here: never web
// results or the assistant's replies, so nothing from a website can plant a memory.
import { isOffline } from './llm.ts';
import type { LLM, Memory, Speaker } from './types.ts';

const STOP = new Set('the and for with that this from what when where which who how are was were you your our out about have has had not but can will just they them their there then than into onto also very more most some any all each every one two its it’s it\'s i’m i\'m'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)));
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function overlap(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

/** Picks which memories to show the model for this message: relevant ones first, then the most recent, up to `max`. */
export function pickMemories(mems: Memory[], message: string, max = 12): Memory[] {
  if (mems.length <= max) return mems;
  const q = words(message);
  const recency = (m: Memory) => m.usedAt ?? m.createdAt;
  return [...mems]
    .map((m) => ({ m, s: overlap(q, words(m.text)) + (m.ownerId === null ? 0.5 : 0) }))
    .sort((a, b) => b.s - a.s || recency(b.m).localeCompare(recency(a.m)))
    .slice(0, max)
    .map((x) => x.m);
}

/** Cheap pre-check so most plain questions ("what are black holes?") never cost a memory call. */
export const mightHoldFacts = (message: string) =>
  /\b(i|i'm|i’m|im|me|my|mine|we|we're|we’re|our|us|remember|forget|prefer|prefers|love|loves|hate|hates|like|likes|allergic|allergy|favou?rite|always|never|usually|birthday|born|years old|is called|named)\b/i.test(message);

/** Things that must never be stored, whatever the model says. */
const FORBIDDEN = /(https?:\/\/|www\.|@[a-z0-9-]+\.[a-z]{2,}|\b\d{6,}\b|\bpass(word|code)\b|\bpin\b|\b\d+\s+\w+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|court|ct)\b)/i;
const CHILD_FORBIDDEN = /\b(school|teacher|street|address|lives? (in|on|at)|phone|sad|scared|lonely|bull(y|ied|ying)|hurt|sick|ill|doctor|medicine|divorce|fight)\b/i;

const LEARN_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['save', 'forget'],
  properties: {
    save: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'family'], properties: { text: { type: 'string' }, family: { type: 'boolean' } } } },
    forget: { type: 'array', items: { type: 'integer' } },
  },
};

export interface Learned { save: { text: string; shared: boolean }[]; forget: number[] }

/** Decides what (if anything) to remember from what the person just wrote. */
export async function learn(llm: LLM, speaker: Speaker, message: string, known: Memory[]): Promise<Learned> {
  const empty: Learned = { save: [], forget: [] };
  if (!mightHoldFacts(message)) return empty;
  const child = speaker.audience === 'child';
  const system = `You keep the long-term memory of a helper. Read what ${speaker.name}${speaker.label ? ` (${speaker.label})` : ''} just wrote and decide what is worth remembering for future conversations.
Save only lasting facts that ${speaker.name} states about themselves, their family, the people and pets in their life, their preferences, routines and important dates${child ? '' : ', and health facts such as allergies'}, or things they explicitly ask you to remember. Write each as one short third-person sentence that names who it is about, for example "${speaker.name} prefers appointments before noon." Use the names they use.
Do not save: questions, one-off plans or tasks (a calendar handles those), anything you only guessed, secrets such as passwords or account numbers, addresses or phone numbers, or anything already remembered below unless it changed.
${child ? `${speaker.name} is a child: only save harmless likes, interests, hobbies, favourites and goals. Never save where they live, their school or teacher, other people's surnames, or anything about feelings, health, worries or family problems.\n` : ''}family: true only when ${speaker.name} asks for it to be remembered for the whole family or for everyone; otherwise false.${child ? ' For a child it is always false.' : ''}
forget: the numbers of remembered items below that ${speaker.name} asks you to forget, or that what they just said replaces (for example a new favourite).
Most messages contain nothing worth saving. Then return {"save": [], "forget": []}. Save at most 3 items.`;
  const list = known.slice(0, 40).map((m) => `[${m.id}] ${m.text}`).join('\n');
  let raw: any;
  try {
    raw = await llm.json(system, `Already remembered:\n${list || '(nothing yet)'}\n\nWhat ${speaker.name} just wrote: ${message.slice(0, 1000)}`, LEARN_SCHEMA, { fast: true });
  } catch (e) {
    if (isOffline(e)) throw e;
    return empty;
  }
  const knownNorm = new Map(known.map((m) => [norm(m.text), m.id]));
  const knownIds = new Set(known.map((m) => m.id));
  const forget = (Array.isArray(raw?.forget) ? raw.forget : []).filter((id: unknown): id is number => Number.isInteger(id) && knownIds.has(id as number));
  const save: Learned['save'] = [];
  for (const s of Array.isArray(raw?.save) ? raw.save.slice(0, 3) : []) {
    const text = typeof s?.text === 'string' ? s.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (text.length < 6 || FORBIDDEN.test(text) || (child && CHILD_FORBIDDEN.test(text))) continue;
    const dup = knownNorm.get(norm(text));
    if (dup !== undefined && !forget.includes(dup)) continue; // already known
    // Near-duplicate of something we keep (and are not replacing): skip.
    const w = words(text);
    if (known.some((m) => !forget.includes(m.id) && overlap(w, words(m.text)) >= Math.max(3, Math.ceil(w.size * 0.8)))) continue;
    save.push({ text, shared: !child && s?.family === true });
  }
  return { save, forget };
}
