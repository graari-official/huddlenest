import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { all, get, getMeta, run, setMeta } from './db.ts';
import { requireAuth, requireParent } from './auth.ts';
import { EventIn } from './api-calendar.ts';
import { isOffline } from '../assistant/src/index.ts';
import { normaliseSites } from '../assistant/src/index.ts';
import { hub, kidSites, kidsWeb, memories, memberIdOf, memoryOn, speakerOf, usable } from './assistant.ts';
import { searchConfigured, searchEnabled } from './search.ts';
import { type Env, body, emit, fail } from './http.ts';
import { aiConfig, aiStatus } from './llm.ts';
import { assistantName, memberNamed, people } from './names.ts';
import { notify, parentIds } from './push.ts';
import { type Extra, beginTurn, chatMessages, endTurn, listChats, openChat, ownChat, saveTurn } from './chats.ts';

export const assistantApi = new Hono<Env>();
assistantApi.use('*', requireAuth);

// The name goes into the AI's instructions, so it is a short plain name and nothing else. '' = no name.
const AssistantName = z.string().trim().transform((s) => s.replace(/ +/g, ' ')).pipe(
  z.string().max(24, 'Keep the name to 24 characters').regex(/^$|^\p{L}[\p{L}\p{M}\p{N} .'’-]*$/u, 'Use a plain name: letters, numbers, spaces, dots, hyphens and apostrophes'));

assistantApi.get('/assistant', async (c) => {
  const me = c.get('member');
  const status = await aiStatus();
  return c.json({
    name: assistantName(),
    enabled: usable(me),
    online: status.ok && !!aiConfig().model,
    model: aiConfig().model,
    memory: memoryOn(speakerOf(me)),
    web: me.role === 'parent' ? searchEnabled() : usable(me) && kidsWeb(),
    ...(me.role === 'parent' ? {
      kidsEnabled: getMeta('assistant.kids') !== '0', kidNote: getMeta('assistant.kid_note') ?? '', webSearch: getMeta('assistant.web') === '1', webAvailable: searchConfigured(),
      memoryParents: getMeta('assistant.memory_parents') !== '0', memoryKids: getMeta('assistant.memory_kids') !== '0',
      kidsWeb: getMeta('assistant.web_kids') === '1', kidSites: kidSites(),
    } : {}),
  });
});

assistantApi.put('/assistant/settings', requireParent, async (c) => {
  const b = await body(c, z.object({
    kidsEnabled: z.boolean(), kidNote: z.string().trim().max(500), webSearch: z.boolean().optional(),
    memoryParents: z.boolean().optional(), memoryKids: z.boolean().optional(),
    kidsWeb: z.boolean().optional(), kidSites: z.array(z.string().max(200)).max(20).optional(),
    name: AssistantName.optional(),
  }));
  if (b.name) {
    const clash = memberNamed(b.name);
    if (clash !== null) fail(409, `${b.name} is already a name for ${people().find((p) => p.id === clash)!.name}`);
  }
  let sites: string[] | undefined;
  if (b.kidSites !== undefined) {
    try {
      sites = normaliseSites(b.kidSites);
    } catch (e: any) {
      fail(400, e.message);
    }
  }
  if (b.kidsWeb !== undefined) setMeta('assistant.web_kids', b.kidsWeb ? '1' : '0');
  if (sites) setMeta('assistant.kid_sites', sites.join('\n'));
  if (b.webSearch !== undefined) setMeta('assistant.web', b.webSearch ? '1' : '0');
  if (b.memoryParents !== undefined) setMeta('assistant.memory_parents', b.memoryParents ? '1' : '0');
  if (b.memoryKids !== undefined) setMeta('assistant.memory_kids', b.memoryKids ? '1' : '0');
  setMeta('assistant.kids', b.kidsEnabled ? '1' : '0');
  setMeta('assistant.kid_note', b.kidNote);
  if (b.name !== undefined && b.name !== assistantName()) {
    setMeta('assistant.name', b.name);
    emit('settings'); // open pages show the new name, menu included
  }
  return c.json({ ok: true });
});

assistantApi.post('/assistant/reset', (c) => {
  hub.reset(speakerOf(c.get('member')).id);
  return c.json({ ok: true });
});

// ---- Saved chats: each person sees only their own ----
assistantApi.get('/assistant/chats', (c) => c.json(listChats(c.get('member').id)));
assistantApi.get('/assistant/chats/:id', (c) => {
  const chat = ownChat(c.get('member').id, Number(c.req.param('id'))) ?? fail(404, 'No such chat');
  return c.json({ id: chat.id, title: chat.title, messages: chatMessages(chat.id) });
});
assistantApi.delete('/assistant/chats/:id', (c) => {
  const chat = ownChat(c.get('member').id, Number(c.req.param('id'))) ?? fail(404, 'No such chat');
  run('DELETE FROM assistant_chats WHERE id=?', chat.id);
  return c.json({ ok: true });
});
/** A draft in a saved answer was added, so reopening the chat shows it as done (and it is not added twice). */
assistantApi.post('/assistant/messages/:id/done', async (c) => {
  const { index } = await body(c, z.object({ index: z.number().int().min(0).max(20) }));
  const m = get<any>(
    `SELECT m.id, m.done FROM assistant_messages m JOIN assistant_chats ch ON ch.id=m.chat_id
     WHERE m.id=? AND ch.member_id=? AND m.role='assistant'`, Number(c.req.param('id')), c.get('member').id) ?? fail(404, 'No such message');
  const done = new Set<number>(m.done ? m.done.split(',').map(Number) : []);
  done.add(index);
  run('UPDATE assistant_messages SET done=? WHERE id=?', [...done].sort((a, b) => a - b).join(','), m.id);
  return c.json({ ok: true });
});

// ---- What the kids asked: parents only. Every question is kept (90 days), but only flagged ones (sensitive or
// not answered) ask for a parent's attention; "seen" just tidies that list. Rows are never deleted here. ----
const iso = (t: string | null) => (t ? t.replace(' ', 'T') + 'Z' : null);
const LOG_COLS = `id, member_id AS memberId, question, answer, flag, search, created_at AS createdAt, seen_at AS seenAt, seen_by AS seenBy`;
const logJson = (r: any) => ({ ...r, createdAt: iso(r.createdAt), seenAt: iso(r.seenAt) });
const LOG_PAGE = 30;
const LOG_VIEWS: Record<string, string> = {
  new: 'flag IS NOT NULL AND seen_at IS NULL', // needs a look
  seen: 'flag IS NOT NULL AND seen_at IS NOT NULL', // flagged, already looked at
  all: '1', // everything the child asked
};

/** Without `member`: the latest 100 from everyone. With it: one child's questions in `view` (new, seen or all), 30 at a time. */
assistantApi.get('/assistant/log', requireParent, (c) => {
  const member = c.req.query('member');
  if (!member) return c.json(all<any>(`SELECT ${LOG_COLS} FROM assistant_log ORDER BY id DESC LIMIT 100`).map(logJson));
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER;
  const where = LOG_VIEWS[c.req.query('view') ?? 'new'] ?? fail(400, 'Unknown view');
  const rows = all<any>(`SELECT ${LOG_COLS} FROM assistant_log WHERE member_id=? AND ${where} AND id<? ORDER BY id DESC LIMIT ${LOG_PAGE + 1}`, Number(member), before);
  return c.json({ rows: rows.slice(0, LOG_PAGE).map(logJson), more: rows.length > LOG_PAGE });
});
/** Per child: flagged questions still to look at, flagged ones already looked at, and everything they asked. */
assistantApi.get('/assistant/log/summary', requireParent, (c) =>
  c.json(all<any>(
    `SELECT member_id AS memberId, SUM(${LOG_VIEWS.new}) AS unseen, SUM(${LOG_VIEWS.seen}) AS seen, COUNT(*) AS total
     FROM assistant_log GROUP BY member_id`,
  )),
);
/** Mark questions as seen (or back to new): a list of ids, or every flagged question still new for one child up to `upTo`. */
assistantApi.post('/assistant/log/seen', requireParent, async (c) => {
  const b = await body(c, z.object({
    ids: z.array(z.number().int()).max(200).optional(),
    memberId: z.number().int().optional(),
    upTo: z.number().int().optional(),
    seen: z.boolean().default(true),
  }).refine((x) => x.ids?.length || x.memberId !== undefined, 'Say which questions'));
  const me = c.get('member').id;
  const set = b.seen ? `seen_at=datetime('now'), seen_by=${Number(me)}` : 'seen_at=NULL, seen_by=NULL';
  const only = b.seen ? 'seen_at IS NULL' : 'seen_at IS NOT NULL';
  let n = 0;
  if (b.ids?.length) {
    for (const id of b.ids) { run(`UPDATE assistant_log SET ${set} WHERE id=? AND ${only}`, id); n += changed(); }
  } else {
    run(`UPDATE assistant_log SET ${set} WHERE member_id=? AND id<=? AND flag IS NOT NULL AND ${only}`, b.memberId!, b.upTo ?? Number.MAX_SAFE_INTEGER);
    n = changed();
  }
  emit('assistant');
  return c.json({ ok: true, changed: n });
});
const changed = () => Number(get<{ n: number }>('SELECT changes() AS n')!.n);

// ---- Memory: what the assistant remembers ----
const memJson = (m: { id: number; ownerId: string | null; text: string; createdAt: string; usedAt: string | null }) => ({
  id: m.id, text: m.text, shared: m.ownerId === null, memberId: memberIdOf(m.ownerId),
  createdAt: m.createdAt.replace(' ', 'T') + 'Z', usedAt: m.usedAt ? m.usedAt.replace(' ', 'T') + 'Z' : null,
});
assistantApi.get('/assistant/memories', (c) => {
  const me = c.get('member');
  const list = me.role === 'parent' ? memories.all() : memories.forSpeaker(speakerOf(me).id);
  return c.json(list.map(memJson));
});
assistantApi.post('/assistant/memories', async (c) => {
  const me = c.get('member');
  const b = await body(c, z.object({ text: z.string().trim().min(3).max(200), shared: z.boolean().default(false), memberId: z.number().int().optional() }));
  if (me.role !== 'parent' && (b.shared || (b.memberId !== undefined && b.memberId !== me.id))) fail(403, 'Only a parent can add memories for others');
  const owner = b.shared ? null : speakerOf({ id: b.memberId ?? me.id, name: '', role: 'parent' }).id;
  if (owner && !get('SELECT 1 FROM members WHERE id=? AND archived=0', memberIdOf(owner))) fail(404, 'No such person');
  return c.json(memJson(memories.add(owner, b.text, 'manual')));
});
assistantApi.delete('/assistant/memories/:id', (c) => {
  const me = c.get('member');
  const m = memories.get(Number(c.req.param('id'))) ?? fail(404, 'Already forgotten');
  if (me.role !== 'parent' && m.ownerId !== speakerOf(me).id) fail(403, 'Only a parent can remove that');
  memories.remove(m.id);
  return c.json({ ok: true });
});

// A kid cannot change the calendar, so a drafted event goes to the parents' Inbox for approval.
assistantApi.post('/assistant/request-event', async (c) => {
  const me = c.get('member');
  if (!usable(me)) fail(403, 'The helper is turned off');
  const { event: e } = await body(c, z.object({ event: EventIn }));
  if (get<{ n: number }>(`SELECT COUNT(*) AS n FROM suggestions WHERE status='pending' AND email_id IS NULL`)!.n >= 30)
    fail(429, 'There are already lots of requests waiting. Ask a parent to check the Inbox.');
  run('INSERT INTO suggestions(email_id,data) VALUES(NULL,?)', JSON.stringify({
    title: e.title, date: e.date, endDate: e.endDate, allDay: e.allDay, startTime: e.startTime, endTime: e.endTime,
    location: e.location, notes: e.notes, memberIds: e.memberIds, freq: e.freq, interval: e.interval, byday: e.byday, until: e.until,
    requestedBy: me.name,
  }));
  emit('inbox');
  void notify(parentIds().filter((id) => id !== me.id), 'inbox', { title: `${me.name} asked to add: ${e.title}`, body: 'Tap to check it in the Inbox.', url: '/#/inbox', tag: 'inbox' });
  return c.json({ ok: true });
});

const busy = new Set<number>();

assistantApi.post('/assistant/chat', async (c) => {
  const me = c.get('member');
  if (!usable(me)) fail(403, 'The helper is turned off');
  const { message, web, chatId: askedChat } = await body(c, z.object({
    message: z.string().trim().min(1).max(1000), web: z.enum(['auto', 'on']).default('auto'),
    chatId: z.number().int().positive().nullable().default(null), // null starts a new saved chat
  }));
  if (busy.has(me.id)) fail(429, 'One question at a time. Wait for the answer to finish.');
  const chatId = openChat(me.id, askedChat, message) ?? fail(404, 'That chat was deleted. Start a new one.');
  busy.add(me.id);
  const kid = me.role === 'kid';
  const speaker = speakerOf(me);
  const abort = new AbortController();

  return streamSSE(c, async (stream) => {
    stream.onAbort(() => abort.abort());
    const send = (event: string, data: unknown) => stream.writeSSE({ event, data: JSON.stringify(data) });
    let answer = '';
    let flag: 'sensitive' | 'blocked' | null = null;
    let searchedFor: string | null = null;
    let partial = ''; // what reached the screen, in case the answer is stopped or breaks off
    let failed = false;
    const extra: Extra = {};
    beginTurn(speaker.id, chatId);
    try {
      await send('chat', { chatId });
      const r = await hub.chat({ speaker, message, web, signal: abort.signal }, async (e) => {
        if (e.type === 'status') await send('status', { state: e.state });
        else if (e.type === 'sorted') flag = e.safety === 'unsafe' ? 'blocked' : e.safety === 'sensitive' ? 'sensitive' : null;
        else if (e.type === 'token') { partial += e.t; await send('token', { t: e.t }); }
        else if (e.type === 'actions') {
          extra.actions = [...(extra.actions ?? []), ...e.drafts];
          await send('actions', { actions: e.drafts });
        }
        else if (e.type === 'sources') {
          searchedFor = e.query;
          extra.sources = { query: e.query, results: e.results };
          await send('sources', { query: e.query, results: e.results });
        }
        else if (e.type === 'visual') { extra.visual = e.visual; await send('visual', { visual: e.visual }); }
        else if (e.type === 'remembered') {
          extra.remembered = { saved: e.saved, forgotten: e.forgotten };
          await send('remembered', { saved: e.saved, forgotten: e.forgotten });
        }
        else if (e.type === 'done') await send('done', { flag: e.flag });
      });
      answer = r.answer;
      flag = r.flag;
      extra.flag = flag;
      // Saved to the person's own chat history (stopped or failed answers are not).
      if (!abort.signal.aborted && (answer.trim() || extra.actions?.length)) {
        const messageId = saveTurn(chatId, speaker.id, message, answer, extra);
        await send('saved', { chatId, messageId });
      }
    } catch (e: any) {
      failed = !abort.signal.aborted;
      if (failed) {
        const offline = isOffline(e);
        if (!offline) console.error('Assistant error:', e);
        await send('error', { message: offline ? 'The home AI isn’t answering right now. Try again in a moment.' : 'Something went wrong. Try asking again.' }).catch(() => {});
      }
    } finally {
      endTurn(speaker.id);
      busy.delete(me.id);
      // Every question a child asks goes to the parents' log, also when the answer was stopped or failed, with
      // whatever the child got to see. (Parents' chats are only in their own history.)
      if (kid) {
        const shown = answer || (partial ? `${partial} (stopped here)` : failed ? '(no answer: the AI was not available)' : '(stopped before an answer)');
        run('INSERT INTO assistant_log(member_id,question,answer,flag,search) VALUES(?,?,?,?,?)', me.id, message, shown, flag, searchedFor);
        run(`DELETE FROM assistant_log WHERE created_at < datetime('now','-90 days')`);
        emit('assistant');
      }
    }
  });
});
