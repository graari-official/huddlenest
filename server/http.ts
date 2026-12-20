import type { Context } from 'hono';
import { z } from 'zod';
import { isDate } from './time.ts';

export interface Member {
  id: number;
  name: string;
  role: 'parent' | 'kid' | 'kiosk';
  color: string;
  emoji: string;
}
export type Env = { Variables: { member: Member; deviceId: number | null; sessionId: number } };
export type Ctx = Context<Env>;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

export async function body<T extends z.ZodTypeAny>(c: Ctx, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    fail(400, 'Expected a JSON body');
  }
  return schema.parse(json);
}
export const idParam = (c: Ctx, name = 'id') => {
  const n = Number(c.req.param(name));
  if (!Number.isInteger(n) || n < 1) fail(400, 'Bad id');
  return n;
};

export const DateStr = z.string().refine(isDate, 'Expected a date like 2026-11-15');
export const TimeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a time like 15:30');
export const Emoji = z.string().trim().min(1).max(16);
export const COLORS = ['tomato', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'] as const;

// ---- Live updates: the server tells every open app which areas changed ----
type Listener = (topic: string) => void;
const listeners = new Set<Listener>();
export const subscribe = (l: Listener) => (listeners.add(l), () => listeners.delete(l));
export const emit = (...topics: string[]) => {
  for (const t of topics) for (const l of listeners) l(t);
};
