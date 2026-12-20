// Saved assistant chats: each person's own, private to them (kids' questions also go to the parents' log, as before).
// The chat a request belongs to is also the model's memory of the conversation, so reopening a chat
// days later carries on where it left off. Without a selected chat it behaves like the old in-RAM store.
import { memoryConversation, type ConversationStore, type Turn } from '../assistant/src/index.ts';
import { all, get, run } from './db.ts';

const MAX_TURNS = 8;        // pairs of turns the model is given back (same as before)
const KEEP_DAYS = 90;       // chats untouched this long are deleted
const KEEP_CHATS = 50;      // per person

const ram = memoryConversation({ maxTurns: MAX_TURNS });
/** speaker id → the saved chat this request belongs to (set by the API for the length of one request). */
const current = new Map<string, number>();
/** speaker id → what the engine recorded as the assistant's side of the last turn. */
const lastTurn = new Map<string, string>();

export const chatStore: ConversationStore = {
  get(speakerId) {
    const chatId = current.get(speakerId);
    if (chatId === undefined) return ram.get(speakerId);
    const rows = all<any>(
      `SELECT role, text, context FROM assistant_messages WHERE chat_id=? ORDER BY id DESC LIMIT ?`, chatId, MAX_TURNS * 2 + 2,
    ).reverse();
    const turns: Turn[] = [];
    for (let i = 0; i < rows.length - 1; i++) {
      // Only complete pairs the engine itself kept (blocked or failed answers have no context).
      if (rows[i].role === 'user' && rows[i + 1].role === 'assistant' && rows[i + 1].context) {
        turns.push({ role: 'user', content: rows[i].text }, { role: 'assistant', content: rows[i + 1].context.slice(0, 1500) });
        i++;
      }
    }
    return turns.slice(-MAX_TURNS);
  },
  add(speakerId, user, assistant) {
    lastTurn.set(speakerId, assistant);
    if (!current.has(speakerId)) ram.add(speakerId, user, assistant);
  },
  clear(speakerId) {
    current.delete(speakerId);
    ram.clear(speakerId);
  },
};

export const ownChat = (memberId: number, chatId: number) =>
  get<any>('SELECT * FROM assistant_chats WHERE id=? AND member_id=?', chatId, memberId);

/** Use an existing chat of this person's, or start a new one titled after the first question. */
export function openChat(memberId: number, chatId: number | null, firstMessage: string): number | null {
  if (chatId !== null) return ownChat(memberId, chatId) ? chatId : null;
  const title = firstMessage.replace(/\s+/g, ' ').trim().slice(0, 80);
  const id = run('INSERT INTO assistant_chats(member_id,title) VALUES(?,?)', memberId, title);
  prune(memberId);
  return id;
}

export function beginTurn(speakerId: string, chatId: number) {
  current.set(speakerId, chatId);
  lastTurn.delete(speakerId);
}
export function endTurn(speakerId: string) {
  current.delete(speakerId);
}

export interface Extra {
  actions?: unknown[]; flag?: string | null; sources?: unknown; visual?: unknown; remembered?: unknown; error?: string;
}
/** Saves one question and its answer; returns the answer's id (drafts on it can later be marked as added). */
export function saveTurn(chatId: number, speakerId: string, question: string, answer: string, extra: Extra): number {
  const context = lastTurn.get(speakerId) ?? null;
  lastTurn.delete(speakerId);
  run('INSERT INTO assistant_messages(chat_id,role,text) VALUES(?,?,?)', chatId, 'user', question);
  const id = run('INSERT INTO assistant_messages(chat_id,role,text,context,extra) VALUES(?,?,?,?,?)',
    chatId, 'assistant', answer, context, JSON.stringify(extra));
  run(`UPDATE assistant_chats SET updated_at=datetime('now') WHERE id=?`, chatId);
  return id;
}

function prune(memberId: number) {
  run(`DELETE FROM assistant_chats WHERE updated_at < datetime('now', ?)`, `-${KEEP_DAYS} days`);
  run(`DELETE FROM assistant_chats WHERE member_id=? AND id NOT IN
       (SELECT id FROM assistant_chats WHERE member_id=? ORDER BY updated_at DESC, id DESC LIMIT ?)`, memberId, memberId, KEEP_CHATS);
}

export const listChats = (memberId: number) => all<any>(
  `SELECT c.id, c.title, c.updated_at AS updatedAt, (SELECT COUNT(*) FROM assistant_messages m WHERE m.chat_id=c.id AND m.role='user') AS questions
   FROM assistant_chats c WHERE c.member_id=? AND EXISTS (SELECT 1 FROM assistant_messages m WHERE m.chat_id=c.id)
   ORDER BY c.updated_at DESC, c.id DESC`, memberId);

export const chatMessages = (chatId: number) => all<any>(
  'SELECT id, role, text, extra, done FROM assistant_messages WHERE chat_id=? ORDER BY id', chatId,
).map((m) => ({
  id: m.id, role: m.role, text: m.text,
  ...(m.extra ? JSON.parse(m.extra) : {}),
  done: m.done ? m.done.split(',').map(Number) : [],
}));
