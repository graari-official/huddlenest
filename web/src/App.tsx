import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { App, type AppCtx, type Member, api, nowIn } from './lib';
import { Login, Setup } from './Auth';
import { Today } from './Today';
import { Calendar } from './Calendar';
import { StarsPage } from './StarsPage';
import { Board, Lists } from './ListsBoard';
import { Inbox } from './Inbox';
import { AiPage, MeSheet, SetupDevicePage, Settings } from './Settings';
import { Kiosk } from './Kiosk';
import { Assistant } from './Assistant';
import { moduleTopics, planPages, playPages } from './modules';
import { syncPush } from './Notifications';
import { useBoardUnread, useInboxCount, useStars } from './shared';
import { BackToGames, BackToMore, Badge, BottomBar, GAMES, GamesPage, MorePage, PlanSwitch, SideMenu, bottomItems, hasGameChooser, sideGroups, useKidsQuestionsNew, usePlanMemory } from './Nav';
import { Avatar, Btn, confetti, cx } from './ui';
import { Emoji } from './Emoji';

interface Boot { needsSetup: boolean; paired: boolean; familyName: string | null; members: Member[]; me: Member | null; timezone: string; kioskTick?: boolean; assistantName?: string }

export function Root() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['bootstrap'], queryFn: () => api<Boot>('GET', '/bootstrap'), staleTime: 0 });
  const reload = useCallback(() => { qc.clear(); return boot.refetch(); }, [qc, boot]);
  useEffect(() => {
    const h = () => boot.refetch();
    window.addEventListener('fh-signed-out', h);
    return () => window.removeEventListener('fh-signed-out', h);
  }, [boot]);

  if (boot.isLoading) return <div className="grid h-full place-items-center"><img src="/icon-line.svg" alt="Loading" className="size-16 animate-pulse rounded-2xl" /></div>;
  if (boot.error || !boot.data) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div><div className="mb-3"><Emoji e="🔌" size={48} /></div><p className="mb-4 text-lg font-medium">{(boot.error as Error)?.message ?? 'Can’t reach Huddlenest'}</p><Btn kind="primary" onClick={() => boot.refetch()}>Try again</Btn></div>
      </div>
    );
  }
  const b = boot.data;
  if (b.needsSetup) return <Setup onDone={reload} timezone={b.timezone} />;
  if (!b.me) return <Login members={b.members} paired={b.paired} familyName={b.familyName} onDone={reload} />;
  return <Shell boot={b} me={b.me} onSignedOut={reload} />;
}

const TOPICS: Record<string, string[]> = {
  members: ['bootstrap'], settings: ['bootstrap', 'assistant'], events: ['events'], chores: ['chores'], stars: ['stars', 'ledger'], quest: ['stars'],
  rewards: ['rewards'], lists: ['lists'], messages: ['messages', 'board-unread'], inbox: ['inbox', 'inbox-count'], assistant: ['assistant-log'],
  photos: ['photos', 'slideshow'],
  ...moduleTopics,
};
// Kids can open Lists by link even though it has no tab of its own.
// Module pages for everyone are reachable by link only; kids have no Plan tab.
// Play pages (games): kids' fourth tab; parents reach them from More. With several, both open a chooser first.
const KID_PAGES = ['today', 'board', 'ask', 'calendar', 'stars', 'lists', ...[...planPages, ...playPages].filter((p) => !p.parentsOnly).map((p) => p.id)];
const PARENT_PAGES = [...KID_PAGES, ...[...planPages, ...playPages].filter((p) => p.parentsOnly).map((p) => p.id), 'more', 'settings', 'ai', 'setup', 'inbox'];
const readTab = () => location.hash.replace(/^#\/?/, '') || 'today';

function Shell({ boot, me, onSignedOut }: { boot: Boot; me: Member; onSignedOut: () => void }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState(readTab);
  const [today, setToday] = useState(() => nowIn(boot.timezone).date);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error'; id: number } | null>(null);
  const [meOpen, setMeOpen] = useState(false);
  const isParent = me.role === 'parent';

  useEffect(() => {
    const onHash = () => { setTab(readTab()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    const t = setInterval(() => setToday(nowIn(boot.timezone).date), 30_000);
    return () => { window.removeEventListener('hashchange', onHash); clearInterval(t); };
  }, [boot.timezone]);

  // Live updates: the server names what changed and we refetch just that.
  useEffect(() => {
    const es = new EventSource('/api/stream');
    es.addEventListener('change', (e) => {
      for (const t of (e as MessageEvent).data.split(',')) for (const k of TOPICS[t] ?? []) qc.invalidateQueries({ queryKey: [k] });
    });
    let wasDown = false;
    es.onerror = () => { wasDown = true; };
    es.addEventListener('hello', () => { if (wasDown) { wasDown = false; qc.invalidateQueries(); } });
    return () => es.close();
  }, [qc]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 5000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const ctx = useMemo<AppCtx>(() => {
    const map = new Map(boot.members.map((m) => [m.id, m]));
    return {
      me, members: boot.members, byId: (id) => (id == null ? undefined : map.get(id)),
      kids: boot.members.filter((m) => m.role === 'kid'), parents: boot.members.filter((m) => m.role === 'parent'),
      isParent, today, tz: boot.timezone, familyName: boot.familyName ?? 'Huddlenest',
      toast: (msg, kind = 'ok') => setToast({ msg, kind, id: Date.now() }),
      signOut: async () => { await api('POST', '/logout').catch(() => {}); onSignedOut(); },
      go: (t) => { location.hash = `#/${t}`; },
    };
  }, [boot, me, isParent, today, onSignedOut]);

  const inbox = useInboxCount(isParent);
  const kidsNew = useKidsQuestionsNew(isParent);
  const boardUnread = useBoardUnread(me.role !== 'kiosk').data?.n ?? 0;
  // The page this person can actually see: anything else (an old link, a parents-only page for a kid) shows Today.
  const chooser = hasGameChooser(isParent);
  const view = (isParent ? PARENT_PAGES : KID_PAGES).includes(tab) || (chooser && tab === GAMES) ? tab : 'today';
  const lastPlan = usePlanMemory(view);
  useEffect(() => { if (me.role !== 'kiosk') void syncPush(); }, [me.id, me.role]);
  const toastBar = toast && (
    <div key={toast.id} role="status" className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4">
      <div className={cx('rise rounded-full px-4 py-2.5 text-sm font-medium shadow-float', toast.kind === 'error' ? 'bg-bad text-white' : 'bg-ink text-bg')}>{toast.msg}</div>
    </div>
  );
  if (me.role === 'kiosk') return <App.Provider value={ctx}><Kiosk canTick={boot.kioskTick !== false} />{toastBar}</App.Provider>;
  const inboxN = inbox.data?.n ?? 0;
  // Kids have no Plan pages or More; parents reach Stars, Lists and Settings through More (with a way back on phones).
  const ModulePage = planPages.find((p) => p.id === view)?.component;
  const PlayPage = playPages.find((p) => p.id === view)?.component;
  const page =
    view === 'calendar' ? <>{isParent && <PlanSwitch current="calendar" />}<Calendar /></>
    : ModulePage ? <>{isParent && <PlanSwitch current={view} />}<ModulePage /></>
    : PlayPage ? <>{chooser ? <BackToGames /> : isParent && <BackToMore />}<PlayPage /></>
    : view === GAMES ? <>{isParent && <BackToMore />}<GamesPage /></>
    : view === 'more' ? <MorePage />
    : view === 'stars' ? <>{isParent && <BackToMore />}<StarsPage /></>
    : view === 'lists' ? <>{isParent && <BackToMore />}<Lists /></>
    : view === 'settings' ? <><BackToMore /><Settings /></>
    : view === 'ai' ? <><BackToMore /><AiPage /></>
    : view === 'setup' ? <><BackToMore /><SetupDevicePage /></>
    : view === 'board' ? <Board />
    : view === 'ask' ? <Assistant />
    : view === 'inbox' ? <Inbox />
    : <Today />;

  return (
    <App.Provider value={ctx}>
      <QuestParty />
      {/* Desktop / tablet: side rail */}
      <nav className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-bg p-3 md:flex" aria-label="Main">
        <div className="mb-5 flex items-center gap-2.5 px-2 pt-2"><img src="/icon-line.svg" alt="" className="size-8 rounded-lg" /><span className="truncate font-semibold tracking-tight">{ctx.familyName}</span></div>
        <SideMenu groups={sideGroups(isParent, boardUnread, inboxN, kidsNew, boot.assistantName)} tab={view} />
        <button onClick={() => setMeOpen(true)} className="mt-auto flex items-center gap-3 rounded-xl p-2 text-left hover:bg-sunk">
          <Avatar m={me} size={40} /><span className="min-w-0"><span className="block truncate font-semibold">{me.name}</span><span className="text-xs font-medium text-muted">Switch person</span></span>
        </button>
      </nav>

      {/* Phone: top bar */}
      <header className="safe-t sticky top-0 z-30 flex items-center gap-2 glass border-b border-line px-4 md:hidden">
        <img src="/icon-line.svg" alt="" className="size-8 rounded-lg" />
        <span className="min-w-0 flex-1 truncate py-3 font-semibold tracking-tight">{ctx.familyName}</span>
        {isParent && (
          <a href="#/inbox" aria-label={inboxN ? `Inbox, ${inboxN} to check` : 'Inbox'} className={cx('relative grid size-10 place-items-center rounded-full', view === 'inbox' ? 'text-ink' : 'text-muted')}>
            <Mail size={22} /><Badge n={inboxN} className="absolute top-0.5 right-0" />
          </a>
        )}
        <button onClick={() => setMeOpen(true)} aria-label="Me"><Avatar m={me} size={36} /></button>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 pb-28 md:ml-60 md:px-8 md:pt-8 md:pb-12">{page}</main>

      {/* Phone: bottom tabs */}
      <BottomBar items={bottomItems(isParent, boardUnread, lastPlan, boot.assistantName)} tab={view} />

      {toastBar}
      {meOpen && <MeSheet onClose={() => setMeOpen(false)} />}
    </App.Provider>
  );
}

/** Everyone gets a celebration the first time they open the app after a family quest is completed. */
function QuestParty() {
  const { data } = useStars();
  const [show, setShow] = useState<{ title: string; emoji: string } | null>(null);
  const q = data?.questCelebration;
  useEffect(() => {
    if (!q) return;
    const key = 'fh-quest-seen';
    let seen = '';
    try { seen = localStorage.getItem(key) ?? ''; } catch { /* private mode */ }
    if (seen === String(q.id)) return;
    try { localStorage.setItem(key, String(q.id)); } catch { /* ignore */ }
    setShow(q);
    confetti();
    setTimeout(confetti, 500);
  }, [q?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-6" onClick={() => setShow(null)}>
      <div className="card pop max-w-sm p-8 text-center">
        <div className="mb-3"><Emoji e={show.emoji} size={72} /></div>
        <div className="eyebrow">Quest complete!</div>
        <div className="mt-1 text-2xl font-bold">{show.title}</div>
        <p className="mt-2 text-muted">The whole family did it together.</p>
        <Btn kind="primary" className="mt-5">Hooray!</Btn>
      </div>
    </div>
  );
}
