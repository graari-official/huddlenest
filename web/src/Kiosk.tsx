import { type CSSProperties, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Car, LogOut, MapPin, Monitor, Moon, Pin, Sun, SunMoon } from 'lucide-react';
import { type Occ, type Theme, addDays, api, covers, fmt, getTheme, nowIn, setTheme, useApp } from './lib';
import { ChoreList, QuestBar, eventColor, useChores, useEvents, useStars } from './shared';
import { Avatar, AvatarStack, Btn, ErrorNote, Sheet, SectionTitle, Toggle, cx, useBusy } from './ui';
import { timeRange } from './lib';
import { KioskLearning } from './Learn';
import { Emoji } from './Emoji';
import { PhotoFrame, SlideshowSettings, useKioskPhotos } from './Photos';
import { AddItem, ItemButton, KioskLists, KioskNav, KioskWeek, useKioskView, useLists, useTickItem } from './KioskViews';

interface Msg { id: number; authorId: number | null; body: string; pinned: boolean }

function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let dead = false;
    const request = async () => {
      try {
        if (dead || !navigator.wakeLock || document.visibilityState !== 'visible') return;
        lock = await navigator.wakeLock.request('screen');
      } catch { /* unavailable (needs HTTPS) or denied: fine */ }
    };
    const onVis = () => { if (document.visibilityState === 'visible') void request(); };
    void request();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      dead = true;
      document.removeEventListener('visibilitychange', onVis);
      try { void lock?.release(); } catch { /* ignore */ }
    };
  }, []);
}

function useClock(tz: string) {
  const [now, setNow] = useState(() => nowIn(tz));
  useEffect(() => {
    setNow(nowIn(tz));
    const t = setInterval(() => setNow(nowIn(tz)), 10_000);
    return () => clearInterval(t);
  }, [tz]);
  return now;
}

type Phase = 'done' | 'now' | 'next' | 'later';

function KioskEvent({ o, phase }: { o: Occ; phase: Phase }) {
  const { byId } = useApp();
  const driver = byId(o.driverId);
  return (
    <li className={cx('flex items-stretch gap-3 rounded-xl px-3 py-3 transition', phase === 'next' && 'bg-accent-soft', phase === 'now' && 'bg-sunk', phase === 'done' && 'opacity-50')}
      style={{ '--c': eventColor(o, byId) } as CSSProperties}>
      <span className="tint-bar w-1.5 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1">
        <span className={cx('block text-xl font-semibold', phase === 'done' && 'line-through')}>{o.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-base text-muted">
          <span className="tnum font-semibold text-ink">{timeRange(o)}</span>
          {phase === 'next' && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent">Up next</span>}
          {phase === 'now' && <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-semibold text-bg">Now</span>}
          {o.location && <span className="flex min-w-0 items-center gap-1"><MapPin size={16} /><span className="truncate">{o.location}</span></span>}
          {driver && <span className="flex items-center gap-1"><Car size={16} />{driver.name}</span>}
        </span>
      </span>
      <span className="self-center"><AvatarStack members={o.memberIds.map(byId)} size={36} /></span>
    </li>
  );
}

/** The family's first list (groceries, usually), short enough for the home page. */
function Groceries({ onAll }: { onAll: () => void }) {
  const tick = useTickItem();
  const list = useLists().data?.[0];
  if (!list) return null;
  const open = list.items.filter((i) => !i.done);
  const shown = open.slice(0, 8);
  return (
    <section>
      <SectionTitle action={<Btn small kind="ghost" className="!min-h-11" onClick={onAll}>All lists</Btn>}><Emoji e={list.emoji} size={16} /> {list.title}</SectionTitle>
      <div className="card p-2">
        <AddItem list={list} />
        {shown.length ? (
          <ul className="mt-1">{shown.map((i) => <li key={i.id}><ItemButton item={i} onTick={tick} /></li>)}</ul>
        ) : <p className="px-3 py-5 text-center text-lg text-muted">Nothing needed.</p>}
        {open.length > shown.length && <button onClick={onAll} className="min-h-12 w-full rounded-xl px-3 text-left text-muted hover:bg-sunk">+{open.length - shown.length} more</button>}
      </div>
    </section>
  );
}

const LOOKS = [
  ['light', 'Light', 'Always light', Sun],
  ['dark', 'Dark', 'Always dark', Moon],
  ['auto', 'Auto', 'Follows this device’s own setting', SunMoon],
] as const;
/** Light or dark, for this screen only: the same saved choice as Appearance under a person's avatar, which the display doesn't have. */
function Appearance({ onClose }: { onClose: () => void }) {
  const [theme] = useState<Theme>(getTheme);
  return (
    <Sheet title="Appearance" onClose={onClose}>
      <div className="grid grid-cols-3 gap-3">
        {LOOKS.map(([id, label, hint, Icon]) => (
          <button key={id} type="button" aria-pressed={id === theme} onClick={() => { setTheme(id); onClose(); }}
            className={cx('card flex min-h-32 flex-col items-center justify-center gap-1 p-3 text-center transition', id === theme ? '!border-accent ring-1 ring-accent ring-inset' : 'hover:bg-sunk')}>
            <Icon size={28} className={id === theme ? 'text-accent' : 'text-muted'} aria-hidden />
            <span className="text-lg font-semibold">{label}</span>
            <span className="text-sm text-muted">{hint}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

const quiet = 'flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-muted opacity-60 transition hover:bg-sunk hover:opacity-100 focus-visible:opacity-100';

export function Kiosk({ canTick }: { canTick: boolean }) {
  const { today, tz, familyName, kids, byId, signOut } = useApp();
  useWakeLock();
  const now = useClock(tz);
  const [leaving, setLeaving] = useState(false);
  const [styling, setStyling] = useState(false);
  const [view, show] = useKioskView();
  const shown = useKioskPhotos();
  const hasPhotos = shown.length > 0;
  const tomorrow = addDays(today, 1);
  const events = useEvents(today, addDays(today, 2));
  const chores = useChores(today);
  const stars = useStars();
  const msgs = useQuery({ queryKey: ['messages'], queryFn: () => api<Msg[]>('GET', '/messages') });

  const todays = events.data?.filter((o) => covers(o, today)) ?? [];
  const tomorrows = events.data?.filter((o) => covers(o, tomorrow)) ?? [];
  const notes = msgs.data?.filter((m) => m.pinned) ?? [];
  const t = now.time;
  const phaseOf = (o: Occ): Phase => {
    if (o.allDay || !o.startTime) return 'later';
    // No end time given: treat it as lasting an hour rather than "finished" the minute it starts.
    const plusHour = `${String(Math.min(23, +o.startTime.slice(0, 2) + 1)).padStart(2, '0')}:${o.startTime.slice(3)}`;
    const end = o.endTime ?? (o.startTime >= '23:00' ? '23:59' : plusHour);
    if (end < t) return 'done';
    if (o.startTime <= t) return 'now';
    return 'later';
  };
  const nextId = todays.find((o) => !o.allDay && o.startTime && o.startTime > t);
  const [hh, mm] = t.split(':');
  const h12 = +hh % 12 || 12;

  const calendar = (
    <section aria-label="Calendar">
      <SectionTitle>Today</SectionTitle>
      <div className="card p-2">
        {todays.length ? (
          <ul className="space-y-1">{todays.map((o) => <KioskEvent key={`${o.id}-${o.occDate}`} o={o} phase={o === nextId ? 'next' : phaseOf(o)} />)}</ul>
        ) : <p className="px-3 py-6 text-center text-xl text-muted">{events.isLoading ? 'Loading…' : 'Nothing on today. Enjoy the day!'}</p>}
      </div>
      <SectionTitle>Tomorrow</SectionTitle>
      <div className="card p-2">
        {tomorrows.length ? (
          <ul className="space-y-1">{tomorrows.map((o) => <KioskEvent key={`${o.id}-${o.occDate}`} o={o} phase="later" />)}</ul>
        ) : <p className="px-3 py-4 text-center text-lg text-muted">Nothing planned yet.</p>}
      </div>
    </section>
  );
  const choreCards = (
    <section aria-label="Chores">
      <SectionTitle>Chores</SectionTitle>
      <div className="space-y-3">
        {kids.map((kid) => {
          const mine = (chores.data ?? []).filter((c) => c.due && c.memberIds.includes(kid.id));
          const left = mine.filter((c) => !c.doneBy.includes(kid.id)).length;
          const s = stars.data?.kids.find((k) => k.memberId === kid.id);
          return (
            <div key={kid.id} className="card p-3">
              <div className="flex items-center gap-3 px-1 pb-1">
                <Avatar m={byId(kid.id)} size={48} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-semibold">{kid.name}</div>
                  {s && s.streak > 1 && <div className="tnum text-sm font-semibold text-muted"><Emoji e="🔥" size={14} /> {s.streak} day streak</div>}
                </div>
                {s && <span className="tnum text-2xl font-bold"><Emoji e="⭐" size={24} /> {s.balance}</span>}
              </div>
              {mine.length > 0 && left === 0 && <p className="rounded-xl bg-good/10 px-3 py-2 font-semibold text-good">All done. Great job!</p>}
              <ChoreList kid={kid} chores={chores.data ?? []} date={today} canTick={canTick} />
            </div>
          );
        })}
        {!kids.length && <p className="card px-3 py-6 text-center text-lg text-muted">No kids yet.</p>}
      </div>
    </section>
  );
  const together = stars.data?.quest && <section><SectionTitle>Together</SectionTitle><QuestBar q={stars.data.quest} /></section>;
  const pinned = notes.length > 0 && (
    <section>
      <SectionTitle>Pinned</SectionTitle>
      <div className="space-y-2">
        {notes.map((n) => (
          <div key={n.id} className="flex gap-2 rounded-xl bg-note p-4 text-lg">
            <Pin size={18} className="mt-1 shrink-0 text-muted" />
            <span className="min-w-0 whitespace-pre-wrap">{n.body}<span className="block text-sm font-medium text-muted">{byId(n.authorId)?.name}</span></span>
          </div>
        ))}
      </div>
    </section>
  );
  const groceries = <Groceries onAll={() => show('lists')} />;

  return (
    <div className="min-h-dvh bg-bg text-ink" style={{ padding: 'max(1.5rem, env(safe-area-inset-top)) max(1.5rem, env(safe-area-inset-right)) max(1.5rem, env(safe-area-inset-bottom)) max(1.5rem, env(safe-area-inset-left))' }}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="tnum text-7xl leading-none font-bold tracking-tight" aria-label={`${h12}:${mm} ${+hh < 12 ? 'AM' : 'PM'}`}>
            {h12}:{mm}<span className="ml-2 text-3xl font-semibold text-muted">{+hh < 12 ? 'AM' : 'PM'}</span>
          </div>
          <div>
            <p className="text-2xl font-semibold">{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            <p className="text-lg text-muted">{familyName}</p>
          </div>
        </div>
        <KioskNav view={view} onChange={show} />
        <div className="flex">
          <button onClick={() => setStyling(true)} aria-label="Appearance: light or dark" className={quiet}><SunMoon size={20} /></button>
          <button onClick={() => setLeaving(true)} aria-label="Exit kitchen display" className={quiet}><LogOut size={16} /> Exit</button>
        </div>
      </header>

      {view === 'week' && <KioskWeek />}
      {view === 'lists' && <KioskLists />}
      {hasPhotos ? (
        // Facts and photos on top, the photos two columns wide. Groceries come right under them, within reach.
        // On a narrow screen it is all one column, photos first.
        <main hidden={view !== 'home'} className="mt-4 grid gap-x-6 lg:grid-cols-3">
          <div className="min-w-0"><KioskLearning />{calendar}{pinned}</div>
          <div className="min-w-0 max-lg:contents lg:col-span-2">
            <PhotoFrame shown={shown} className="max-lg:order-first" />
            <div className="grid items-start gap-x-6 lg:grid-cols-2">
              <div className="min-w-0">{groceries}{together}</div>
              {choreCards}
            </div>
          </div>
        </main>
      ) : (
        <main hidden={view !== 'home'} className="mt-4 grid gap-x-6 lg:grid-cols-3">
          <div className="min-w-0">{calendar}<KioskLearning /></div>
          {choreCards}
          <div className="min-w-0">{together}{pinned}{groceries}</div>
        </main>
      )}

      {styling && <Appearance onClose={() => setStyling(false)} />}
      {leaving && (
        <Sheet title="Leave kitchen display?" onClose={() => setLeaving(false)}
          footer={<>
            <Btn kind="primary" className="flex-1" onClick={() => signOut()}>Exit</Btn>
            <Btn className="flex-1" onClick={() => setLeaving(false)}>Cancel</Btn>
          </>}>
          <p className="text-muted">This ends the kitchen display on this device and returns to the sign-in screen.</p>
        </Sheet>
      )}
    </div>
  );
}

/** Asks first, then signs this person out here and turns the device into the kitchen display. Anyone may. */
export function StartKiosk({ onClose }: { onClose: () => void }) {
  const { me } = useApp();
  const { busy, error, run } = useBusy();
  const start = () => run(async () => {
    await api('POST', '/kiosk/start');
    location.assign('/');
  });
  return (
    <Sheet title="Switch to kitchen display?" onClose={onClose}
      footer={<>
        <Btn kind="primary" className="flex-1" busy={busy} onClick={start}>Switch</Btn>
        <Btn className="flex-1" disabled={busy} onClick={onClose}>Cancel</Btn>
      </>}>
      <div className="space-y-3 text-muted">
        <p>This device becomes the shared family screen, and you are signed out on it. Your notifications stop here too.</p>
        <p>To come back, tap Exit on the display and sign in with your {me.role === 'kid' ? 'PIN' : 'password'}.</p>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}

export function KioskSettings() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<{ familyName: string; timezone: string; kioskTick: boolean }>('GET', '/settings') });
  const { error, run } = useBusy();
  const [starting, setStarting] = useState(false);
  if (!settings.data) return null;
  const setTick = (kioskTick: boolean) => run(async () => {
    await api('PUT', '/settings/kiosk', { kioskTick });
    await qc.invalidateQueries({ queryKey: ['settings'] });
    toast('Saved');
  });
  return <>
    <SectionTitle>Kitchen display</SectionTitle>
    <div className="card space-y-3 p-4">
      <p className="text-sm text-muted">Turns this device into a shared, always-on family screen. Nobody is signed in on it. It can show the calendar, chores, lists, pinned notes and photos you choose, but it cannot change the calendar, spend stars or open settings.</p>
      <Toggle label="Let kids tick chores on the kitchen display" on={settings.data.kioskTick} onChange={(v) => void setTick(v)} />
      <SlideshowSettings />
      <ErrorNote error={error} />
      <Btn kind="primary" onClick={() => setStarting(true)}><Monitor size={18} /> Use this device as the kitchen display</Btn>
    </div>
    {starting && <StartKiosk onClose={() => setStarting(false)} />}
  </>;
}
