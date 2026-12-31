import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const dataDir = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(process.env.DB_PATH || path.join(dataDir, 'hub.db'));
// Rollback journal + full sync rather than WAL: the data folder is a Windows bind mount, where WAL's
// shared-memory file is not reliable. One family's write volume doesn't need WAL.
db.exec('PRAGMA journal_mode=TRUNCATE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

const SCHEMA_V1 = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('parent','kid')),
  color TEXT NOT NULL,
  emoji TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  ics_token TEXT NOT NULL UNIQUE,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE devices (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  paired_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

-- Calendar. Times are family-local wall-clock; a repeating series is ONE row.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  all_day INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  end_date TEXT,
  start_time TEXT,
  end_time TEXT,
  freq TEXT CHECK (freq IN ('daily','weekly','monthly','yearly')),
  interval INTEGER NOT NULL DEFAULT 1,
  byday TEXT,
  until TEXT,
  driver_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
  email_id INTEGER REFERENCES emails(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX events_date ON events(date);
CREATE TABLE event_members (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, member_id)
);
CREATE TABLE event_skips (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  PRIMARY KEY (event_id, date)
);

CREATE TABLE chores (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '✨',
  points INTEGER NOT NULL DEFAULT 1,
  freq TEXT NOT NULL CHECK (freq IN ('daily','weekly')),
  days TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE chore_members (
  chore_id INTEGER NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  PRIMARY KEY (chore_id, member_id)
);
CREATE TABLE completions (
  id INTEGER PRIMARY KEY,
  chore_id INTEGER NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (chore_id, member_id, period)
);

-- Stars are an append-only ledger; a balance is always SUM(delta).
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  ref_id INTEGER,
  actor_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ledger_member ON ledger(member_id);

CREATE TABLE rewards (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🎁',
  cost INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE redemptions (
  id INTEGER PRIMARY KEY,
  reward_id INTEGER REFERENCES rewards(id) ON DELETE SET NULL,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  emoji TEXT NOT NULL,
  cost INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
  decided_at TEXT
);
CREATE TABLE quests (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🍕',
  target INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE lists (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '📝',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE list_items (
  id INTEGER PRIMARY KEY,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  added_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_at TEXT
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  author_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, member_id, emoji)
);

-- Email import: every email has its own status, keyed by Message-ID, so nothing is silently skipped.
CREATE TABLE emails (
  id INTEGER PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL DEFAULT '',
  sender TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','failed','ignored')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE TABLE suggestions (
  id INTEGER PRIMARY KEY,
  email_id INTEGER REFERENCES emails(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','dismissed')),
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// v2: kitchen-display sessions and push notifications.
const SCHEMA_V2 = `
ALTER TABLE sessions ADD COLUMN kiosk INTEGER NOT NULL DEFAULT 0;
CREATE TABLE push_subs (
  id INTEGER PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE push_prefs (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
CREATE TABLE push_sent (key TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')));
`;

// v3: what kids asked the assistant, so parents can look.
const SCHEMA_V3 = `
CREATE TABLE assistant_log (
  id INTEGER PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  flag TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// v4: was Travel (wallet, trips, trip segments). Moved to the trip-manager module, which creates those tables
// itself (CREATE TABLE IF NOT EXISTS, so databases that already ran this migration keep their data untouched).
// Kept as an empty step so the numbering of later migrations stays the same.
const SCHEMA_V4 = '';

// v5: the last Board message each person has seen, for the unread badge.
// Existing members start "caught up" so nobody opens the app to a badge for the whole history.
const SCHEMA_V5 = `
CREATE TABLE board_seen (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  last_id INTEGER NOT NULL DEFAULT 0
);
INSERT INTO board_seen(member_id, last_id) SELECT id, (SELECT COALESCE(MAX(id), 0) FROM messages) FROM members;
`;

// v6: what a child's question searched for (kids' web search), shown to parents in the log.
const SCHEMA_KIDSEARCH = `
ALTER TABLE assistant_log ADD COLUMN search TEXT;
`;

// v7: was "who is going on each trip" (trip_members). Moved to the trip-manager module, like v4.
const SCHEMA_TRIP_MEMBERS = '';

// v8: other names a person goes by (real names on tickets and emails, e.g. "Dad" is "Sam"), comma-separated.
// Only used to recognise who's who; the app always shows members.name.
const SCHEMA_ALIASES = `
ALTER TABLE members ADD COLUMN aliases TEXT NOT NULL DEFAULT '';
`;

// v9: saved assistant chats, per person and private to them. A message's `extra` is JSON (drafts, sources, picture,
// memory note, flag); `context` is what the model is given back as that turn; `done` lists drafts already added.
const SCHEMA_CHATS = `
CREATE TABLE assistant_chats (
  id INTEGER PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX assistant_chats_member ON assistant_chats(member_id, updated_at);
CREATE TABLE assistant_messages (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES assistant_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  text TEXT NOT NULL,
  context TEXT,
  extra TEXT,
  done TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX assistant_messages_chat ON assistant_messages(chat_id, id);
`;

// v10: a parent can mark a child's question as seen. It only tidies the parents' list; the row is kept
// (and still removed after 90 days like every other row).
const SCHEMA_LOG_SEEN = `
ALTER TABLE assistant_log ADD COLUMN seen_at TEXT;
ALTER TABLE assistant_log ADD COLUMN seen_by INTEGER REFERENCES members(id) ON DELETE SET NULL;
CREATE INDEX assistant_log_member ON assistant_log(member_id, seen_at, id);
`;

// v11: who school email is for. members.school is a child's school details as JSON (grade, class, teachers,
// clubs; parents only, `server/school.ts`). Each email keeps the AI's short summary, who it is for
// (audience: ours / school / other, for_ids: comma-separated member ids) and when a parent marked it read.
// summary_only: re-read an older email for its summary without drafting events again.
const SCHEMA_EMAIL_AUDIENCE = `
ALTER TABLE members ADD COLUMN school TEXT NOT NULL DEFAULT '';
ALTER TABLE emails ADD COLUMN summary TEXT;
ALTER TABLE emails ADD COLUMN audience TEXT;
ALTER TABLE emails ADD COLUMN for_ids TEXT NOT NULL DEFAULT '';
ALTER TABLE emails ADD COLUMN reviewed_at TEXT;
ALTER TABLE emails ADD COLUMN summary_only INTEGER NOT NULL DEFAULT 0;
`;

// v12: one-time chores (freq 'once'), shown from due_on until done. The allowed values of freq sit in a CHECK, which
// SQLite can't change in place. Swapping the column (not rebuilding the table) keeps chore_members and completions:
// dropping `chores` with foreign keys on would delete them too.
const SCHEMA_ONE_TIME_CHORES = `
ALTER TABLE chores ADD COLUMN freq_new TEXT NOT NULL DEFAULT 'daily' CHECK (freq_new IN ('daily','weekly','once'));
UPDATE chores SET freq_new = freq;
ALTER TABLE chores DROP COLUMN freq;
ALTER TABLE chores RENAME COLUMN freq_new TO freq;
ALTER TABLE chores ADD COLUMN due_on TEXT;
`;

export const MIGRATIONS = [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_KIDSEARCH, SCHEMA_TRIP_MEMBERS, SCHEMA_ALIASES, SCHEMA_CHATS, SCHEMA_LOG_SEEN, SCHEMA_EMAIL_AUDIENCE, SCHEMA_ONE_TIME_CHORES];

export function migrate(to = db, list = MIGRATIONS) {
  const { user_version: v } = to.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = v; i < list.length; i++) {
    to.exec('BEGIN');
    try {
      to.exec(list[i]);
      to.exec(`PRAGMA user_version = ${i + 1}`);
      to.exec('COMMIT');
    } catch (e) {
      to.exec('ROLLBACK');
      throw e;
    }
  }
}
migrate();

type P = string | number | null | bigint;
const cache = new Map<string, ReturnType<typeof db.prepare>>();
function stmt(sql: string) {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
}
export function all<T = any>(sql: string, ...p: P[]): T[] {
  return stmt(sql).all(...p) as T[];
}
export function get<T = any>(sql: string, ...p: P[]): T | undefined {
  return stmt(sql).get(...p) as T | undefined;
}
/** Runs a write; returns the new row id for inserts. */
export function run(sql: string, ...p: P[]): number {
  return Number(stmt(sql).run(...p).lastInsertRowid);
}
let depth = 0;
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

export function getMeta(key: string): string | undefined {
  return get<{ value: string }>('SELECT value FROM meta WHERE key=?', key)?.value;
}
export function setMeta(key: string, value: string | null) {
  if (value === null) run('DELETE FROM meta WHERE key=?', key);
  else run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value);
}
