import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, getMeta, run, setMeta, tx } from './db.ts';
import { isParent, requireAuth, requireParent } from './auth.ts';
import { EventIn, insertEvent } from './api-calendar.ts';
import { Emoji, type Env, body, emit, fail, idParam } from './http.ts';
import { aiConfig, aiStatus, quickAdd } from './llm.ts';
import { listFolders, mailConfig, syncMail } from './mail.ts';
import { encrypt } from './secrets.ts';
import { notify } from './push.ts';
import { mentionedIds } from './mentions.ts';

export const misc = new Hono<Env>();
misc.use('*', requireAuth);

// ---- Lists ----
misc.get('/lists', (c) => {
  const items = all<any>(
    `SELECT id, list_id AS listId, text, done, added_by AS addedBy FROM list_items
     WHERE done=0 OR done_at >= datetime('now','-2 days') ORDER BY done, id`);
  return c.json(all<any>('SELECT id, title, emoji FROM lists ORDER BY position, id').map((l) => ({
    ...l, items: items.filter((i) => i.listId === l.id).map((i) => ({ ...i, done: !!i.done })),
  })));
});
const ListIn = z.object({ title: z.string().trim().min(1).max(40), emoji: Emoji });
misc.post('/lists', requireParent, async (c) => {
  const b = await body(c, ListIn);
  const id = run('INSERT INTO lists(title,emoji,position) VALUES(?,?,(SELECT COALESCE(MAX(position),0)+1 FROM lists))', b.title, b.emoji);
  emit('lists');
  return c.json({ id });
});
misc.patch('/lists/:id', requireParent, async (c) => {
  const b = await body(c, ListIn);
  run('UPDATE lists SET title=?, emoji=? WHERE id=?', b.title, b.emoji, idParam(c));
  emit('lists');
  return c.json({ ok: true });
});
misc.delete('/lists/:id', requireParent, (c) => {
  run('DELETE FROM lists WHERE id=?', idParam(c));
  emit('lists');
  return c.json({ ok: true });
});
misc.post('/lists/:id/items', async (c) => {
  const b = await body(c, z.object({ text: z.string().trim().min(1).max(120) }));
  const listId = idParam(c);
  if (!get('SELECT 1 FROM lists WHERE id=?', listId)) fail(404, 'That list is gone');
  const id = run('INSERT INTO list_items(list_id,text,added_by) VALUES(?,?,?)', listId, b.text, c.get('member').id || null);
  emit('lists');
  return c.json({ id });
});
misc.patch('/items/:id', async (c) => {
  const b = await body(c, z.object({ done: z.boolean().optional(), text: z.string().trim().min(1).max(120).optional() }));
  const id = idParam(c);
  if (!get('SELECT 1 FROM list_items WHERE id=?', id)) fail(404, 'That item is gone');
  if (b.done !== undefined) run(`UPDATE list_items SET done=?, done_at=CASE WHEN ? THEN datetime('now') END WHERE id=?`, b.done ? 1 : 0, b.done ? 1 : 0, id);
  if (b.text) run('UPDATE list_items SET text=? WHERE id=?', b.text, id);
  emit('lists');
  return c.json({ ok: true });
});
misc.delete('/items/:id', (c) => {
  const id = idParam(c);
  if (!get('SELECT 1 FROM list_items WHERE id=?', id)) fail(404, 'That item is gone');
  run('DELETE FROM list_items WHERE id=?', id);
  emit('lists');
  return c.json({ ok: true });
});
misc.post('/lists/:id/clear-done', (c) => {
  run('DELETE FROM list_items WHERE list_id=? AND done=1', idParam(c));
  emit('lists');
  return c.json({ ok: true });
});

// ---- Family board ----
const REACTIONS = ['❤️', '👍', '😂', '🎉', '😮', '🙏'];
misc.get('/messages', (c) => {
  const rows = all<any>(
    `SELECT id, author_id AS authorId, body, pinned, created_at AS createdAt FROM messages
     WHERE pinned=1 OR id IN (SELECT id FROM messages ORDER BY id DESC LIMIT 80) ORDER BY id`);
  const reacts = all<any>('SELECT message_id AS messageId, member_id AS memberId, emoji FROM reactions');
  return c.json(rows.map((m) => ({
    ...m, pinned: !!m.pinned, createdAt: m.createdAt + 'Z',
    reactions: reacts.filter((r) => r.messageId === m.id).map((r) => ({ memberId: r.memberId, emoji: r.emoji })),
  })));
});
// Unread badge for the Board: messages from other people newer than the last one this person has seen.
const seenId = (memberId: number): number => {
  const r = get<{ last_id: number }>('SELECT last_id FROM board_seen WHERE member_id=?', memberId);
  if (r) return r.last_id;
  // First time (e.g. someone added later): start caught up rather than with the whole history unread.
  const max = get<{ m: number }>('SELECT COALESCE(MAX(id),0) AS m FROM messages')!.m;
  run('INSERT OR IGNORE INTO board_seen(member_id,last_id) VALUES(?,?)', memberId, max);
  return max;
};
misc.get('/messages/unread', (c) => {
  const me = c.get('member').id;
  return c.json({ n: get<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE id>? AND (author_id IS NULL OR author_id<>?)', seenId(me), me)!.n });
});
misc.post('/messages/seen', async (c) => {
  const b = await body(c, z.object({ lastId: z.number().int().min(0) }));
  const me = c.get('member').id;
  seenId(me);
  // Never past the newest real message, and never backwards.
  run(`UPDATE board_seen SET last_id=MAX(last_id, MIN(?, (SELECT COALESCE(MAX(id),0) FROM messages))) WHERE member_id=?`, b.lastId, me);
  return c.json({ ok: true });
});
misc.post('/messages', async (c) => {
  const b = await body(c, z.object({ body: z.string().trim().min(1).max(1000) }));
  const me = c.get('member');
  const id = run('INSERT INTO messages(author_id,body) VALUES(?,?)', me.id, b.body);
  emit('messages');
  const family = all<{ id: number; name: string }>('SELECT id, name FROM members WHERE archived=0');
  const mentioned = mentionedIds(b.body, family).filter((m) => m !== me.id);
  const others = family.map((m) => m.id).filter((m) => m !== me.id && !mentioned.includes(m));
  const preview = b.body.length > 120 ? b.body.slice(0, 117) + '…' : b.body;
  void notify(mentioned, 'mentions', { title: `${me.name} mentioned you`, body: preview, url: '/#/board', tag: 'board' });
  void notify(others, 'messages', { title: me.name, body: preview, url: '/#/board', tag: 'board' });
  return c.json({ id, mentioned });
});
misc.delete('/messages/:id', (c) => {
  const m = get<any>('SELECT * FROM messages WHERE id=?', idParam(c)) ?? fail(404, 'That message is gone');
  if (!isParent(c) && m.author_id !== c.get('member').id) fail(403, 'You can only delete your own messages');
  run('DELETE FROM messages WHERE id=?', m.id);
  emit('messages');
  return c.json({ ok: true });
});
misc.post('/messages/:id/pin', requireParent, async (c) => {
  const b = await body(c, z.object({ pinned: z.boolean() }));
  const id = idParam(c);
  if (!get('SELECT 1 FROM messages WHERE id=?', id)) fail(404, 'That message is gone');
  run('UPDATE messages SET pinned=? WHERE id=?', b.pinned ? 1 : 0, id);
  emit('messages');
  return c.json({ ok: true });
});
misc.post('/messages/:id/react', async (c) => {
  const b = await body(c, z.object({ emoji: z.enum(REACTIONS as [string, ...string[]]) }));
  const id = idParam(c);
  const me = c.get('member').id;
  if (!get('SELECT 1 FROM messages WHERE id=?', id)) fail(404, 'That message is gone');
  if (get('SELECT 1 FROM reactions WHERE message_id=? AND member_id=? AND emoji=?', id, me, b.emoji))
    run('DELETE FROM reactions WHERE message_id=? AND member_id=? AND emoji=?', id, me, b.emoji);
  else run('INSERT INTO reactions(message_id,member_id,emoji) VALUES(?,?,?)', id, me, b.emoji);
  emit('messages');
  return c.json({ ok: true });
});

// ---- Inbox: events the AI drafted from email, waiting for a parent ----
misc.get('/inbox', requireParent, (c) => {
  const counts = Object.fromEntries(all<any>('SELECT status, COUNT(*) AS n FROM emails GROUP BY status').map((r) => [r.status, r.n]));
  return c.json({
    suggestions: all<any>(
      `SELECT s.id, s.data, e.subject, e.sender, e.received_at AS receivedAt FROM suggestions s
       LEFT JOIN emails e ON e.id=s.email_id WHERE s.status='pending' ORDER BY json_extract(s.data,'$.date'), s.id`,
    ).map((s) => {
      const data = JSON.parse(s.data);
      return { ...s, data, subject: s.subject ?? (data.requestedBy ? `Asked by ${data.requestedBy}` : null) };
    }),
    failed: all<any>(`SELECT id, subject, error, attempts FROM emails WHERE status='failed' ORDER BY id DESC LIMIT 20`),
    mail: { ...mailConfig(), lastRun: getMeta('mail.last_run') ?? null, lastError: getMeta('mail.last_error') ?? null, counts },
  });
});
// The badge leaves out events marked "probably not for you"; they stay folded away in the Inbox.
misc.get('/inbox/count', (c) =>
  c.json({ n: isParent(c) ? get<{ n: number }>(`SELECT COUNT(*) AS n FROM suggestions WHERE status='pending' AND IFNULL(json_extract(data,'$.audience'),'')<>'other'`)!.n : 0 }));

misc.post('/suggestions/:id/approve', requireParent, async (c) => {
  const b = await body(c, z.object({ event: EventIn }));
  const s = get<any>(`SELECT * FROM suggestions WHERE id=? AND status='pending'`, idParam(c)) ?? fail(404, 'Already handled');
  tx(() => {
    const eventId = insertEvent(b.event, c.get('member').id, s.email_id);
    run(`UPDATE suggestions SET status='approved', event_id=? WHERE id=?`, eventId, s.id);
  });
  emit('inbox', 'events');
  return c.json({ ok: true });
});
misc.post('/suggestions/:id/dismiss', requireParent, (c) => {
  run(`UPDATE suggestions SET status='dismissed' WHERE id=? AND status='pending'`, idParam(c));
  emit('inbox');
  return c.json({ ok: true });
});
misc.post('/emails/retry', requireParent, (c) => {
  run(`UPDATE emails SET attempts=0, status='pending' WHERE status='failed'`);
  void syncMail();
  return c.json({ ok: true });
});

const MailIn = z.object({
  enabled: z.boolean(), host: z.string().trim().min(1).max(100), port: z.number().int().min(1).max(65535),
  user: z.string().trim().max(200), password: z.string().max(200).optional(), folder: z.string().trim().max(200),
});
misc.put('/mail', requireParent, async (c) => {
  const b = await body(c, MailIn);
  // The saved password only ever goes to the server it was entered for: pointing it elsewhere needs it typed again.
  const now = mailConfig();
  if (now.hasPassword && !b.password && (b.host !== now.host || b.user !== now.user)) {
    fail(400, 'Enter the mailbox password again when you change the mail server or address');
  }
  setMeta('mail.enabled', b.enabled ? '1' : '0');
  setMeta('mail.host', b.host);
  setMeta('mail.port', String(b.port));
  setMeta('mail.user', b.user);
  setMeta('mail.folder', b.folder);
  if (b.password) setMeta('mail.pass', encrypt(b.password.replace(/\s+/g, '')));
  emit('inbox');
  return c.json({ ok: true });
});
misc.post('/mail/folders', requireParent, async (c) => {
  try {
    return c.json({ folders: await listFolders() });
  } catch (e: any) {
    return fail(400, e?.authenticationFailed ? 'The mailbox refused that password' : `Could not connect: ${String(e?.message ?? e).slice(0, 150)}`);
  }
});
misc.post('/mail/sync', requireParent, async (c) => c.json(await syncMail()));

// ---- Local AI ----
misc.get('/ai', requireParent, async (c) => c.json({ ...aiConfig(), ...(await aiStatus()) }));
misc.put('/ai', requireParent, async (c) => {
  const b = await body(c, z.object({ baseUrl: z.string().trim().url().max(200), model: z.string().trim().max(100) }));
  setMeta('ai.base_url', b.baseUrl);
  setMeta('ai.model', b.model);
  return c.json({ ok: true });
});
misc.post('/quick-add', requireParent, async (c) => {
  const b = await body(c, z.object({ text: z.string().trim().min(2).max(500) }));
  try {
    const draft = await quickAdd(b.text);
    if (!draft) fail(422, 'I could not find a date in that. Try the form instead.');
    return c.json({ draft });
  } catch (e: any) {
    if (e?.status) throw e;
    return fail(503, 'The local AI is not answering right now. Use the form instead.');
  }
});
