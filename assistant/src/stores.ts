// Ready-made stores. Hosts can use these or supply their own (any database) through the interfaces in types.ts.
import type { DatabaseSync } from 'node:sqlite';
import type { ConversationStore, Memory, MemoryStore, Turn } from './types.ts';

/** Keeps the last few turns per speaker in RAM; forgotten on restart or after `idleMinutes`. */
export function memoryConversation(opts: { maxTurns?: number; idleMinutes?: number } = {}): ConversationStore {
  const convos = new Map<string, { turns: Turn[]; at: number }>();
  const idle = (opts.idleMinutes ?? 30) * 60_000;
  const get = (id: string) => {
    const c = convos.get(id);
    if (!c || Date.now() - c.at > idle) {
      convos.delete(id);
      return [];
    }
    return c.turns;
  };
  return {
    get,
    add(id, user, assistant) {
      const turns = [...get(id), { role: 'user' as const, content: user }, { role: 'assistant' as const, content: assistant.slice(0, 1500) }];
      convos.set(id, { turns: turns.slice(-(opts.maxTurns ?? 8)), at: Date.now() });
    },
    clear: (id) => void convos.delete(id),
  };
}

/** Long-term memory in SQLite (node:sqlite). Creates its own table if missing; safe to share a database with the host. */
/** A synchronous MemoryStore (node:sqlite is synchronous), plus a few helpers for admin screens. */
export interface SqliteMemory extends MemoryStore {
  forSpeaker(speakerId: string): Memory[];
  add(ownerId: string | null, text: string, source: string): Memory;
  remove(id: number): void;
  touch(ids: number[]): void;
  prune(ownerId: string, keep: number): void;
  all(): Memory[];
  byOwner(ownerId: string | null): Memory[];
  get(id: number): Memory | undefined;
}
export function sqliteMemory(db: DatabaseSync, table = 'assistant_memories'): SqliteMemory {
  if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error('Bad table name');
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
    id INTEGER PRIMARY KEY,
    owner TEXT,
    text TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'chat',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS ${table}_owner ON ${table}(owner);`);
  const cols = `id, owner AS ownerId, text, created_at AS createdAt, used_at AS usedAt`;
  const rows = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as unknown as Memory[];
  return {
    forSpeaker: (id) => rows(`SELECT ${cols} FROM ${table} WHERE owner IS NULL OR owner=? ORDER BY id DESC`, id),
    all: () => rows(`SELECT ${cols} FROM ${table} ORDER BY id DESC`),
    byOwner: (owner) => (owner === null ? rows(`SELECT ${cols} FROM ${table} WHERE owner IS NULL ORDER BY id DESC`) : rows(`SELECT ${cols} FROM ${table} WHERE owner=? ORDER BY id DESC`, owner)),
    get: (id) => rows(`SELECT ${cols} FROM ${table} WHERE id=?`, id)[0],
    add(owner, text, source) {
      const id = Number(db.prepare(`INSERT INTO ${table}(owner,text,source) VALUES(?,?,?)`).run(owner, text, source).lastInsertRowid);
      return rows(`SELECT ${cols} FROM ${table} WHERE id=?`, id)[0];
    },
    remove: (id) => void db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id),
    touch(ids) {
      const s = db.prepare(`UPDATE ${table} SET used_at=datetime('now') WHERE id=?`);
      for (const id of ids) s.run(id);
    },
    prune(owner, keep) {
      db.prepare(`DELETE FROM ${table} WHERE owner=? AND id NOT IN (SELECT id FROM ${table} WHERE owner=? ORDER BY COALESCE(used_at, created_at) DESC, id DESC LIMIT ?)`).run(owner, owner, keep);
    },
  };
}
