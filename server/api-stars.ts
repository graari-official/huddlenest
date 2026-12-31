import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, getMeta, run, tx } from './db.ts';
import { isParent, requireAuth, requireParent } from './auth.ts';
import { type Ctx, DateStr, Emoji, type Env, body, emit, fail, idParam } from './http.ts';
import { addDays, diffDays, mondayOf, today, weekday } from './time.ts';
import { notify, parentIds } from './push.ts';

export const stars = new Hono<Env>();
stars.use('*', requireAuth);

export const balanceOf = (memberId: number) =>
  get<{ b: number }>('SELECT COALESCE(SUM(delta),0) AS b FROM ledger WHERE member_id=?', memberId)!.b;
const post = (memberId: number, delta: number, kind: string, note: string, refId: number | null, actorId: number | null) =>
  run('INSERT INTO ledger(member_id,delta,kind,note,ref_id,actor_id) VALUES(?,?,?,?,?,?)', memberId, delta, kind, note, refId, actorId);
const kid = (id: number) =>
  get<any>(`SELECT * FROM members WHERE id=? AND archived=0 AND role='kid'`, id) ?? fail(404, 'No such kid');

/** Days in a row (ending today, or yesterday if today is still open) with at least one chore done. */
export function streakOf(memberId: number, now = today()): number {
  const days = all<{ day: string }>(
    'SELECT DISTINCT day FROM completions WHERE member_id=? AND day<=? ORDER BY day DESC LIMIT 400', memberId, now,
  ).map((r) => r.day);
  let expect = days[0] === now ? now : addDays(now, -1);
  let n = 0;
  for (const d of days) {
    if (d !== expect) break;
    n++;
    expect = addDays(expect, -1);
  }
  return n;
}

// ---- Family quest: everyone's chore stars add up toward one shared goal ----
function questProgress(q: any): number {
  const r = get<{ s: number }>(
    `SELECT COALESCE(SUM(delta),0) AS s FROM ledger WHERE kind IN ('chore','chore_undo','bonus') AND created_at >= ?
       AND (? IS NULL OR created_at <= ?)`, q.created_at, q.completed_at, q.completed_at)!;
  return Math.max(0, r.s);
}
function checkQuest() {
  const q = get<any>('SELECT * FROM quests WHERE completed_at IS NULL ORDER BY id DESC LIMIT 1');
  if (q && questProgress(q) >= q.target) {
    run(`UPDATE quests SET completed_at=datetime('now') WHERE id=?`, q.id);
    emit('quest');
  }
}
const questJson = (q: any) => q && {
  id: q.id, title: q.title, emoji: q.emoji, target: q.target,
  progress: Math.min(q.target, questProgress(q)), completedAt: q.completed_at,
};

// ---- Chores ----
const ChoreIn = z.object({
  title: z.string().trim().min(1).max(80), emoji: Emoji, points: z.number().int().min(0).max(100),
  freq: z.enum(['daily', 'weekly', 'once']), days: z.array(z.number().int().min(0).max(6)).max(7).nullable().default(null),
  dueOn: DateStr.nullable().default(null), // one-time chores only: the day it first shows; it stays until done
  memberIds: z.array(z.number().int()).min(1, 'Pick who does this chore').max(30),
});
export const periodFor = (chore: any, date: string) =>
  chore.freq === 'once' ? 'once' : chore.freq === 'weekly' ? mondayOf(date) : date;
export const isDue = (chore: any, date: string) =>
  chore.freq === 'once' ? date >= chore.due_on
    : chore.freq === 'weekly' || !chore.days || chore.days.split(',').map(Number).includes(weekday(date));

const assignedTo = (choreId: number): number[] => all<any>(
  'SELECT cm.member_id FROM chore_members cm JOIN members m ON m.id=cm.member_id AND m.archived=0 WHERE chore_id=?', choreId,
).map((r) => r.member_id);
/** A one-time chore is finished once everyone it is for has done it. */
const finished = (memberIds: number[], doneBy: number[]) => memberIds.length > 0 && memberIds.every((m) => doneBy.includes(m));

stars.get('/chores', (c) => {
  const date = DateStr.parse(c.req.query('date') ?? today());
  const chores = all<any>('SELECT * FROM chores WHERE archived=0 ORDER BY freq, id');
  return c.json(chores.map((ch) => {
    const memberIds = assignedTo(ch.id);
    const done = all<any>('SELECT member_id, day FROM completions WHERE chore_id=? AND period=?', ch.id, periodFor(ch, date));
    // One-time chores leave a kid's list the day after they did it, and leave the app once everyone has.
    const doneEarlier: number[] = ch.freq === 'once' ? done.filter((r) => r.day < date).map((r) => r.member_id) : [];
    return {
      id: ch.id, title: ch.title, emoji: ch.emoji, points: ch.points, freq: ch.freq,
      days: ch.days ? ch.days.split(',').map(Number) : null, dueOn: ch.due_on, due: isDue(ch, date),
      memberIds, doneBy: done.map((r) => r.member_id), doneEarlier,
    };
  }).filter((ch) => !finished(ch.memberIds, ch.doneEarlier)));
});

function saveChore(id: number | null, b: z.infer<typeof ChoreIn>): number {
  return tx(() => {
    const days = b.freq === 'daily' && b.days && b.days.length && b.days.length < 7 ? [...new Set(b.days)].sort().join(',') : null;
    const dueOn = b.freq === 'once' ? b.dueOn ?? today() : null;
    if (id) {
      const old = get<any>('SELECT due_on FROM chores WHERE id=?', id);
      // Everyone did it and a parent picks a new day: that is a new round, so it can be done (and earn stars) again.
      if (dueOn && old && old.due_on !== dueOn) {
        const doneBy = all<any>(`SELECT member_id FROM completions WHERE chore_id=? AND period='once'`, id).map((r) => r.member_id);
        if (finished(assignedTo(id), doneBy)) run(`UPDATE completions SET period='once:' || id WHERE chore_id=? AND period='once'`, id);
      }
      run('UPDATE chores SET title=?,emoji=?,points=?,freq=?,days=?,due_on=? WHERE id=?', b.title, b.emoji, b.points, b.freq, days, dueOn, id);
    } else id = run('INSERT INTO chores(title,emoji,points,freq,days,due_on) VALUES(?,?,?,?,?,?)', b.title, b.emoji, b.points, b.freq, days, dueOn);
    run('DELETE FROM chore_members WHERE chore_id=?', id);
    for (const m of new Set(b.memberIds)) {
      kid(m);
      run('INSERT INTO chore_members(chore_id,member_id) VALUES(?,?)', id, m);
    }
    return id;
  });
}
stars.post('/chores', requireParent, async (c) => {
  const id = saveChore(null, await body(c, ChoreIn));
  emit('chores');
  return c.json({ id });
});
stars.patch('/chores/:id', requireParent, async (c) => {
  saveChore(idParam(c), await body(c, ChoreIn));
  emit('chores');
  return c.json({ ok: true });
});
stars.delete('/chores/:id', requireParent, (c) => {
  run('UPDATE chores SET archived=1 WHERE id=?', idParam(c)); // history and stars stay
  emit('chores');
  return c.json({ ok: true });
});

stars.post('/chores/:id/done', async (c) => {
  const id = idParam(c);
  const me = c.get('member');
  const b = await body(c, z.object({ memberId: z.number().int(), done: z.boolean(), date: DateStr.optional() }));
  const now = today();
  const date = b.date ?? now;
  if (me.role === 'kiosk') {
    if (getMeta('kiosk.tick') === '0') fail(403, 'Ticking chores is turned off on the kitchen display');
    if (date !== now) fail(403, 'You can only tick today’s chores');
  } else if (!isParent(c)) {
    if (b.memberId !== me.id) fail(403, 'You can only tick your own chores');
    if (date !== now) fail(403, 'You can only tick today’s chores');
  } else if (date > now || diffDays(now, date) > 14) fail(400, 'Pick a day in the last two weeks');
  const ch = get<any>('SELECT * FROM chores WHERE id=? AND archived=0', id) ?? fail(404, 'That chore is gone');
  if (!get('SELECT 1 FROM chore_members WHERE chore_id=? AND member_id=?', id, b.memberId)) fail(400, 'That chore is not theirs');
  // A parent can tick any day (catching up); kids and the kitchen display only what is due today.
  if (b.done && !isParent(c) && !isDue(ch, date)) fail(400, 'That chore is not for today');
  const period = periodFor(ch, date);
  tx(() => {
    const existing = get<any>('SELECT id FROM completions WHERE chore_id=? AND member_id=? AND period=?', id, b.memberId, period);
    if (b.done && !existing) {
      const cid = run('INSERT INTO completions(chore_id,member_id,period,day) VALUES(?,?,?,?)', id, b.memberId, period, date);
      if (ch.points) post(b.memberId, ch.points, 'chore', ch.title, cid, me.id || null);
    } else if (!b.done && existing) {
      // Completion ids get reused after a delete, so older ticks (and their undos) can share this ref_id.
      // Take back only what is still outstanding for this kid: earlier tick/undo pairs cancel out.
      const earned = Math.max(0, get<{ d: number }>(
        `SELECT COALESCE(SUM(delta),0) AS d FROM ledger WHERE kind IN ('chore','chore_undo') AND ref_id=? AND member_id=?`,
        existing.id, b.memberId)!.d);
      if (!isParent(c) && balanceOf(b.memberId) < earned) fail(409, 'Those stars are already spent. Ask a parent to undo it.');
      run('DELETE FROM completions WHERE id=?', existing.id);
      if (earned) post(b.memberId, -earned, 'chore_undo', `Undo: ${ch.title}`, existing.id, me.id || null);
    }
  });
  checkQuest();
  emit('chores', 'stars');
  return c.json({ balance: balanceOf(b.memberId) });
});

// ---- Stars ----
stars.get('/stars', (c) => {
  const now = today();
  const kids = all<any>(`SELECT id FROM members WHERE role='kid' AND archived=0 ORDER BY id`);
  const active = get<any>('SELECT * FROM quests WHERE completed_at IS NULL ORDER BY id DESC LIMIT 1');
  const lastDone = get<any>(`SELECT * FROM quests WHERE completed_at >= datetime('now','-3 days') ORDER BY completed_at DESC LIMIT 1`);
  return c.json({
    kids: kids.map((k) => ({
      memberId: k.id,
      balance: balanceOf(k.id),
      streak: streakOf(k.id, now),
      weekEarned: get<{ s: number }>(
        `SELECT COALESCE(SUM(l.delta),0) AS s FROM ledger l WHERE l.member_id=? AND l.kind IN ('chore','chore_undo','bonus')
           AND l.created_at >= datetime('now','-7 days')`, k.id)!.s,
    })),
    quest: questJson(active) ?? null,
    questCelebration: questJson(lastDone) ?? null,
  });
});

stars.get('/ledger', (c) => {
  const memberId = Number(c.req.query('memberId'));
  if (!isParent(c) && memberId !== c.get('member').id) fail(403, 'You can only see your own stars');
  return c.json(all(
    `SELECT l.id, l.delta, l.kind, l.note, l.created_at AS createdAt, a.name AS actor
     FROM ledger l LEFT JOIN members a ON a.id=l.actor_id WHERE l.member_id=? ORDER BY l.id DESC LIMIT 60`, memberId));
});

stars.post('/stars/adjust', requireParent, async (c) => {
  const b = await body(c, z.object({
    memberId: z.number().int(), delta: z.number().int().min(-500).max(500).refine((n) => n !== 0),
    note: z.string().trim().min(1).max(80),
  }));
  kid(b.memberId);
  if (b.delta < 0 && balanceOf(b.memberId) + b.delta < 0) fail(409, 'That would take the balance below zero');
  post(b.memberId, b.delta, b.delta > 0 ? 'bonus' : 'penalty', b.note, null, c.get('member').id);
  checkQuest();
  emit('stars');
  return c.json({ balance: balanceOf(b.memberId) });
});

stars.post('/quest', requireParent, async (c) => {
  const b = await body(c, z.object({ title: z.string().trim().min(1).max(60), emoji: Emoji, target: z.number().int().min(1).max(100000) }));
  run('DELETE FROM quests WHERE completed_at IS NULL');
  run('INSERT INTO quests(title,emoji,target) VALUES(?,?,?)', b.title, b.emoji, b.target);
  emit('quest', 'stars');
  return c.json({ ok: true });
});
stars.delete('/quest', requireParent, (c) => {
  run('DELETE FROM quests WHERE completed_at IS NULL');
  emit('quest', 'stars');
  return c.json({ ok: true });
});

// ---- Rewards: a kid asks, the stars are held, a parent approves or the stars come back ----
const RewardIn = z.object({ title: z.string().trim().min(1).max(60), emoji: Emoji, cost: z.number().int().min(1).max(100000) });
const redemptionRows = (c: Ctx, where: string, ...p: (string | number)[]) =>
  all(
    `SELECT r.id, r.member_id AS memberId, r.title, r.emoji, r.cost, r.status, r.created_at AS createdAt, r.decided_at AS decidedAt
     FROM redemptions r WHERE ${where} ${isParent(c) ? '' : `AND r.member_id=${c.get('member').id}`} ORDER BY r.id DESC LIMIT 40`, ...p);

stars.get('/rewards', (c) => c.json({
  rewards: all('SELECT id, title, emoji, cost FROM rewards WHERE archived=0 ORDER BY cost, id'),
  pending: redemptionRows(c, `r.status='pending'`),
  recent: redemptionRows(c, `r.status<>'pending' AND r.created_at >= datetime('now','-30 days')`),
}));
stars.post('/rewards', requireParent, async (c) => {
  const b = await body(c, RewardIn);
  const id = run('INSERT INTO rewards(title,emoji,cost) VALUES(?,?,?)', b.title, b.emoji, b.cost);
  emit('rewards');
  return c.json({ id });
});
stars.patch('/rewards/:id', requireParent, async (c) => {
  const b = await body(c, RewardIn);
  run('UPDATE rewards SET title=?,emoji=?,cost=? WHERE id=?', b.title, b.emoji, b.cost, idParam(c));
  emit('rewards');
  return c.json({ ok: true });
});
stars.delete('/rewards/:id', requireParent, (c) => {
  run('UPDATE rewards SET archived=1 WHERE id=?', idParam(c));
  emit('rewards');
  return c.json({ ok: true });
});

stars.post('/rewards/:id/redeem', async (c) => {
  const me = c.get('member');
  const b = await body(c, z.object({ memberId: z.number().int() }));
  if (!isParent(c) && b.memberId !== me.id) fail(403, 'You can only spend your own stars');
  kid(b.memberId);
  const rw = get<any>('SELECT * FROM rewards WHERE id=? AND archived=0', idParam(c)) ?? fail(404, 'That reward is gone');
  tx(() => {
    if (balanceOf(b.memberId) < rw.cost) fail(409, 'Not enough stars yet. Keep going!');
    const rid = run('INSERT INTO redemptions(reward_id,member_id,title,emoji,cost) VALUES(?,?,?,?,?)', rw.id, b.memberId, rw.title, rw.emoji, rw.cost);
    post(b.memberId, -rw.cost, 'reward', rw.title, rid, me.id);
  });
  emit('rewards', 'stars');
  const who = get<any>('SELECT name FROM members WHERE id=?', b.memberId)!.name;
  void notify(parentIds().filter((id) => id !== me.id), 'rewards', { title: `${who} wants ${rw.emoji} ${rw.title}`, body: `${rw.cost} stars are on hold. Tap to answer.`, url: '/#/today', tag: 'rewards' });
  return c.json({ ok: true });
});

stars.post('/redemptions/:id/decide', async (c) => {
  const me = c.get('member');
  const b = await body(c, z.object({ decision: z.enum(['approve', 'deny', 'cancel']) }));
  const r = get<any>('SELECT * FROM redemptions WHERE id=?', idParam(c)) ?? fail(404, 'That request is gone');
  if (b.decision === 'cancel' ? r.member_id !== me.id && !isParent(c) : !isParent(c)) fail(403, 'Only a parent can do that');
  tx(() => {
    const changed = get<any>(
      `UPDATE redemptions SET status=?, decided_by=?, decided_at=datetime('now') WHERE id=? AND status='pending' RETURNING id`,
      b.decision === 'approve' ? 'approved' : b.decision === 'deny' ? 'denied' : 'cancelled', me.id, r.id);
    if (!changed) fail(409, 'That request was already decided');
    if (b.decision !== 'approve') post(r.member_id, r.cost, 'refund', `Stars back: ${r.title}`, r.id, me.id);
  });
  emit('rewards', 'stars');
  if (b.decision !== 'cancel') {
    void notify([r.member_id], 'rewards', b.decision === 'approve'
      ? { title: `Yes! ${r.emoji} ${r.title}`, body: 'A parent approved your reward.', url: '/#/stars', tag: 'rewards' }
      : { title: `Not this time: ${r.title}`, body: 'Your stars are back in your balance.', url: '/#/stars', tag: 'rewards' });
  }
  return c.json({ ok: true });
});
