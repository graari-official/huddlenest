// Public types of the assistant engine. Nothing here knows about Huddlenest: a host app plugs in
// the model, tools, context, memory storage and web search through these interfaces.

export type Audience = 'adult' | 'child';
export type Safety = 'ok' | 'sensitive' | 'unsafe';
export type Flag = 'sensitive' | 'blocked' | null;
export type Awaitable<T> = T | Promise<T>;

/** Who is talking. `id` must be stable: it keys conversation and memory. */
export interface Speaker {
  id: string;
  name: string;
  audience: Audience;
  /** How to describe them to the model, e.g. "a parent". Optional. */
  label?: string;
}

export interface Turn { role: 'user' | 'assistant'; content: string }

/** Any OpenAI-compatible chat model (Ollama, LM Studio, llama.cpp server, a hosted API). */
export interface LLM {
  /** One structured answer, constrained to a JSON schema. `fast` skips the model's private reasoning. */
  json(system: string, user: string, schema: object, opts?: { fast?: boolean }): Promise<unknown>;
  /** A streamed plain-text answer. Returns the whole text. */
  stream(system: string, turns: Turn[], message: string, onToken: (t: string) => void, signal?: AbortSignal): Promise<string>;
}

/**
 * Something the assistant can DRAFT for the person to confirm (an event, a list item, a ticket...).
 * Tools never change anything themselves: the host shows the drafts and the person confirms them
 * through the host's own, permission-checked actions.
 */
export interface Tool<D = unknown> {
  /** Short id, used by the message sorter, e.g. "event". Must not be "chat". */
  name: string;
  /** One line telling the sorter when this tool applies. */
  when: string;
  /** Who may use it. Default: everyone. */
  audiences?: Audience[];
  /** Turn the request into drafts. Return [] when nothing sensible can be drafted (the engine then just chats). */
  draft(req: ToolRequest): Promise<D[]>;
  /** The sentence shown above the drafts. */
  reply(drafts: D[], speaker: Speaker): string;
  /** A short note kept in the conversation so follow-ups make sense, e.g. "[Drafted event: Dentist on 2026-12-01]". */
  note?(drafts: D[]): string;
}
export interface ToolRequest { message: string; turns: Turn[]; speaker: Speaker; llm: LLM; transcript: (turns: Turn[]) => string }

export interface WebResult { title: string; url: string; snippet: string }
export interface SearchProvider { search(query: string): Promise<WebResult[]> }

/** A remembered fact. ownerId null = shared with everyone who uses this assistant. */
export interface Memory { id: number; ownerId: string | null; text: string; createdAt: string; usedAt: string | null }
export interface MemoryStore {
  /** The speaker's own memories plus shared ones. */
  forSpeaker(speakerId: string): Awaitable<Memory[]>;
  add(ownerId: string | null, text: string, source: string): Awaitable<Memory>;
  remove(id: number): Awaitable<void>;
  touch(ids: number[]): Awaitable<void>;
  /** Keep only the `keep` most recently used/created memories of this owner. */
  prune(ownerId: string, keep: number): Awaitable<void>;
}

/** Short-term conversation (the last few turns), so follow-up questions work. */
export interface ConversationStore {
  get(speakerId: string): Turn[];
  add(speakerId: string, user: string, assistant: string): void;
  clear(speakerId: string): void;
}

export type WebMode = 'auto' | 'on' | 'off';
import type { Visual } from './visuals.ts';
export type { Visual };

/** What the engine streams back while answering. */
export type AssistantEvent =
  | { type: 'status'; state: 'thinking' | 'drafting' | 'searching' | 'drawing' }
  /** How the message was sorted, sent before anything is answered (always "ok" for adults). */
  | { type: 'sorted'; safety: Safety }
  | { type: 'token'; t: string }
  | { type: 'actions'; tool: string; drafts: unknown[] }
  | { type: 'sources'; query: string; results: { title: string; url: string; site: string }[] }
  | { type: 'visual'; visual: Visual }
  | { type: 'remembered'; saved: { id: number; text: string; shared: boolean }[]; forgotten: number[] }
  | { type: 'done'; flag: Flag };

export interface ChatResult {
  answer: string;
  flag: Flag;
  intent: string;
  safety: Safety;
  searched: boolean;
  drafts: unknown[];
  visual: Visual | null;
}
