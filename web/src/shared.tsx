import type { CSSProperties } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Car, Check, MapPin, Repeat } from 'lucide-react';
import { type Member, type Occ, api, colorOf, timeRange, useApp } from './lib';
import { AvatarStack, Stars, confetti, cx } from './ui';
import { Emoji } from './Emoji';

export interface Chore { id: number; title: string; emoji: string; points: number; freq: 'daily' | 'weekly' | 'once'; days: number[] | null; dueOn: string | null; due: boolean; memberIds: number[]; doneBy: number[]; doneEarlier: number[] }
/** What is on a kid's list that day. A one-time chore they did on an earlier day is over for them. */
export const choresFor = (chores: Chore[], kidId: number) =>
  chores.filter((c) => c.due && c.memberIds.includes(kidId) && !c.doneEarlier.includes(kidId));
export interface Quest { id: number; title: string; emoji: string; target: number; progress: number; completedAt: string | null }
export interface StarsData { kids: { memberId: number; balance: number; streak: number; weekEarned: number }[]; quest: Quest | null; questCelebration: Quest | null }
export interface Reward { id: number; title: string; emoji: string; cost: number }
export interface Redemption { id: number; memberId: number; title: string; emoji: string; cost: number; status: string; createdAt: string }

export const useEvents = (from: string, to: string) =>
  useQuery({ queryKey: ['events', from, to], queryFn: () => api<Occ[]>('GET', `/events?from=${from}&to=${to}`), placeholderData: keepPreviousData });
export const useChores = (date: string) =>
  useQuery({ queryKey: ['chores', date], queryFn: () => api<Chore[]>('GET', `/chores?date=${date}`), placeholderData: keepPreviousData });
export const useStars = () => useQuery({ queryKey: ['stars'], queryFn: () => api<StarsData>('GET', '/stars') });
export const useRewards = () =>
  useQuery({ queryKey: ['rewards'], queryFn: () => api<{ rewards: Reward[]; pending: Redemption[]; recent: Redemption[] }>('GET', '/rewards') });
export const useBoardUnread = (enabled: boolean) =>
  useQuery({ queryKey: ['board-unread'], queryFn: () => api<{ n: number }>('GET', '/messages/unread'), enabled });
export const useInboxCount = (enabled: boolean) =>
  useQuery({ queryKey: ['inbox-count'], queryFn: () => api<{ n: number }>('GET', '/inbox/count'), enabled });

export const eventColor = (o: Occ, byId: (id: number) => Member | undefined) => colorOf(o.memberIds.length ? byId(o.memberIds[0]) : null);

/** Each person's colour, in family order; nobody tagged means "the whole family" (the accent colour). */
export const peopleColors = (ids: number[], byId: (id: number) => Member | undefined) => {
  const ms = ids.map(byId).filter(Boolean) as Member[];
  return ms.length ? ms.map((m) => colorOf(m)) : ['var(--accent)'];
};
/** A bar split into equal bands, one per person (top to bottom, or left to right). */
export const stripes = (colors: string[], dir: 'down' | 'right' = 'down') =>
  colors.length === 1 ? colors[0]
    : `linear-gradient(to ${dir === 'down' ? 'bottom' : 'right'}, ${colors.map((c, i) => `${c} ${(i * 100) / colors.length}% ${((i + 1) * 100) / colors.length}%`).join(', ')})`;

export function EventRow({ o, onClick }: { o: Occ; onClick?: () => void }) {
  const { byId } = useApp();
  const driver = byId(o.driverId);
  return (
    <button onClick={onClick} className="flex w-full items-stretch gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-sunk active:scale-[0.99]"
      style={{ '--c': eventColor(o, byId) } as CSSProperties}>
      <span className="w-1 shrink-0 rounded-full" style={{ background: stripes(peopleColors(o.memberIds, byId)) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{o.title}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
          <span className="tnum font-semibold">{timeRange(o)}</span>
          {o.location && <span className="flex min-w-0 items-center gap-1"><MapPin size={13} /><span className="truncate">{o.location}</span></span>}
          {driver && <span className="flex items-center gap-1"><Car size={13} />{driver.name}</span>}
          {o.freq && <Repeat size={13} aria-label="Repeats" />}
        </span>
      </span>
      <span className="self-center"><AvatarStack members={o.memberIds.map(byId)} size={28} /></span>
    </button>
  );
}

export function useToggleChore(date: string) {
  const qc = useQueryClient();
  const { toast } = useApp();
  return async (ch: Chore, kidId: number, done: boolean) => {
    qc.setQueryData<Chore[]>(['chores', date], (old) =>
      old?.map((c) => (c.id === ch.id ? { ...c, doneBy: done ? [...c.doneBy, kidId] : c.doneBy.filter((x) => x !== kidId) } : c)));
    try {
      await api('POST', `/chores/${ch.id}/done`, { memberId: kidId, done, date });
      if (done) confetti();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      qc.invalidateQueries({ queryKey: ['chores'] });
      qc.invalidateQueries({ queryKey: ['stars'] });
    }
  };
}

export function ChoreList({ kid, chores, date, canTick }: { kid: Member; chores: Chore[]; date: string; canTick: boolean }) {
  const toggle = useToggleChore(date);
  const mine = choresFor(chores, kid.id);
  if (!mine.length) return <p className="px-2 py-3 text-muted">No chores today.</p>;
  return (
    <ul className="space-y-1">
      {mine.map((c) => {
        const done = c.doneBy.includes(kid.id);
        return (
          <li key={c.id}>
            <button disabled={!canTick} onClick={() => toggle(c, kid.id, !done)} aria-pressed={done}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left transition hover:bg-sunk active:scale-[0.99] disabled:opacity-100">
              <span key={String(done)} className={cx('grid size-8 shrink-0 place-items-center rounded-full border transition', done ? 'pop border-good bg-good text-white' : 'border-line')}>
                {done && <Check size={18} strokeWidth={3.5} />}
              </span>
              <Emoji e={c.emoji} size={24} />
              <span className={cx('min-w-0 flex-1 font-medium', done && 'text-muted line-through')}>
                {c.title}
                {c.freq !== 'daily' && <span className="ml-2 inline-block rounded-full bg-sunk px-2 py-0.5 align-middle text-xs font-medium whitespace-nowrap text-muted no-underline">{c.freq === 'weekly' ? 'this week' : 'one time'}</span>}
              </span>
              {c.points > 0 && <Stars n={c.points} size="sm" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function QuestBar({ q }: { q: Quest }) {
  const pct = Math.round((q.progress / q.target) * 100);
  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <Emoji e={q.emoji} size={30} />
        <div className="min-w-0 flex-1">
          <div className="eyebrow">Family quest</div>
          <div className="truncate font-semibold">{q.title}</div>
        </div>
        <span className="tnum text-sm font-semibold">{q.progress} / {q.target} <Emoji e="⭐" size={14} /></span>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-sunk" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-star transition-all duration-700" style={{ width: `${Math.max(pct, 3)}%` }} />
      </div>
    </div>
  );
}
