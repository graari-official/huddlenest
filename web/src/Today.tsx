import { type ReactNode, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Mail, Pin, Plus, Lightbulb, RefreshCw } from 'lucide-react';
import { type EventDraft, type Occ, addDays, api, covers, fmt, nowIn, useApp } from './lib';
import { ChoreList, EventRow, QuestBar, type Redemption, useChores, useEvents, useInboxCount, useRewards, useStars } from './shared';
import { EventDetail, EventSheet, blankEvent } from './EventSheet';
import { Avatar, AvatarStack, Btn, IconBtn, SectionTitle, useBusy } from './ui';
import { Emoji } from './Emoji';
import { calendarSources } from './modules';
import type { CalendarSpan } from './sdk';
import { HISTORY, SCIENCE, WORDS, pick } from './learning';

export function Today() {
  const { me, isParent, today, tz, byId, go } = useApp();
  const tomorrow = addDays(today, 1);
  const events = useEvents(today, addDays(today, 6));
  const chores = useChores(today);
  const stars = useStars();
  const isKid = me.role === 'kid';
  const rewards = useRewards();
  const inbox = useInboxCount(isParent);
  const pinned = useQuery({ queryKey: ['messages'], queryFn: () => api<any[]>('GET', '/messages') });
  const [open, setOpen] = useState<Occ | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);

  const hour = nowIn(tz).hour;
  const hello = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const todays = events.data?.filter((o) => covers(o, today)) ?? [];
  const tomorrows = events.data?.filter((o) => covers(o, tomorrow)) ?? [];
  const later = events.data?.filter((o) => o.occDate > tomorrow).slice(0, 4) ?? [];
  const myStars = stars.data?.kids.find((k) => k.memberId === me.id);
  const notes = pinned.data?.filter((m) => m.pinned) ?? [];

  return (
    <div className="rise">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="font-medium text-muted">{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="text-3xl font-bold">{hello}, {me.name} <Emoji e={hour < 17 && hour >= 5 ? '☀️' : '🌙'} size={30} /></h1>
        </div>
        {myStars && (
          <button onClick={() => go('stars')} className="card flex shrink-0 items-center gap-3 px-4 py-2 text-left transition active:scale-95">
            <span className="tnum text-2xl font-bold"><Emoji e="⭐" size={24} /> {myStars.balance}</span>
            {myStars.streak > 1 && <span className="tnum text-sm font-semibold text-muted"><Emoji e="🔥" size={14} /> {myStars.streak} days</span>}
          </button>
        )}
      </header>

      {isParent && <QuickAdd onDraft={setDraft} onManual={() => setDraft(blankEvent(today, hour + 1))} />}

      {isParent && (inbox.data?.n ?? 0) > 0 && (
        <button onClick={() => go('inbox')} className="card mt-4 flex w-full items-center gap-3 p-4 text-left transition active:scale-[0.99]">
          <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent"><Mail size={20} /></span>
          <span className="flex-1 font-medium">{inbox.data!.n} event{inbox.data!.n > 1 ? 's' : ''} from email to check</span>
          <ChevronRight className="text-muted" />
        </button>
      )}
      {isParent && rewards.data?.pending.map((r) => <Approval key={r.id} r={r} />)}

      {isKid && <Learning />}

      <div className="mt-2 grid gap-x-6 lg:grid-cols-2">
        <section>
          <SectionTitle>Today</SectionTitle>
          <div className="card p-2">
            {todays.length ? todays.map((o) => <EventRow key={`${o.id}-${o.occDate}`} o={o} onClick={() => setOpen(o)} />)
              : <p className="px-3 py-5 text-center text-muted">{events.isLoading ? 'Loading…' : 'Nothing on the calendar today. Enjoy it!'}</p>}
          </div>
          {tomorrows.length > 0 && <>
            <SectionTitle>Tomorrow</SectionTitle>
            <div className="card p-2">{tomorrows.map((o) => <EventRow key={`${o.id}-${o.occDate}`} o={o} onClick={() => setOpen(o)} />)}</div>
          </>}
          {later.length > 0 && <>
            <SectionTitle action={<Btn small kind="ghost" onClick={() => go('calendar')}>Calendar <ChevronRight size={14} /></Btn>}>Coming up</SectionTitle>
            <div className="card p-2">
              {later.map((o) => (
                <div key={`${o.id}-${o.occDate}`} className="flex items-center">
                  <span className="w-12 shrink-0 text-center text-xs leading-tight font-semibold text-muted uppercase">{fmt(o.occDate, { weekday: 'short' })}<br /><span className="text-base text-ink">{+o.occDate.slice(8)}</span></span>
                  <div className="min-w-0 flex-1"><EventRow o={o} onClick={() => setOpen(o)} /></div>
                </div>
              ))}
            </div>
          </>}
        </section>

        <section>
          {isKid ? <>
            {stars.data?.quest && <><SectionTitle>Together</SectionTitle><QuestBar q={stars.data.quest} /></>}
            <SectionTitle>Your chores</SectionTitle>
            <div className="card p-2"><ChoreList kid={me} chores={chores.data ?? []} date={today} canTick /></div>
          </> : isParent && <ParentGlance />}
          {notes.length > 0 && <>
            <SectionTitle>Pinned</SectionTitle>
            <div className="space-y-2">
              {notes.map((n) => (
                <button key={n.id} onClick={() => go('board')} className="flex w-full gap-2 rounded-xl bg-note p-3 text-left">
                  <Pin size={16} className="mt-1 shrink-0 text-muted" />
                  <span className="whitespace-pre-wrap">{n.body}<span className="block text-xs font-medium text-muted">{byId(n.authorId)?.name}</span></span>
                </button>
              ))}
            </div>
          </>}
        </section>
      </div>
      {open && <EventDetail o={open} onClose={() => setOpen(null)} />}
      {draft && <EventSheet initial={draft} mode={{ kind: 'new' }} onClose={() => setDraft(null)} />}
    </div>
  );
}

// ---- Parents: only what needs them. Each section shows only when it has something in it. ----
type Span = CalendarSpan & { source: number };
interface HomeList { id: number; title: string; emoji: string; items: { id: number; text: string; done: boolean }[] }
interface LogSummary { memberId: number; unseen: number }
interface LogRow { id: number; memberId: number; question: string; flag: 'sensitive' | 'blocked' | null }

function ParentGlance() {
  const { today, byId, go } = useApp();
  const [openSpan, setOpenSpan] = useState<Span | null>(null);

  // Trips (or anything else a module puts on the calendar) under way or starting in the next 7 days.
  const end = addDays(today, 6);
  const spans: Span[] = calendarSources
    .flatMap((src, source) => src.useSpans().map((x) => ({ ...x, source })))
    .filter((t) => t.endDate >= today && t.startDate <= end)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const lists = useQuery({ queryKey: ['lists'], queryFn: () => api<HomeList[]>('GET', '/lists') });
  const withItems = (lists.data ?? []).map((l) => ({ ...l, open: l.items.filter((i) => !i.done) })).filter((l) => l.open.length > 0);

  // Kids' questions flagged for a parent (sensitive or not answered) that nobody has marked as seen.
  const summary = useQuery({ queryKey: ['assistant-log', 'summary'], queryFn: () => api<LogSummary[]>('GET', '/assistant/log/summary') });
  const waiting = (summary.data ?? []).filter((s) => (s.unseen ?? 0) > 0);
  const latest = useQueries({
    queries: waiting.map((s) => ({
      // Same key and shape as the first page on the AI management page, so they share the cache.
      queryKey: ['assistant-log', 'kid', s.memberId, 'new', 1],
      queryFn: () => api<{ rows: LogRow[]; more: boolean }>('GET', `/assistant/log?member=${s.memberId}&view=new`),
    })),
  });

  const range = (a: string, b: string) => a === b ? fmt(a, { weekday: 'short', month: 'short', day: 'numeric' })
    : `${fmt(a, { weekday: 'short', month: 'short', day: 'numeric' })} – ${fmt(b, { month: 'short', day: 'numeric' })}`;
  const Detail = openSpan ? calendarSources[openSpan.source]?.Detail : null;

  return <>
    {spans.length > 0 && <>
      <SectionTitle>Trips this week</SectionTitle>
      <div className="card p-2">
        {spans.map((t) => {
          const Icon = t.icon;
          const names = t.memberIds.map((id) => byId(id)?.name).filter(Boolean).join(', ');
          return (
            <button key={t.key} onClick={() => setOpenSpan(t)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-sunk active:scale-[0.99]">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Icon size={18} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t.title}</span>
                <span className="block truncate text-sm text-muted">
                  {t.startDate <= today ? t.summary(today) : `${range(t.startDate, t.endDate)}${names ? ` · ${names}` : ''}`}
                </span>
              </span>
              {t.memberIds.length > 0 && <AvatarStack members={t.memberIds.map(byId)} size={24} />}
            </button>
          );
        })}
      </div>
    </>}

    {withItems.length > 0 && <>
      <SectionTitle action={<Btn small kind="ghost" onClick={() => go('lists')}>Lists <ChevronRight size={14} /></Btn>}>Lists</SectionTitle>
      <div className="card p-2">
        {withItems.map((l) => (
          <button key={l.id} onClick={() => go('lists')} className="flex w-full items-start gap-3 rounded-xl p-2 text-left transition hover:bg-sunk active:scale-[0.99]">
            <Emoji e={l.emoji || '📝'} size={28} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2"><span className="font-semibold">{l.title}</span><span className="tnum text-sm text-muted">{l.open.length}</span></span>
              <span className="line-clamp-2 text-sm text-muted">{l.open.slice(0, 6).map((i) => i.text).join(', ')}{l.open.length > 6 ? ` and ${l.open.length - 6} more` : ''}</span>
            </span>
          </button>
        ))}
      </div>
    </>}

    {waiting.length > 0 && <>
      <SectionTitle action={<Btn small kind="ghost" onClick={() => go('ai')}>Review <ChevronRight size={14} /></Btn>}>Kids’ questions to look at</SectionTitle>
      <div className="card p-2">
        {waiting.map((s, i) => {
          const kid = byId(s.memberId);
          const row = latest[i]?.data?.rows[0];
          return (
            <button key={s.memberId} onClick={() => go('ai')} className="flex w-full items-start gap-3 rounded-xl p-2 text-left transition hover:bg-sunk active:scale-[0.99]">
              <Avatar m={kid} size={36} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{kid?.name ?? 'A child'}</span>
                  <span className="text-sm text-muted">{s.unseen} to look at</span>
                  {row?.flag === 'sensitive' && <span className="rounded-full bg-note px-2 py-0.5 text-xs font-semibold">Sensitive</span>}
                  {row?.flag === 'blocked' && <span className="rounded-full bg-bad/10 px-2 py-0.5 text-xs font-semibold text-bad">Not answered</span>}
                </span>
                {row && <span className="line-clamp-2 text-sm">“{row.question}”</span>}
              </span>
            </button>
          );
        })}
      </div>
    </>}
    {openSpan && Detail && <Detail span={openSpan} onClose={() => setOpenSpan(null)} />}
  </>;
}

// ---- Kids: something to learn, one of each every day ----
function Learning() {
  const { today } = useApp();
  const [n, setN] = useState({ s: 0, h: 0, w: 0 });
  const next = (k: 's' | 'h' | 'w') => setN((x) => ({ ...x, [k]: x[k] + 1 }));
  const sci = pick(SCIENCE, today, n.s);
  const hist = pick(HISTORY, today, n.h);
  const word = pick(WORDS, today, n.w);
  return (
    <section>
      <SectionTitle>Learn something</SectionTitle>
      {/* Phones and tablets: swipe sideways (the next card peeks in), so chores stay close. Large screens: three columns. */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:[&>*]:w-[45%] lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0 [&>*]:w-[85%] [&>*]:shrink-0 [&>*]:snap-center lg:[&>*]:w-auto">
        <LearnCard label="Science" emoji={sci.emoji} onNext={() => next('s')}><p className="text-lg leading-snug">{sci.text}</p></LearnCard>
        <LearnCard label="History" emoji={hist.emoji} onNext={() => next('h')}><p className="text-lg leading-snug">{hist.text}</p></LearnCard>
        <LearnCard label="Word of the day" emoji="📖" onNext={() => next('w')}>
          <p><span className="text-2xl font-bold">{word.word}</span> <span className="text-sm text-muted italic">{word.kind}</span></p>
          <p className="mt-1 text-lg leading-snug">{word.meaning}</p>
          <p className="mt-2 text-muted italic">“{word.example}”</p>
        </LearnCard>
      </div>
    </section>
  );
}

function LearnCard({ label, emoji, onNext, children }: { label: string; emoji: string; onNext: () => void; children: ReactNode }) {
  return (
    <div className="card flex flex-col p-4">
      <div className="mb-2 flex items-center gap-2">
        <Emoji e={emoji} size={32} />
        <span className="text-sm font-semibold tracking-wide text-accent uppercase">{label}</span>
      </div>
      <div className="flex-1" aria-live="polite">{children}</div>
      <div className="mt-3 flex justify-end">
        <Btn small kind="ghost" onClick={onNext}><RefreshCw size={14} /> Another one</Btn>
      </div>
    </div>
  );
}

function QuickAdd({ onDraft, onManual }: { onDraft: (d: EventDraft) => void; onManual: () => void }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const { busy, run } = useBusy();
  const go = () => run(async () => {
    try {
      const { draft } = await api<{ draft: any }>('POST', '/quick-add', { text });
      onDraft({ ...draft, freq: null, interval: 1, byday: [], until: null, driverId: null });
      setText('');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  });
  return (
    <form className="card mt-4 flex items-center gap-1 py-1.5 pr-1.5 pl-4" onSubmit={(e) => { e.preventDefault(); text.trim().length > 1 ? go() : onManual(); }}>
      <Lightbulb size={18} className="shrink-0 text-accent" />
      <input className="min-h-11 min-w-0 flex-1 bg-transparent px-2 outline-none placeholder:text-muted" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Add in plain words: “Dentist Friday 3pm”" aria-label="Quick add an event" maxLength={500} />
      {text.trim().length > 1
        ? <Btn kind="primary" small busy={busy}>Add</Btn>
        : <IconBtn label="New event" type="button" onClick={onManual} className="!bg-primary !text-on-primary"><Plus size={20} /></IconBtn>}
    </form>
  );
}

function Approval({ r }: { r: Redemption }) {
  const { byId, toast } = useApp();
  const qc = useQueryClient();
  const { busy, run } = useBusy();
  const decide = (decision: 'approve' | 'deny') => run(async () => {
    try {
      await api('POST', `/redemptions/${r.id}/decide`, { decision });
      toast(decision === 'approve' ? 'Approved' : 'Stars given back');
    } catch (e) { toast((e as Error).message, 'error'); }
    qc.invalidateQueries({ queryKey: ['rewards'] });
    qc.invalidateQueries({ queryKey: ['stars'] });
  });
  const kid = byId(r.memberId);
  return (
    <div className="card mt-4 flex flex-wrap items-center gap-3 p-4">
      <Avatar m={kid} size={40} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{kid?.name} wants <Emoji e={r.emoji} size={16} /> {r.title}</div>
        <div className="text-sm text-muted">{r.cost} stars are on hold</div>
      </div>
      <div className="flex gap-2">
        <Btn small kind="ghost" disabled={busy} onClick={() => decide('deny')}>Not now</Btn>
        <Btn small kind="primary" disabled={busy} onClick={() => decide('approve')}>Approve</Btn>
      </div>
    </div>
  );
}
