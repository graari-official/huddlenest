import { type CSSProperties, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { type EventDraft, type Member, type Occ, addDays, addMonths, covers, fmt, monthStart, nowIn, relDay, sundayOf, useApp } from './lib';
import { EventRow, peopleColors, stripes, useEvents } from './shared';
import { EventDetail, EventSheet, blankEvent } from './EventSheet';
import { calendarSources } from './modules';
import type { CalendarSpan } from './sdk';
import { Avatar, AvatarStack, Btn, Empty, IconBtn, Seg, cx } from './ui';

/** A multi-day item from a module (a trip, say), and which module it came from. */
type Span = CalendarSpan & { source: number };
const onSpan = (t: Span, d: string) => t.startDate <= d && t.endDate >= d;
/** Nobody tagged = the whole family, so it shows under every person's filter. */
const involves = (ids: number[], who: number | null) => who === null || !ids.length || ids.includes(who);

export function Calendar() {
  const { today, isParent, byId, tz, members } = useApp();
  const [view, setView] = useState<'month' | 'agenda'>('month');
  const [month, setMonth] = useState(monthStart(today));
  const [sel, setSel] = useState(today);
  const [who, setWho] = useState<number | null>(null);
  const [open, setOpen] = useState<Occ | null>(null);
  const [openSpan, setOpenSpan] = useState<Span | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);

  const gridStart = sundayOf(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const from = view === 'month' ? gridStart : today;
  const to = view === 'month' ? days[41] : addDays(today, 45);
  const { data = [], isLoading } = useEvents(from, to);
  // One hook per module; the list of modules is fixed at build time, so the hook order never changes.
  const allSpans: Span[] = calendarSources.flatMap((src, source) => src.useSpans().map((x) => ({ ...x, source })));
  const spans = allSpans.filter((t) => involves(t.memberIds, who) && t.endDate >= from && t.startDate <= to)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const on = (d: string) => data.filter((o) => covers(o, d) && involves(o.memberIds, who));
  const spansOn = (d: string) => spans.filter((t) => onSpan(t, d));
  const pick = (d: string) => { setSel(d); if (d.slice(0, 7) !== month.slice(0, 7)) setMonth(monthStart(d)); };
  const newEvent = (d = sel) => setDraft(blankEvent(d, d === today ? nowIn(tz).hour + 1 : 9));
  /** Everyone busy that day, one dot each (family-wide items add an accent dot). */
  const dayColors = (d: string) => {
    const ids = new Set<number>();
    let family = false;
    for (const x of [...on(d), ...spansOn(d)]) {
      if (!x.memberIds.length) family = true;
      for (const id of x.memberIds) if (who === null || id === who) ids.add(id);
    }
    const ms = members.filter((m) => ids.has(m.id));
    return [...(family ? ['var(--accent)'] : []), ...ms.map((m) => peopleColors([m.id], byId)[0])];
  };

  // The list view shows a span (a trip) once: on its first day, or today if it is already under way.
  const spanStartsOn = (t: Span, d: string) => d === (t.startDate < today ? today : t.startDate);
  const agendaDays = view === 'agenda'
    ? Array.from({ length: 46 }, (_, i) => addDays(today, i)).filter((d) => on(d).length || spans.some((t) => spanStartsOn(t, d)))
    : [];

  return (
    <div className="rise">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-3xl font-bold">{view === 'month' ? fmt(month, { month: 'long', year: 'numeric' }) : 'Coming up'}</h1>
        {view === 'month' && <div className="flex items-center">
          <IconBtn label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft /></IconBtn>
          <Btn small kind="ghost" onClick={() => { setMonth(monthStart(today)); setSel(today); }}>Today</Btn>
          <IconBtn label="Next month" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight /></IconBtn>
        </div>}
        <Seg value={view} onChange={setView} options={[{ value: 'month', label: 'Month' }, { value: 'agenda', label: 'List' }]} />
        {isParent && <Btn kind="primary" small onClick={() => newEvent()}><Plus size={16} /> Event</Btn>}
      </header>

      <PeopleFilter members={members} who={who} onChange={setWho} />

      {view === 'month' ? (
        <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_340px]">
          <div className="card overflow-hidden p-1.5 sm:p-2">
            <div className="grid grid-cols-7 pb-1 text-center text-xs font-semibold text-muted">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {days.map((d) => {
                const evs = on(d);
                const tr = spansOn(d);
                const items = tr.length + evs.length;
                const inMonth = d.slice(0, 7) === month.slice(0, 7);
                const dots = dayColors(d);
                const room = Math.max(0, 3 - tr.length);
                return (
                  <button key={d} onClick={() => pick(d)} aria-pressed={d === sel}
                    aria-label={`${fmt(d, { month: 'long', day: 'numeric' })}, ${evs.length} events${tr.length ? `, ${tr.map((t) => t.title).join(', ')}` : ''}`}
                    className={cx('flex min-h-14 flex-col items-stretch gap-0.5 rounded-xl p-1 text-left transition sm:min-h-24',
                      d === sel ? 'bg-accent-soft' : 'hover:bg-sunk', !inMonth && 'opacity-40')}>
                    <span className={cx('tnum mx-auto grid size-7 place-items-center rounded-full text-sm font-semibold sm:mx-0', d === today && 'bg-accent text-on-accent')}>{+d.slice(8)}</span>
                    <span className="hidden flex-col gap-0.5 sm:flex">
                      {tr.slice(0, 3).map((t) => <SpanChip key={t.key} t={t} d={d} byId={byId} />)}
                      {evs.slice(0, room).map((o) => <EventChip key={`${o.id}-${o.occDate}`} title={o.title} ids={o.memberIds} byId={byId} />)}
                      {items > 3 && <span className="px-1 text-xs font-medium text-muted">+{items - Math.min(3, tr.length) - Math.min(room, evs.length)} more</span>}
                    </span>
                    <span className="flex flex-col items-center gap-0.5 sm:hidden">
                      {tr.length > 0 && <span className="h-1 w-full rounded-full" style={{ background: stripes(peopleColors(tr.flatMap((t) => t.memberIds), byId), 'right') }} />}
                      <span className="flex flex-wrap justify-center gap-0.5">
                        {dots.slice(0, 5).map((c, i) => <span key={i} className="size-1.5 rounded-full" style={{ background: c }} />)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <aside>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-lg font-semibold">{relDay(sel, today)}<span className="ml-2 text-sm font-medium text-muted">{fmt(sel, { month: 'short', day: 'numeric' })}</span></h2>
              {isParent && <IconBtn label="Add event on this day" onClick={() => newEvent()}><Plus size={20} /></IconBtn>}
            </div>
            <div className="card p-2">
              {spansOn(sel).map((t) => <SpanRow key={t.key} t={t} d={sel} onClick={() => setOpenSpan(t)} />)}
              {on(sel).map((o) => <EventRow key={`${o.id}-${o.occDate}`} o={o} onClick={() => setOpen(o)} />)}
              {!on(sel).length && !spansOn(sel).length && <p className="px-3 py-6 text-center text-muted">{isLoading ? 'Loading…' : 'Nothing planned.'}</p>}
            </div>
          </aside>
        </div>
      ) : agendaDays.length ? (
        <div className="mt-3 space-y-4">
          {agendaDays.map((d) => (
            <section key={d}>
              <h2 className="mb-1 px-1 eyebrow">{relDay(d, today)} · {fmt(d, { month: 'short', day: 'numeric' })}</h2>
              <div className="card p-2">
                {spans.filter((t) => spanStartsOn(t, d)).map((t) => <SpanRow key={t.key} t={t} d={d} onClick={() => setOpenSpan(t)} />)}
                {on(d).map((o) => <EventRow key={`${o.id}-${o.occDate}`} o={o} onClick={() => setOpen(o)} />)}
              </div>
            </section>
          ))}
        </div>
      ) : <Empty emoji="🗓️" title="Wide open">{isLoading ? 'Loading…' : 'Nothing in the next six weeks.'}</Empty>}

      {open && <EventDetail o={open} onClose={() => setOpen(null)} />}
      {openSpan && <SpanDetail span={openSpan} onClose={() => setOpenSpan(null)} />}
      {draft && <EventSheet initial={draft} mode={{ kind: 'new' }} onClose={() => setDraft(null)} />}
    </div>
  );
}

/** Tap a person to see only what involves them (plus whole-family items); tap again for everyone. */
function PeopleFilter({ members, who, onChange }: { members: Member[]; who: number | null; onChange: (id: number | null) => void }) {
  return (
    <div className="-mx-1 mt-3 flex gap-1 overflow-x-auto px-1 pb-1" role="group" aria-label="Show calendar for">
      <button type="button" aria-pressed={who === null} onClick={() => onChange(null)}
        className={cx('min-h-9 shrink-0 rounded-full border px-3 text-sm font-semibold transition', who === null ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-muted hover:text-ink')}>
        Everyone
      </button>
      {members.map((m) => {
        const on = who === m.id;
        return (
          <button key={m.id} type="button" aria-pressed={on} onClick={() => onChange(on ? null : m.id)}
            className={cx('tint flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border-2 py-0.5 pr-3 pl-0.5 text-sm font-semibold transition', on ? 'tint-ink' : 'border-transparent opacity-75 hover:opacity-100')}
            style={{ '--c': peopleColors([m.id], () => m)[0], borderColor: on ? 'var(--c)' : undefined } as CSSProperties}>
            <Avatar m={m} size={28} />{m.name}
          </button>
        );
      })}
    </div>
  );
}

function EventChip({ title, ids, byId }: { title: string; ids: number[]; byId: (id: number) => Member | undefined }) {
  const cs = peopleColors(ids, byId);
  return (
    <span className="tint tint-ink flex min-w-0 items-stretch gap-1 overflow-hidden rounded-md text-xs font-medium" style={{ '--c': cs[0] } as CSSProperties}>
      <span className="w-1 shrink-0" style={{ background: stripes(cs) }} />
      <span className="truncate py-0.5 pr-1">{title}</span>
    </span>
  );
}

function SpanChip({ t, d, byId }: { t: Span; d: string; byId: (id: number) => Member | undefined }) {
  const cs = peopleColors(t.memberIds, byId);
  const first = d === t.startDate || d.slice(8) === '01' || new Date(d + 'T12:00:00Z').getUTCDay() === 0;
  // One person: a solid bar in their colour. Several: a neutral bar with a band per person along the bottom.
  const solo = cs.length === 1;
  return (
    <span className={cx('relative flex min-w-0 items-center gap-1 overflow-hidden px-1.5 pt-0.5 pb-1 text-xs font-semibold',
      solo ? 'text-white' : 'bg-sunk text-ink', d === t.startDate && 'rounded-l-md', d === t.endDate && 'rounded-r-md')}
      style={solo ? { background: cs[0] } : undefined}>
      <t.icon size={11} className="shrink-0" aria-hidden />
      <span className={cx('truncate', !first && 'sr-only')}>{t.chip}</span>
      {!solo && <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: stripes(cs, 'right') }} />}
    </span>
  );
}

function SpanRow({ t, d, onClick }: { t: Span; d: string; onClick: () => void }) {
  const { byId } = useApp();
  return (
    <button onClick={onClick} className="flex w-full items-stretch gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-sunk active:scale-[0.99]">
      <span className="w-1 shrink-0 rounded-full" style={{ background: stripes(peopleColors(t.memberIds, byId)) }} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-semibold"><t.icon size={15} className="shrink-0 text-muted" aria-hidden /><span className="sr-only">{t.kind}: </span><span className="truncate">{t.title}</span></span>
        <span className="block truncate text-sm text-muted">{t.summary(d)}</span>
      </span>
      <span className="self-center"><AvatarStack members={t.memberIds.map(byId)} size={28} /></span>
    </button>
  );
}

function SpanDetail({ span, onClose }: { span: Span; onClose: () => void }) {
  const Detail = calendarSources[span.source].Detail;
  return <Detail span={span} onClose={onClose} />;
}
