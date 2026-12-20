// What an optional module (modules/<name>/server/index.ts) may use from Huddlenest. Keep this list stable:
// modules live in their own repos and import only from here (plus `hono` and `zod`, which the host provides).
// This file must never import ./modules.ts: modules are loaded with top-level await and that would be a cycle.
import type { Hono } from 'hono';
import type { Env, Member } from './http.ts';

export { all, get, run, tx, getMeta, setMeta } from './db.ts';
export { isParent, requireAuth, requireParent } from './auth.ts';
export { DateStr, TimeStr, body, emit, fail, idParam } from './http.ts';
export type { Ctx, Env, Member } from './http.ts';
export { memberNamed, membersIn, people } from './names.ts';
export { addDays, diffDays, today } from './time.ts';

/** Handed to a module's assistantFacts: who is asking, and helpers that word things like the rest of the context. */
export interface FactsContext {
  member: Pick<Member, 'id' | 'name' | 'role'>;
  parent: boolean;
  /** Family-local date, YYYY-MM-DD. */
  today: string;
  /** Member ids → "Mom, Ava" (current members only). */
  who: (ids: number[]) => string;
  /** 2026-12-20 → "Sun 2026-12-20". */
  day: (d: string) => string;
}

export interface ServerModule {
  /** Stable id, used to remember which of this module's migrations have run. Never change it. */
  id: string;
  /** SQL, applied once each, in order, after Huddlenest's own migrations. Append only; never edit an applied one. */
  migrations?: string[];
  /** API routes, mounted under /api. Protect them with requireAuth / requireParent. */
  routes?: Hono<Env>;
  /** Extra "METHOD /api/path" patterns the kitchen display may call (it is refused everything else). */
  kioskMay?: RegExp[];
  /** How the assistant's instructions name what this module shows it, e.g. { kid: 'trips', parent: 'trips (who is away when)' }. */
  assistantSees?: { kid: string; parent: string };
  /** A block of context for the assistant, limited to what this person may see in the app. Null for nothing. */
  assistantFacts?: (ctx: FactsContext) => string | null;
}
export const defineModule = (m: ServerModule): ServerModule => m;
