// Navigation model. One rule: the first three places are the same for everyone (Today, Board, Ask);
// Ask goes by the assistant's name once a parent has given it one. The last two are yours. Kids get Calendar (or a module's game, or Games when there are several to choose from: Calendar is then reached from Today) and Stars; parents get Plan (Calendar + module pages such as Travel) and More (Stars, Lists, AI management, Set up a device, Settings).
// The top bar only holds things about you: the Inbox (parents) and your avatar.
import type { ComponentType, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Ellipsis, Gamepad2, Home, ListChecks, Mail, MessageCircle, Settings as Cog, Lightbulb, Star, Cpu, TabletSmartphone } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, useApp } from './lib';

/** Parents: how many flagged kids' questions (sensitive or not answered) nobody has marked as seen yet. */
export function useKidsQuestionsNew(isParent: boolean) {
  const q = useQuery({
    queryKey: ['assistant-log', 'summary'], enabled: isParent,
    queryFn: () => api<{ memberId: number; unseen: number }[]>('GET', '/assistant/log/summary'),
  });
  return (q.data ?? []).reduce((n, r) => n + (r.unseen ?? 0), 0);
}
import { planPages, playPages } from './modules';
import { Seg, cx } from './ui';

type Icon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
export interface NavItem { id: string; label: string; icon: Icon; href: string; active: string[]; badge?: number; center?: boolean }

const PLAN_KEY = 'fh-plan';
/** The Plan tab: Calendar, then any pages modules add (Travel, for example). */
const PLAN = ['calendar', ...planPages.map((p) => p.id)];
/** The game chooser's address. Module pages must not use it. */
export const GAMES = 'all-games';
/** Play pages (games from modules) and their chooser: kids' fourth tab (instead of Calendar), parents' More. */
const PLAY = [GAMES, ...playPages.map((p) => p.id)];
/** The games this person may open. */
const gamesFor = (isParent: boolean) => playPages.filter((p) => isParent || !p.parentsOnly);
/** With one game, menus open it directly; with several, they open the chooser. */
export const hasGameChooser = (isParent: boolean) => gamesFor(isParent).length > 1;
const readPlan = () => {
  try {
    const v = localStorage.getItem(PLAN_KEY) ?? '';
    return PLAN.includes(v) ? v : 'calendar';
  } catch {
    return 'calendar';
  }
};

/** Remembers which Plan page a parent last looked at, so the Plan tab reopens there. */
export function usePlanMemory(tab: string) {
  const [last, setLast] = useState(readPlan);
  useEffect(() => {
    if (!PLAN.includes(tab)) return;
    setLast(tab);
    try { localStorage.setItem(PLAN_KEY, tab); } catch { /* private mode */ }
  }, [tab]);
  return last;
}

/** The five tabs in the phone's bottom bar. */
export function bottomItems(isParent: boolean, boardUnread: number, lastPlan: string, assistantName = ''): NavItem[] {
  const shared: NavItem[] = [
    { id: 'today', label: 'Today', icon: Home, href: '#/today', active: ['today'] },
    { id: 'board', label: 'Board', icon: MessageCircle, href: '#/board', active: ['board'], badge: boardUnread },
    { id: 'ask', label: assistantName || 'Ask', icon: Lightbulb, href: '#/ask', active: ['ask'], center: true },
  ];
  return isParent
    ? [...shared,
      { id: 'plan', label: 'Plan', icon: CalendarDays, href: `#/${lastPlan}`, active: PLAN },
      { id: 'more', label: 'More', icon: Ellipsis, href: '#/more', active: ['more', 'stars', 'lists', 'settings', 'ai', 'setup', ...PLAY] }]
    : [...shared, kidsFourth(), { id: 'stars', label: 'Stars', icon: Star, href: '#/stars', active: ['stars'] }];
}

/** Kids' fourth tab: the game when modules add one, or Games when they add several (Calendar is then reached from Today), else Calendar. */
function kidsFourth(): NavItem {
  if (hasGameChooser(false)) return { id: GAMES, label: 'Games', icon: Gamepad2, href: `#/${GAMES}`, active: PLAY };
  const p = gamesFor(false)[0];
  return p
    ? { id: p.id, label: p.label, icon: p.icon, href: `#/${p.id}`, active: PLAY }
    : { id: 'calendar', label: 'Calendar', icon: CalendarDays, href: '#/calendar', active: ['calendar'] };
}

/** The desktop side menu: the same places, with parents' More items listed directly since there is room. */
export function sideGroups(isParent: boolean, boardUnread: number, inboxCount: number, kidsNew = 0, assistantName = ''): NavItem[][] {
  const one = (id: string, label: string, icon: Icon, badge?: number): NavItem => ({ id, label, icon, href: `#/${id}`, active: [id], badge });
  const main = [one('today', 'Today', Home), one('board', 'Board', MessageCircle, boardUnread), one('ask', assistantName || 'Ask', Lightbulb)];
  if (!isParent) return [[...main, kidsFourth(), one('stars', 'Stars', Star)]];
  const games: NavItem[] = hasGameChooser(true)
    ? [{ ...one(GAMES, 'Games', Gamepad2), active: PLAY }]
    : playPages.map((p) => one(p.id, p.label, p.icon));
  return [
    [...main, one('calendar', 'Calendar', CalendarDays), ...planPages.map((p) => one(p.id, p.label, p.icon))],
    [one('stars', 'Stars', Star), ...games, one('lists', 'Lists', ListChecks), one('inbox', 'Inbox', Mail, inboxCount), one('ai', 'AI management', Cpu, kidsNew), one('setup', 'Set up a device', TabletSmartphone), one('settings', 'Settings', Cog)],
  ];
}

export function Badge({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={cx('tnum rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-on-accent', className)} aria-hidden="true">
      {n > 99 ? '99+' : n}
    </span>
  );
}

export function BottomBar({ items, tab }: { items: NavItem[]; tab: string }) {
  return (
    <nav className="safe-b glass fixed inset-x-0 bottom-0 z-30 border-t border-line md:hidden" aria-label="Main">
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((t) => {
          const on = t.active.includes(tab);
          const label = t.badge ? `${t.label}, ${t.badge} new` : t.label;
          return (
            <a key={t.id} href={t.href} aria-current={on ? 'page' : undefined} aria-label={label}
              className={cx('flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition', on ? 'text-ink' : 'text-muted')}>
              {t.center ? (
                <span className={cx('grid size-8 place-items-center rounded-full transition', on ? 'bg-primary text-on-primary' : 'bg-accent text-on-accent')}>
                  <t.icon size={18} strokeWidth={2} />
                </span>
              ) : (
                <span className="relative grid h-8 place-items-center">
                  <t.icon size={22} strokeWidth={on ? 2.25 : 1.75} />
                  <Badge n={t.badge ?? 0} className="absolute top-0 left-3.5" />
                </span>
              )}
              <span className="max-w-full truncate px-0.5">{t.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}

export function SideMenu({ groups, tab }: { groups: NavItem[][]; tab: string }) {
  return (
    <>
      {groups.map((g, i) => (
        <div key={i} className={cx(i > 0 && 'mt-3 border-t border-line pt-3')}>
          {g.map((t) => {
            const on = t.active.includes(tab);
            return (
              <a key={t.id} href={t.href} aria-current={on ? 'page' : undefined}
                className={cx('mb-0.5 flex min-h-10 items-center gap-3 rounded-[10px] px-3 font-medium transition', on ? 'bg-sunk text-ink' : 'text-muted hover:bg-sunk hover:text-ink')}>
                <t.icon size={18} strokeWidth={1.75} className={cx('shrink-0', t.center && 'text-accent')} /><span className="min-w-0 truncate">{t.label}</span>
                <Badge n={t.badge ?? 0} className="ml-auto" />
              </a>
            );
          })}
        </div>
      ))}
    </>
  );
}

/** Phone only: the Plan tab's switch between Calendar and module pages (the desktop menu lists them all). */
export function PlanSwitch({ current }: { current: string }) {
  if (!planPages.length) return null;
  return (
    <div className="mb-4 md:hidden">
      <Seg value={current} onChange={(v) => { location.hash = `#/${v}`; }}
        options={[{ value: 'calendar', label: 'Calendar' }, ...planPages.map((p) => ({ value: p.id, label: p.label }))]} />
    </div>
  );
}

/** Phone only: a way back to More from the pages it leads to. */
export function BackToMore() {
  return (
    <a href="#/more" className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-0.5 rounded-lg pr-2 text-sm font-medium text-muted hover:text-ink md:hidden">
      <ChevronLeft size={18} /> More
    </a>
  );
}

/** The way back from a game to the chooser (every screen size: the desktop menu lists only Games). */
export function BackToGames() {
  return (
    <a href={`#/${GAMES}`} className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-0.5 rounded-lg pr-2 text-sm font-medium text-muted hover:text-ink">
      <ChevronLeft size={18} /> Games
    </a>
  );
}

/** The game chooser: every game this person may open. */
export function GamesPage() {
  const { isParent } = useApp();
  return (
    <div className="rise mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">Games</h1>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {gamesFor(isParent).map((p) => (
          <a key={p.id} href={`#/${p.id}`} className="card flex min-h-24 items-center gap-4 p-4 transition hover:bg-sunk">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-sunk text-ink"><p.icon size={28} strokeWidth={1.75} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">{p.label}</span>
              {p.sub && <span className="block text-sm text-muted">{p.sub}</span>}
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" />
          </a>
        ))}
      </div>
    </div>
  );
}

export function MorePage() {
  const { familyName, isParent } = useApp();
  const kidsNew = useKidsQuestionsNew(isParent);
  const Row = ({ href, icon: I, title, sub, badge = 0 }: { href: string; icon: Icon; title: string; sub: ReactNode; badge?: number }) => (
    <a href={href} className="flex min-h-16 items-center gap-3 px-4 py-3 transition hover:bg-sunk">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sunk text-ink"><I size={20} strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-sm text-muted">{sub}</span></span>
      <Badge n={badge} />
      <ChevronRight size={18} className="text-muted" />
    </a>
  );
  return (
    <div className="rise mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">More</h1>
      <div className="card mt-5 divide-y divide-line overflow-hidden">
        <Row href="#/stars" icon={Star} title="Stars" sub="Chores, rewards and the family quest" />
        {hasGameChooser(true)
          ? <Row href={`#/${GAMES}`} icon={Gamepad2} title="Games" sub={playPages.map((p) => p.label).join(', ')} />
          : playPages.map((p) => <Row key={p.id} href={`#/${p.id}`} icon={p.icon} title={p.label} sub={p.sub ?? ''} />)}
        <Row href="#/lists" icon={ListChecks} title="Lists" sub="Groceries, to-dos and packing" />
        <Row href="#/ai" icon={Cpu} title="AI management" badge={kidsNew}
          sub={kidsNew ? `${kidsNew} kids’ question${kidsNew === 1 ? '' : 's'} worth a look` : 'Kids’ questions, the assistant and the local AI'} />
        <Row href="#/setup" icon={TabletSmartphone} title="Set up a device" sub="Add a phone or tablet, or the kitchen display" />
        <Row href="#/settings" icon={Cog} title="Settings" sub={`${familyName}, people, email and signed-in devices`} />
      </div>
    </div>
  );
}
