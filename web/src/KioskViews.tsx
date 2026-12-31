// The kitchen display's Week and Lists pages, and the parts of them its home page uses.
// Everything here must stay within what the server lets the display do (KIOSK_MAY in server/auth.ts).
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, ChevronLeft, ChevronRight, House, ListChecks, MapPin, Plus } from 'lucide-react';
import { type Occ, addDays, api, covers, fmt, relDay, timeRange, useApp } from './lib';
import { peopleColors, stripes, useEvents } from './shared';
import { AvatarStack, Btn, Empty, IconBtn, cx } from './ui';
import { Emoji } from './Emoji';

export interface ListItem { id: number; text: string; done: boolean }
export interface FamilyList { id: number; title: string; emoji: string; items: ListItem[] }
export type KioskView = 'home' | 'week' | 'lists';

const IDLE_MS = 2 * 60_000;
/** Which page is showing. Left alone for two minutes, the display goes back to its home page. */
export function useKioskView() {
  const [view, setView] = useState<KioskView>('home');
  useEffect(() => {
    if (view === 'home') return;
    let t = 0;
    const restart = () => { clearTimeout(t); t = window.setTimeout(() => setView('home'), IDLE_MS); };
    const signs = ['pointerdown', 'keydown', 'input', 'scroll'];
    restart();
    signs.forEach((s) => window.addEventListener(s, restart, { capture: true, passive: true }));
    return () => {
      clearTimeout(t);
      signs.forEach((s) => window.removeEventListener(s, restart, { capture: true }));
    };
  }, [view]);
  const show = (v: KioskView) => { setView(v); window.scrollTo(0, 0); };
  return [view, show] as const;
}

const PAGES = [['home', 'Home', House], ['week', 'Week', CalendarDays], ['lists', 'Lists', ListChecks]] as const;
export function KioskNav({ view, onChange }: { view: KioskView; onChange: (v: KioskView) => void }) {
  return (
    <nav aria-label="Kitchen display pages" className="order-last flex w-full gap-1 rounded-2xl bg-sunk p-1 min-[1100px]:order-none min-[1100px]:w-auto">
      {PAGES.map(([id, label, Icon]) => (
        <button key={id} onClick={() => onChange(id)} aria-current={id === view ? 'page' : undefined}
          className={cx('flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-lg font-semibold transition sm:px-5', id === view ? 'bg-surface text-ink shadow-sm' : 'text-muted')}>
          <Icon size={22} aria-hidden />{label}
        </button>
      ))}
    </nav>
  );
}

// ---------------- Week ----------------
/** Seven days starting today, so the end of the week never leaves the screen half in the past. */
export function KioskWeek() {
  const { today } = useApp();
  const [week, setWeek] = useState(0);
  const start = addDays(today, week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const { data = [], isLoading, isPlaceholderData, isError } = useEvents(start, days[6]);
  const waiting = isLoading || isPlaceholderData;
  const short = (d: string) => fmt(d, { month: 'short', day: 'numeric' });
  return (
    <main className="mt-6">
      <div className="flex items-center gap-2">
        <h1 className="mr-auto text-3xl font-bold">{week === 0 ? 'Next 7 days' : `${short(start)} – ${short(days[6])}`}</h1>
        {week !== 0 && <Btn className="!min-h-14 !text-lg" onClick={() => setWeek(0)}>Today</Btn>}
        <IconBtn label="Earlier week" className="!size-14" onClick={() => setWeek(week - 1)}><ChevronLeft size={28} /></IconBtn>
        <IconBtn label="Later week" className="!size-14" onClick={() => setWeek(week + 1)}><ChevronRight size={28} /></IconBtn>
      </div>
      {isError && <p role="alert" className="mt-3 rounded-xl bg-bad/10 px-4 py-3 text-lg font-semibold text-bad">The calendar could not be loaded.</p>}
      <div className="mt-3 grid gap-2 lg:grid-cols-7">
        {days.map((d) => {
          const events = data.filter((o) => covers(o, d));
          return (
            <section key={d} aria-label={fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}
              className={cx('card flex min-w-0 gap-3 p-2 lg:min-h-96 lg:flex-col lg:gap-2', d === today && 'ring-2 ring-accent')}>
              <h2 className="w-28 shrink-0 px-1 pt-1 lg:w-auto">
                <span className="block truncate text-lg font-semibold">{d === today ? relDay(d, today) : fmt(d, { weekday: 'short' })}</span>
                <span className="block text-base text-muted">{short(d)}</span>
              </h2>
              {events.length
                ? <ul className="min-w-0 flex-1 space-y-2">{events.map((o) => <WeekEvent key={`${o.id}-${o.occDate}`} o={o} />)}</ul>
                : !waiting && !isError && <p className="self-center px-1 text-muted lg:self-auto">Nothing planned</p>}
            </section>
          );
        })}
      </div>
    </main>
  );
}

function WeekEvent({ o }: { o: Occ }) {
  const { byId } = useApp();
  const colors = peopleColors(o.memberIds, byId);
  return (
    <li className="tint flex min-w-0 items-stretch gap-2 overflow-hidden rounded-xl text-ink" style={{ '--c': colors[0] } as CSSProperties}>
      <span className="w-1.5 shrink-0" style={{ background: stripes(colors) }} />
      <span className="min-w-0 flex-1 py-2 pr-2">
        <span className="tnum block text-sm font-semibold">{timeRange(o)}</span>
        <span className="block text-lg leading-snug font-semibold break-words">{o.title}</span>
        {o.location && <span className="mt-0.5 flex min-w-0 items-start gap-1 text-sm"><MapPin size={14} className="mt-0.5 shrink-0 lg:max-xl:hidden" aria-hidden /><span className="min-w-0 break-words">{o.location}</span></span>}
        {o.memberIds.length > 0 && <span className="mt-1.5 block"><AvatarStack members={o.memberIds.map(byId)} size={28} /></span>}
      </span>
    </li>
  );
}

// ---------------- Lists ----------------
export const useLists = () => useQuery({ queryKey: ['lists'], queryFn: () => api<FamilyList[]>('GET', '/lists') });

export function useTickItem() {
  const qc = useQueryClient();
  const { toast } = useApp();
  return async (id: number, done: boolean) => {
    qc.setQueryData<FamilyList[]>(['lists'], (old) => old?.map((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, done } : i)) })));
    try { await api('PATCH', `/items/${id}`, { done }); } catch (e) { toast((e as Error).message, 'error'); }
    finally { void qc.invalidateQueries({ queryKey: ['lists'] }); }
  };
}

/** Keeps the keyboard open after each item, so a whole shop can be typed in one go. */
export function AddItem({ list }: { list: FamilyList }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const add = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    input.current?.focus();
    try {
      await api('POST', `/lists/${list.id}/items`, { text: t });
    } catch (e) {
      setText((now) => now || t); // give the words back, unless the next item is already being typed
      toast((e as Error).message, 'error');
    }
    void qc.invalidateQueries({ queryKey: ['lists'] });
  };
  return (
    <form className="flex items-center gap-1 rounded-xl border border-line bg-surface py-1 pr-1 pl-4 focus-within:border-accent" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <input ref={input} className="min-h-12 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={`Add to ${list.title}…`} aria-label={`Add to ${list.title}`} maxLength={120} enterKeyHint="done" autoComplete="off" />
      <IconBtn label="Add" className="!size-12 !bg-primary !text-on-primary disabled:opacity-40" disabled={!text.trim()}><Plus size={24} /></IconBtn>
    </form>
  );
}

export function KioskLists() {
  const { data: lists = [], isLoading, isError } = useLists();
  const tick = useTickItem();
  const [sel, setSel] = useState<number | null>(null);
  const list = lists.find((l) => l.id === sel) ?? lists[0];
  if (!list) {
    return (
      <main className="card mt-6">
        <Empty emoji="📝" title={isLoading ? 'Loading…' : isError ? 'The lists could not be loaded' : 'No lists yet'}>
          {!isLoading && !isError && 'A parent can make one in the app, under Lists.'}
        </Empty>
      </main>
    );
  }
  const open = list.items.filter((i) => !i.done);
  const done = list.items.filter((i) => i.done);
  return (
    <main className="mt-6">
      <h1 className="sr-only">Lists</h1>
      <div className="flex flex-wrap gap-2">
        {lists.map((l) => {
          const left = l.items.filter((i) => !i.done).length;
          return (
            <button key={l.id} onClick={() => setSel(l.id)} aria-pressed={l.id === list.id}
              className={cx('flex min-h-14 items-center gap-2 rounded-full border px-5 text-lg font-semibold transition', l.id === list.id ? 'border-accent bg-accent-soft' : 'border-line text-muted')}>
              <Emoji e={l.emoji} size={22} />{l.title}
              {left > 0 && <span className="tnum rounded-full bg-surface px-2 text-sm">{left}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-4"><AddItem key={list.id} list={list} /></div>
      <div className="card mt-4 p-2">
        {!open.length && <p className="px-3 py-6 text-center text-xl text-muted">{done.length ? 'Everything’s ticked off!' : 'Nothing on this list yet.'}</p>}
        <ul className="grid gap-x-4 md:grid-cols-2">
          {[...open, ...done].map((i) => <li key={i.id} className="min-w-0"><ItemButton item={i} onTick={tick} /></li>)}
        </ul>
      </div>
    </main>
  );
}

export function ItemButton({ item, onTick }: { item: ListItem; onTick: (id: number, done: boolean) => Promise<void> }) {
  return (
    <button onClick={() => void onTick(item.id, !item.done)} aria-pressed={item.done}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left text-lg transition hover:bg-sunk active:scale-[0.99]">
      <span className={cx('grid size-7 shrink-0 place-items-center rounded-full border', item.done ? 'border-good bg-good text-white' : 'border-line')}>
        {item.done && <Check size={16} strokeWidth={3.5} aria-hidden />}
      </span>
      <span className={cx('min-w-0 flex-1 break-words', item.done && 'text-muted line-through')}>{item.text}</span>
    </button>
  );
}
