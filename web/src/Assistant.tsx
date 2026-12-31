import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, BookmarkCheck, Check, ChevronDown, Globe, History, Pencil, RotateCcw, Send, Lightbulb, Square, Trash2, WifiOff } from 'lucide-react';
import { type EventDraft, DAY_NAMES, ago, api, relDay, repeatLabel, timeRange, useApp } from './lib';
import { Avatar, AvatarStack, Btn, Empty, ErrorNote, IconBtn, Label, SectionTitle, Sheet, Stars, Toggle, cx } from './ui';
import { EventSheet } from './EventSheet';
import { Emoji } from './Emoji';
import { MicButton } from './Dictate';
import { type Visual, VisualCard } from './Visual';

// ---------------- Types ----------------
type Flag = null | 'sensitive' | 'blocked';
interface ChoreDraft { title: string; emoji: string; points: number; freq: 'daily' | 'weekly' | 'once'; days: number[] | null; dueOn?: string | null; memberIds: number[] }
type Action =
  | { type: 'event'; event: EventDraft }
  | { type: 'list'; listId: number; listTitle: string; items: string[] }
  | { type: 'chore'; chore: ChoreDraft };
interface Sources { query: string; results: { title: string; url: string; site: string }[] }
type Status = 'thinking' | 'drafting' | 'searching' | 'drawing';
interface Msg {
  id: number; role: 'user' | 'assistant'; text: string; actions: Action[];
  flag: Flag; error: string | null; streaming: boolean; status: Status | null; sources: Sources | null;
  remembered: Remembered | null; visual: Visual | null;
  /** Saved answers: the server's id, and which drafts on it were already added. */
  serverId?: number; done?: number[];
}
interface ChatRow { id: number; title: string; updatedAt: string; questions: number }

// The chat open on this device for each person, so a reload comes back to it ('new' = a fresh chat).
const chatKey = (memberId: number) => `fh-chat-${memberId}`;
const readOpenChat = (memberId: number): number | 'new' | null => {
  try {
    const v = localStorage.getItem(chatKey(memberId));
    return v === 'new' ? 'new' : v && /^\d+$/.test(v) ? Number(v) : null;
  } catch { return null; }
};
const writeOpenChat = (memberId: number, v: number | 'new') => { try { localStorage.setItem(chatKey(memberId), String(v)); } catch { /* private mode */ } };

/** A saved chat as messages on screen. */
function fromSaved(rows: any[]): Msg[] {
  return rows.map((r, i) => ({
    id: -(i + 1), role: r.role === 'user' ? 'user' : 'assistant', text: typeof r.text === 'string' ? r.text : '',
    actions: Array.isArray(r.actions) ? r.actions : [], flag: r.flag === 'blocked' || r.flag === 'sensitive' ? r.flag : null,
    error: null, streaming: false, status: null, sources: cleanSources(r.sources),
    remembered: r.remembered && Array.isArray(r.remembered.saved) ? r.remembered : null,
    visual: r.visual && typeof r.visual.kind === 'string' ? r.visual : null,
    serverId: typeof r.id === 'number' ? r.id : undefined, done: Array.isArray(r.done) ? r.done : [],
  }));
}
interface SavedMemory { id: number; text: string; shared: boolean }
interface Remembered { saved: SavedMemory[]; forgotten: number[] }
interface MemoryRow { id: number; text: string; shared: boolean; memberId: number | null; createdAt: string; usedAt: string | null }
interface AssistantInfo {
  /** What the family calls it; '' when they have not named it. */
  name: string;
  enabled: boolean; online: boolean; model: string; kidsEnabled?: boolean; kidNote?: string; webSearch?: boolean; webAvailable?: boolean;
  memory?: boolean; web?: boolean; memoryParents?: boolean; memoryKids?: boolean; kidsWeb?: boolean; kidSites?: string[];
}
/** What to call the assistant in a sentence: its name, or `fallback` ("The assistant"). */
function useAssistantName(fallback: string) {
  const q = useQuery({ queryKey: ['assistant'], queryFn: () => api<AssistantInfo>('GET', '/assistant') });
  return q.data?.name || fallback;
}
const webKey = (parent: boolean) => (parent ? 'fh-ask-web' : 'fh-ask-web-kid');
function readWebPref(parent: boolean): boolean {
  try { return localStorage.getItem(webKey(parent)) === '1'; } catch { return false; }
}
function writeWebPref(parent: boolean, on: boolean) {
  try { localStorage.setItem(webKey(parent), on ? '1' : '0'); } catch { /* ignore */ }
}
interface LogRow { id: number; memberId: number; question: string; answer: string; flag: Flag; createdAt: string; search?: string | null; seenAt?: string | null; seenBy?: number | null }

const KID_SUGGESTIONS = ['Why is the sky blue?', 'Help me with fractions', 'What’s on this week?', 'Add my soccer game on Saturday at 10', 'Tell me a fun fact about space'];
const PARENT_SUGGESTIONS = ['What’s on this week?', 'Dentist for Ava next Tuesday at 3pm', 'Add milk, eggs and bread to groceries', 'Set up a daily chore: feed the cat, 3 stars', 'Ideas for a rainy Saturday with kids'];

// ---------------- Light, safe text formatting ----------------
function inline(s: string): ReactNode[] {
  return s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : <Fragment key={i}>{part}</Fragment>));
}
type Block = { kind: 'p'; text: string } | { kind: 'ul' | 'ol'; items: string[] };
function parseBlocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.split('\n')) {
    const ul = /^\s*[-*] +(.*)$/.exec(line);
    const ol = /^\s*\d+\. +(.*)$/.exec(line);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    const last = out[out.length - 1];
    if (kind) {
      const body = (ul ?? ol)![1];
      if (last && last.kind === kind) last.items.push(body);
      else out.push({ kind, items: [body] });
    } else if (last && last.kind === 'p' && line.trim()) last.text += '\n' + line;
    else if (line.trim()) out.push({ kind: 'p', text: line });
  }
  return out;
}
function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words">
      {parseBlocks(text).map((b, i) =>
        b.kind === 'p' ? <p key={i} className="whitespace-pre-wrap">{inline(b.text)}</p>
          : b.kind === 'ul' ? <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>
            : <ol key={i} className="list-decimal space-y-1 pl-5">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>)}
    </div>
  );
}

// ---------------- Action cards ----------------
type CardState = 'idle' | 'done' | 'opened';
/** done: already added (from a saved chat); onDone: tell the server, so a reopened chat shows it as added. */
type Saved = { done?: boolean; onDone?: () => void };

function CardShell({ label, children, footer }: { label: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="card !shadow-none overflow-hidden">
      <div className="p-3.5">
        <div className="eyebrow mb-1.5">{label}</div>
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-sunk/50 px-3 py-2">{footer}</div>
    </div>
  );
}
function DoneNote({ children }: { children: ReactNode }) {
  return <span className="flex min-h-9 items-center gap-1.5 px-1 text-sm font-medium text-muted"><Check size={16} className="text-good" strokeWidth={3} />{children}</span>;
}

function EventCard({ event, done, onDone }: { event: EventDraft } & Saved) {
  const { isParent, byId, today, toast } = useApp();
  const qc = useQueryClient();
  const [state, setState] = useState<CardState>(done ? 'done' : 'idle');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const repeat = event.freq ? repeatLabel({ freq: event.freq, interval: event.interval ?? 1, byday: event.byday ?? [], until: event.until ?? null }) : '';
  const members = (event.memberIds ?? []).map((id) => byId(id));
  const run = async () => {
    setBusy(true);
    try {
      if (isParent) { await api('POST', '/events', event); qc.invalidateQueries({ queryKey: ['events'] }); }
      else await api('POST', '/assistant/request-event', { event });
      { setState('done'); onDone?.(); }
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  return (
    <CardShell label="Calendar event" footer={
      state === 'done' ? <DoneNote>{isParent ? 'Added' : 'Sent to your parents'}</DoneNote> : <>
        <Btn small kind="primary" busy={busy} onClick={run}>{isParent ? 'Add to calendar' : 'Ask a parent to add it'}</Btn>
        {isParent && <Btn small onClick={() => setEditing(true)}><Pencil size={14} /> Edit first</Btn>}
        {state === 'opened' && <span className="text-xs text-muted">Opened in editor</span>}
      </>
    }>
      <div className="font-semibold break-words">{event.title}</div>
      <div className="mt-0.5 text-sm text-muted">
        {relDay(event.date, today)}{timeRange(event) ? ` · ${timeRange(event)}` : ''}{repeat ? ` · ${repeat}` : ''}
      </div>
      {event.location && <div className="text-sm text-muted break-words"><Emoji e="📍" size={14} /> {event.location}</div>}
      {members.some(Boolean) && <div className="mt-2"><AvatarStack members={members} /></div>}
      {editing && <EventSheet initial={event} mode={{ kind: 'new' }} onClose={() => { setEditing(false); setState((s) => (s === 'idle' ? 'opened' : s)); }} />}
    </CardShell>
  );
}

function ListCard({ action, done, onDone }: { action: Extract<Action, { type: 'list' }> } & Saved) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [state, setState] = useState<CardState>(done ? 'done' : 'idle');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      for (const text of action.items) await api('POST', `/lists/${action.listId}/items`, { text });
      qc.invalidateQueries({ queryKey: ['lists'] });
      { setState('done'); onDone?.(); }
    } catch (e) {
      qc.invalidateQueries({ queryKey: ['lists'] });
      toast((e as Error).message, 'error');
    } finally { setBusy(false); }
  };
  const n = action.items.length;
  return (
    <CardShell label="List" footer={state === 'done' ? <DoneNote>Added</DoneNote> : <Btn small kind="primary" busy={busy} onClick={run}>Add to list</Btn>}>
      <div className="font-semibold break-words">Add {n} {n === 1 ? 'thing' : 'things'} to {action.listTitle}</div>
      <ul className="mt-1.5 space-y-0.5 text-sm text-muted">
        {action.items.map((t, i) => <li key={i} className="break-words">• {t}</li>)}
      </ul>
    </CardShell>
  );
}

function ChoreCard({ chore, done, onDone }: { chore: ChoreDraft } & Saved) {
  const { byId, toast, today } = useApp();
  const qc = useQueryClient();
  const [state, setState] = useState<CardState>(done ? 'done' : 'idle');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { await api('POST', '/chores', chore); qc.invalidateQueries({ queryKey: ['chores'] }); { setState('done'); onDone?.(); } }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const how = chore.freq === 'once' ? `One time, ${relDay(chore.dueOn ?? today, today)}`
    : chore.days?.length ? 'Every ' + chore.days.map((d) => DAY_NAMES[d]).join(', ') : chore.freq === 'daily' ? 'Every day' : 'Every week';
  return (
    <CardShell label="Chore" footer={state === 'done' ? <DoneNote>Added</DoneNote> : <Btn small kind="primary" busy={busy} onClick={run}>Create chore</Btn>}>
      <div className="flex items-start gap-2">
        <Emoji e={chore.emoji} size={20} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words">{chore.title}</div>
          <div className="text-sm text-muted">{how}</div>
        </div>
        <Stars n={chore.points} size="sm" />
      </div>
      {chore.memberIds.length > 0 && <div className="mt-2"><AvatarStack members={chore.memberIds.map((id) => byId(id))} /></div>}
    </CardShell>
  );
}

function ActionCard({ a, done, onDone }: { a: Action } & Saved) {
  if (a.type === 'event') return <EventCard event={a.event} done={done} onDone={onDone} />;
  if (a.type === 'list') return <ListCard action={a} done={done} onDone={onDone} />;
  return <ChoreCard chore={a.chore} done={done} onDone={onDone} />;
}

// ---------------- Web sources (shown whenever an answer used the web) ----------------
const hostOf = (u: URL) => u.hostname.replace(/^www\./, '');
function SourcesNote({ sources }: { sources: Sources }) {
  const items = sources.results.flatMap((r) => {
    if (!r.url) return [{ title: r.title, href: '', host: r.site }];
    try {
      const u = new URL(r.url);
      return u.protocol === 'http:' || u.protocol === 'https:' ? [{ title: r.title, href: u.href, host: r.site || hostOf(u) }] : [];
    } catch { return []; }
  });
  const kidView = sources.results.length > 0 && sources.results.every((r) => !r.url);
  return (
    <div className="px-1 text-xs text-muted">
      <p className="flex items-start gap-1.5"><Globe size={14} className="mt-px shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{kidView ? 'Looked it up on kids’ websites for' : 'Searched the web for'} “{sources.query}”</span></p>
      {items.length === 0 ? <p className="mt-1 pl-5">{kidView ? 'Nothing found on kids’ websites.' : 'No results found.'}</p> : (
        <ol className="mt-1 space-y-0.5 pl-5">
          {items.map((l, i) => (
            <li key={i} className="break-words">
              <span aria-hidden="true">[{i + 1}] </span>
              {l.href
                ? <a href={l.href} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline decoration-line underline-offset-2 hover:decoration-current">{l.title}</a>
                : <span className="font-medium text-ink">{l.title}</span>}
              <span className="text-muted"> · {l.host}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------------- Memory note under an answer ----------------
function RememberedNote({ r }: { r: Remembered }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [removed, setRemoved] = useState<number[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const undo = async (id: number) => {
    setBusyId(id);
    try {
      await api('DELETE', `/assistant/memories/${id}`);
      setRemoved((x) => [...x, id]);
      qc.invalidateQueries({ queryKey: ['assistant-memories'] });
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusyId(null); }
  };
  const n = r.forgotten.length;
  return (
    <div className="space-y-1 px-1 text-xs text-muted">
      {r.saved.map((s) => (
        <p key={s.id} className="flex items-start gap-1.5">
          <BookmarkCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">Saved to memory: {s.text}{s.shared ? ' · for the family' : ''}</span>
          {removed.includes(s.id)
            ? <span className="shrink-0">Removed</span>
            : <button type="button" disabled={busyId === s.id} onClick={() => undo(s.id)}
              className="-my-2 min-h-11 shrink-0 px-2 font-medium text-ink underline decoration-line underline-offset-2 hover:decoration-current disabled:opacity-50">Undo</button>}
        </p>
      ))}
      {n > 0 && (
        <p className="flex items-start gap-1.5"><Bookmark size={14} className="mt-0.5 shrink-0" aria-hidden="true" />Forgot {n} {n === 1 ? 'thing' : 'things'} you asked me to.</p>
      )}
    </div>
  );
}

// ---------------- Memory sheet ----------------
type Group = 'family' | number;
function MemorySheet({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  const { me, members, byId, isParent, toast } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assistant-memories'], queryFn: () => api<MemoryRow[]>('GET', '/assistant/memories') });
  const [group, setGroup] = useState<Group>('family');
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const rows = q.data ?? [];

  const pick = (m: MemoryRow) => (isParent ? (group === 'family' ? m.shared : !m.shared && m.memberId === group) : false);
  const mine = rows.filter((m) => !m.shared && m.memberId === me.id);
  const family = rows.filter((m) => m.shared);
  const selected = rows.filter(pick);

  const add = async () => {
    const t = text.trim();
    if (t.length < 3 || adding) return;
    setAdding(true);
    try {
      const body = isParent ? (group === 'family' ? { text: t, shared: true } : { text: t, memberId: group }) : { text: t };
      await api('POST', '/assistant/memories', body);
      setText('');
      qc.invalidateQueries({ queryKey: ['assistant-memories'] });
    } catch (e) { toast((e as Error).message, 'error'); } finally { setAdding(false); }
  };
  const del = async (m: MemoryRow) => {
    if (m.shared && !window.confirm('Delete this memory for the whole family?')) return;
    setBusyId(m.id);
    try {
      await api('DELETE', `/assistant/memories/${m.id}`);
      qc.invalidateQueries({ queryKey: ['assistant-memories'] });
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusyId(null); }
  };

  const list = (items: MemoryRow[], canDelete: boolean) => items.length === 0
    ? <p className="py-3 text-sm text-muted">Nothing remembered yet.</p>
    : (
      <ul className="divide-y divide-line">
        {items.map((m) => (
          <li key={m.id} className="flex items-start gap-2 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="break-words">{m.text}</p>
              <p className="mt-0.5 text-xs text-muted">Saved {ago(m.createdAt)}{m.usedAt ? ` · last used ${ago(m.usedAt)}` : ''}</p>
            </div>
            {canDelete && (
              <IconBtn label={`Delete memory: ${m.text}`} className="!size-11" disabled={busyId === m.id} onClick={() => del(m)}><Trash2 size={18} /></IconBtn>
            )}
          </li>
        ))}
      </ul>
    );

  const who = useAssistantName('The assistant');
  const groupName = group === 'family' ? 'the family' : (byId(group)?.name ?? 'them');
  return (
    <Sheet title="Memory" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          {isParent
            ? `${who} remembers lasting things people tell it, like favourites, routines and allergies, and uses them in later answers. It never saves anything from web results. Kids’ memories are visible here.`
            : 'I remember lasting things you tell me, like your favourite things. Your parents can see these.'}
        </p>
        {!enabled && (
          <div className="card !shadow-none p-3.5 text-sm" role="status">
            <div className="font-semibold">Memory is turned off</div>
            <div className="text-muted">{isParent ? 'Turn it on in Settings → Assistant.' : 'A parent has turned it off.'}</div>
          </div>
        )}
        {q.isLoading && <p className="text-sm text-muted">Loading…</p>}
        {q.isError && <ErrorNote error={q.error} />}

        {isParent ? (
          <>
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1" role="group" aria-label="Whose memories">
              {([{ key: 'family' as Group, label: 'Family', m: undefined }, ...members.map((m) => ({ key: m.id as Group, label: m.id === me.id ? `${m.name} (You)` : m.name, m }))]).map((c) => (
                <button key={String(c.key)} type="button" aria-pressed={group === c.key} onClick={() => setGroup(c.key)}
                  className={cx('flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition',
                    group === c.key ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted hover:bg-sunk')}>
                  {c.m && <Avatar m={c.m} size={20} />}{c.label}
                </button>
              ))}
            </div>
            <div className="card !shadow-none px-4">{list(selected, true)}</div>
          </>
        ) : (
          <>
            <section>
              <div className="eyebrow mb-1 px-1">About you</div>
              <div className="card !shadow-none px-4">{list(mine, true)}</div>
            </section>
            <section>
              <div className="eyebrow mb-1 px-1">About the family</div>
              <div className="card !shadow-none px-4">{list(family, false)}</div>
            </section>
          </>
        )}

        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Label text="Tell me something to remember" hint={isParent ? `Adds to ${groupName}.` : undefined}>
            <textarea className="field min-h-20 resize-y" rows={2} value={text} maxLength={200} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !('ontouchstart' in window)) { e.preventDefault(); add(); } }} />
          </Label>
          <div className="flex justify-end"><Btn type="submit" kind="primary" busy={adding} disabled={text.trim().length < 3}>Add</Btn></div>
        </form>
      </div>
    </Sheet>
  );
}

// ---------------- Streaming ----------------
interface StreamHandlers {
  status: (s: Status) => void; sources: (s: Sources) => void; token: (t: string) => void; actions: (a: Action[]) => void;
  remembered: (r: Remembered) => void; visual: (v: Visual) => void;
  chat: (chatId: number) => void; saved: (messageId: number) => void;
  done: (f: Flag) => void; error: (m: string) => void;
}
/** Web sources as they arrive (live or from a saved chat): only well-formed entries. */
const cleanSources = (j: any): Sources | null => (j && typeof j.query === 'string' && Array.isArray(j.results) ? {
  query: j.query,
  results: j.results.filter((r: any) => r && typeof r.title === 'string' && typeof r.url === 'string').map((r: any) => ({ title: r.title, url: r.url, site: typeof r.site === 'string' ? r.site : '' })),
} : null);

async function streamChat(message: string, web: 'auto' | 'on', chatId: number | null, signal: AbortSignal, h: StreamHandlers) {
  let res: Response;
  try {
    res = await fetch('/api/assistant/chat', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-Huddlenest': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, web, chatId }), signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    h.error('Can’t reach Huddlenest. Check that this device is connected.');
    return;
  }
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    h.error(j.error ?? 'Something went wrong');
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const dispatch = (block: string) => {
    let ev = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) return;
    let j: any;
    try { j = JSON.parse(data.join('\n')); } catch { return; }
    if (ev === 'status') h.status(j.state === 'drafting' ? 'drafting' : j.state === 'searching' ? 'searching' : j.state === 'drawing' ? 'drawing' : 'thinking');
    else if (ev === 'visual' && j.visual && typeof j.visual === 'object' && typeof j.visual.kind === 'string') h.visual(j.visual as Visual);
    else if (ev === 'sources' && cleanSources(j)) h.sources(cleanSources(j)!);
    else if (ev === 'chat' && typeof j.chatId === 'number') h.chat(j.chatId);
    else if (ev === 'saved' && typeof j.messageId === 'number') h.saved(j.messageId);
    else if (ev === 'token' && typeof j.t === 'string') h.token(j.t);
    else if (ev === 'actions' && Array.isArray(j.actions)) h.actions(j.actions as Action[]);
    else if (ev === 'remembered') {
      const saved: SavedMemory[] = Array.isArray(j.saved)
        ? j.saved.filter((s: any) => s && typeof s.id === 'number' && typeof s.text === 'string').map((s: any) => ({ id: s.id as number, text: s.text as string, shared: !!s.shared }))
        : [];
      const forgotten: number[] = Array.isArray(j.forgotten) ? j.forgotten.filter((n: unknown): n is number => typeof n === 'number') : [];
      if (saved.length || forgotten.length) h.remembered({ saved, forgotten });
    }
    else if (ev === 'done') h.done(j.flag === 'sensitive' || j.flag === 'blocked' ? j.flag : null);
    else if (ev === 'error') h.error(String(j.message ?? 'Something went wrong'));
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split(/\r?\n\r?\n/);
      buf = parts.pop() ?? '';
      parts.forEach(dispatch);
    }
    buf += dec.decode();
    if (buf.trim()) dispatch(buf);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    h.error('The connection dropped before the answer finished.');
  }
}

// ---------------- Saved chats ----------------
function ChatsSheet({ current, onOpen, onClose }: { current: number | null; onOpen: (id: number | 'new') => void; onClose: () => void }) {
  const { toast, isParent } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assistant-chats'], queryFn: () => api<ChatRow[]>('GET', '/assistant/chats') });
  const remove = async (c: ChatRow) => {
    if (!confirm(`Delete “${c.title || 'this chat'}”?`)) return;
    try {
      await api('DELETE', `/assistant/chats/${c.id}`);
      qc.invalidateQueries({ queryKey: ['assistant-chats'] });
      if (c.id === current) onOpen('new');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <Sheet title="Your chats" onClose={onClose} footer={<><span className="flex-1" /><Btn kind="primary" onClick={() => onOpen('new')}><RotateCcw size={16} /> New chat</Btn></>}>
      <p className="-mt-1 mb-3 text-sm text-muted">
        Only you can see these{isParent ? '' : ' here (your parents can still see your questions)'}. Chats are kept for 90 days after you last use them.
      </p>
      {q.isLoading ? <p className="py-6 text-center text-muted">Loading…</p>
        : !q.data?.length ? <p className="py-6 text-center text-muted">No saved chats yet.</p>
        : (
          <ul className="divide-y divide-line">
            {q.data.map((c) => (
              <li key={c.id} className="flex items-center gap-1">
                <button className={cx('min-w-0 flex-1 rounded-xl px-2 py-3 text-left transition hover:bg-sunk', c.id === current && 'bg-accent-soft')} onClick={() => onOpen(c.id)}>
                  <span className="block truncate font-semibold">{c.title || 'Chat'}</span>
                  <span className="text-sm text-muted">{ago(c.updatedAt)} · {c.questions} {c.questions === 1 ? 'question' : 'questions'}{c.id === current ? ' · open now' : ''}</span>
                </button>
                <IconBtn label={`Delete ${c.title || 'chat'}`} onClick={() => remove(c)}><Trash2 size={16} /></IconBtn>
              </li>
            ))}
          </ul>
        )}
    </Sheet>
  );
}

// ---------------- Page ----------------
export function Assistant() {
  const { isParent, toast, me } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assistant'], queryFn: () => api<AssistantInfo>('GET', '/assistant') });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [chatId, setChatId] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [chatsOpen, setChatsOpen] = useState(false);
  const enabled = !!q.data?.enabled;

  /** Show one of my saved chats (or a fresh one), and remember the choice on this device. */
  const openChat = useCallback(async (id: number | 'new') => {
    abort.current?.abort();
    writeOpenChat(me.id, id);
    if (id === 'new') { setChatId(null); setMsgs([]); return; }
    try {
      const c = await api<{ id: number; messages: any[] }>('GET', `/assistant/chats/${id}`);
      setChatId(c.id);
      setMsgs(fromSaved(c.messages));
      stick.current = true;
    } catch {
      setChatId(null); // deleted, or not this person's: start fresh
      setMsgs([]);
      writeOpenChat(me.id, 'new');
    }
  }, [me.id]);

  // On arrival: the chat this device had open, else my most recent one.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    (async () => {
      const saved = readOpenChat(me.id);
      let target: number | 'new' = saved ?? 'new';
      if (saved === null) {
        const list = await api<ChatRow[]>('GET', '/assistant/chats').catch(() => []);
        if (list[0]) target = list[0].id;
      }
      if (live) await openChat(target);
      if (live) setRestoring(false);
    })();
    return () => { live = false; };
  }, [enabled, me.id, openChat]);
  const [text, setText] = useState('');
  const [streaming, setStreaming] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const end = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const [webOn, setWebOn] = useState(() => readWebPref(isParent));
  const [memOpen, setMemOpen] = useState(false);
  const closeMem = useCallback(() => setMemOpen(false), []);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const onScroll = () => {
      const el = document.scrollingElement ?? document.documentElement;
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }, [text]);

  const info = q.data;
  const name = info?.name ?? '';
  const canType = !!info && info.enabled && info.online;
  const showWeb = !!info?.web;
  const webActive = showWeb && webOn;

  const patch = useCallback((id: number, fn: (m: Msg) => Partial<Msg>) => setMsgs((all) => all.map((m) => (m.id === id ? { ...m, ...fn(m) } : m))), []);

  const send = async (raw: string) => {
    const message = raw.trim();
    if (!message || streaming || !canType) return;
    setText('');
    stick.current = true;
    const uid = nextId.current++, aid = nextId.current++;
    setMsgs((all) => [
      ...all,
      { id: uid, role: 'user', text: message, actions: [], flag: null, error: null, streaming: false, status: null, sources: null, remembered: null, visual: null },
      { id: aid, role: 'assistant', text: '', actions: [], flag: null, error: null, streaming: true, status: 'thinking', sources: null, remembered: null, visual: null },
    ]);
    const ctl = new AbortController();
    abort.current = ctl;
    setStreaming(true);
    try {
      await streamChat(message, webActive ? 'on' : 'auto', chatId, ctl.signal, {
        chat: (id) => { setChatId(id); writeOpenChat(me.id, id); },
        saved: (serverId) => { patch(aid, () => ({ serverId, done: [] })); qc.invalidateQueries({ queryKey: ['assistant-chats'] }); },
        remembered: (remembered) => {
          patch(aid, () => ({ remembered }));
          qc.invalidateQueries({ queryKey: ['assistant-memories'] });
        },
        status: (s) => patch(aid, (m) => (m.text && s !== 'drawing' ? {} : { status: s })),
        visual: (visual) => patch(aid, () => ({ visual, status: null })),
        sources: (sources) => patch(aid, () => ({ sources, status: 'thinking' })),
        token: (t) => patch(aid, (m) => ({ text: m.text + t, status: null })),
        actions: (a) => patch(aid, (m) => ({ actions: [...m.actions, ...a], status: null })),
        done: (flag) => patch(aid, () => ({ flag })),
        error: (error) => patch(aid, () => ({ error })),
      });
    } catch { /* aborted */ }
    patch(aid, () => ({ streaming: false, status: null }));
    if (abort.current === ctl) { abort.current = null; setStreaming(false); }
  };

  const stop = () => abort.current?.abort();
  const reset = async () => {
    abort.current?.abort();
    abort.current = null;
    setStreaming(false);
    await openChat('new'); // the old chat stays in the list
    try { await api('POST', '/assistant/reset'); } catch (e) { toast((e as Error).message, 'error'); }
  };
  const markDone = (m: Msg, index: number) => {
    if (m.serverId === undefined) return;
    patch(m.id, (x) => ({ done: [...(x.done ?? []), index] }));
    api('POST', `/assistant/messages/${m.serverId}/done`, { index }).catch(() => {});
  };

  const suggestions = isParent ? PARENT_SUGGESTIONS : KID_SUGGESTIONS;

  return (
    <div className="rise mx-auto flex max-w-2xl flex-col">
      <header className="flex items-start gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="text-3xl font-bold tracking-tight break-words">{name ? `Ask ${name}` : 'Ask'}</h1>
          <p className="mt-1 text-sm text-muted">{isParent ? (info?.webSearch && info.webAvailable ? 'Runs on your home server. Questions that need current information may search the web.' : 'Runs on your home server. Nothing leaves the house.') : `${name ? `I’m ${name}, a helper` : 'I’m a helper'} that lives on your family’s computer. Your parents can see what you ask.`}</p>
        </div>
        {info?.enabled && <Btn small kind="ghost" className="!min-h-11" onClick={() => setMemOpen(true)}><Bookmark size={14} /><span className="max-sm:sr-only">Memory</span></Btn>}
        {info?.enabled && <Btn small kind="ghost" className="!min-h-11" onClick={() => setChatsOpen(true)}><History size={14} /><span className="max-sm:sr-only">Chats</span></Btn>}
        {msgs.length > 0 && <Btn small kind="ghost" className="!min-h-11" onClick={reset}><RotateCcw size={14} /><span className="max-sm:sr-only">New chat</span></Btn>}
      </header>
      {memOpen && info?.enabled && <MemorySheet enabled={!!info.memory} onClose={closeMem} />}
      {chatsOpen && <ChatsSheet current={chatId} onOpen={(id) => { setChatsOpen(false); setStreaming(false); openChat(id); }} onClose={() => setChatsOpen(false)} />}

      {q.isLoading && <p className="mt-8 text-center text-muted">Loading…</p>}
      {q.isError && (
        <div className="card mt-4 flex items-center gap-3 p-4" role="alert">
          <WifiOff size={20} className="shrink-0 text-muted" />
          <p className="min-w-0 flex-1 text-sm">{(q.error as Error).message}</p>
          <Btn small onClick={() => q.refetch()}>Retry</Btn>
        </div>
      )}
      {info && !info.enabled && (
        <Empty emoji="🌙" title={`${name || 'The helper'} is switched off`}>A parent has turned {name || 'the helper'} off for now. You can ask them to turn it back on.</Empty>
      )}
      {info && info.enabled && !info.online && (
        <div className="card mt-4 flex items-center gap-3 p-4" role="status">
          <WifiOff size={20} className="shrink-0 text-muted" />
          <p className="min-w-0 flex-1 text-sm">The home AI isn’t answering right now. It can take a moment to wake up.</p>
          <Btn small busy={q.isFetching} onClick={() => q.refetch()}>Retry</Btn>
        </div>
      )}

      {info && info.enabled && (
        <div className="mt-5 space-y-5 pb-36 md:pb-28">
          {msgs.length === 0 && !restoring && (
            <div className="pt-2">
              <div className="eyebrow mb-2 px-1">Try asking</div>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button key={s} type="button" disabled={!canType} onClick={() => send(s)}
                    className="min-h-11 rounded-full border border-line bg-surface px-4 py-2 text-left text-sm font-medium transition hover:bg-sunk active:scale-[0.98] disabled:opacity-50">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[85%] min-w-0 rounded-2xl rounded-br-lg bg-accent px-4 py-2.5 whitespace-pre-wrap break-words text-on-accent">{m.text}</div>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-2">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent" aria-hidden="true"><Lightbulb size={16} /></span>
              <div className="min-w-0 flex-1 space-y-2" aria-live={i === msgs.length - 1 ? 'polite' : undefined} aria-busy={m.streaming}>
                {(m.text || m.error) && (
                  <div className={cx('card inline-block max-w-full rounded-2xl rounded-tl-lg px-4 py-2.5 !shadow-none', m.error && 'border-bad/40')}>
                    {m.text && <RichText text={m.text} />}
                    {m.streaming && m.text && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-muted align-baseline" aria-hidden="true" />}
                    {m.error && <p role="alert" className={cx('text-sm font-semibold text-bad break-words', m.text && 'mt-2')}>{m.error}</p>}
                  </div>
                )}
                {m.streaming && m.status && (!m.text || m.status === 'drawing') && (
                  <div className="inline-flex min-h-9 animate-pulse items-center px-1 text-sm text-muted">{m.status === 'drafting' ? 'Drafting…' : m.status === 'searching' ? 'Searching the web…' : m.status === 'drawing' ? 'Drawing a picture…' : 'Thinking…'}</div>
                )}
                {m.visual && <VisualCard visual={m.visual} />}
                {m.sources && <SourcesNote sources={m.sources} />}
                {m.remembered && <RememberedNote r={m.remembered} />}
                {m.actions.map((a, j) => <ActionCard key={`${m.id}-${j}`} a={a} done={m.done?.includes(j)} onDone={() => markDone(m, j)} />)}
                {!isParent && !m.streaming && (m.flag === 'blocked' || m.flag === 'sensitive') && (
                  <p className="px-1 text-xs text-muted">This one is good to talk about with a parent.</p>
                )}
              </div>
            </div>
          ))}
          <div ref={end} className="h-px scroll-mb-44 md:scroll-mb-28" />
        </div>
      )}

      {info && info.enabled && (
        <form onSubmit={(e) => { e.preventDefault(); if (!streaming) send(text); }}
          className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 px-4 md:bottom-4 md:left-60">
          <div className="card mx-auto flex max-w-2xl items-end gap-1 !rounded-2xl py-1.5 pr-1.5 pl-4 !shadow-xl focus-within:border-accent">
            <textarea ref={area} className="max-h-[132px] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 outline-none placeholder:text-muted disabled:opacity-60" rows={1}
              value={text} maxLength={1000} disabled={!canType} aria-label={`Message ${name || 'the assistant'}`}
              placeholder={webActive ? (isParent ? 'Search the web for…' : 'Look it up…') : isParent ? 'Ask, or tell me what to add…' : name ? `Ask ${name} anything…` : 'Ask me anything…'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !('ontouchstart' in window)) { e.preventDefault(); if (!streaming) send(text); } }} />
            {showWeb && (
              <IconBtn type="button" label={isParent ? 'Search the web' : 'Look it up on kids’ websites'} aria-pressed={webOn} className={cx('!size-11', webOn && '!bg-accent-soft !text-accent')}
                onClick={() => { const n = !webOn; setWebOn(n); writeWebPref(isParent, n); }}><Globe size={18} /></IconBtn>
            )}
            {!streaming && <MicButton className="!size-11" value={text} onText={setText} onError={(m) => toast(m, 'error')} disabled={!canType} />}
            {streaming
              ? <IconBtn type="button" label="Stop" className="!bg-primary !text-on-primary focus-visible:outline-2 focus-visible:outline-accent" onClick={stop}><Square size={16} fill="currentColor" /></IconBtn>
              : <IconBtn type="submit" label="Send" className="!bg-primary !text-on-primary focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40" disabled={!canType || !text.trim()}><Send size={18} /></IconBtn>}
          </div>
        </form>
      )}
    </div>
  );
}

// ---------------- Settings section ----------------
function LogItem({ row, action, note, muted }: { row: LogRow; action?: ReactNode; note?: string; muted?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cx('py-3', muted && 'opacity-80')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">{ago(row.createdAt)}{note ? ` · ${note}` : ''}</span>
        {row.flag === 'sensitive' && <span className="rounded-full bg-note px-2 py-0.5 text-xs font-semibold">Sensitive</span>}
        {row.flag === 'blocked' && <span className="rounded-full bg-bad/10 px-2 py-0.5 text-xs font-semibold text-bad">Not answered</span>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      <p className="mt-1.5 font-medium break-words whitespace-pre-wrap">{row.question}</p>
      {row.search && <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted"><Globe size={12} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">Looked up: {row.search}</span></p>}
      {row.answer && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="mt-1 block min-h-11 w-full rounded-lg text-left text-sm text-muted hover:text-ink">
          <span className={cx('block break-words whitespace-pre-wrap', !open && 'line-clamp-2')}>{row.answer}</span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium">{open ? 'Show less' : 'Show full answer'}<ChevronDown size={12} className={cx('transition', open && 'rotate-180')} /></span>
        </button>
      )}
    </li>
  );
}

export function AssistantSettings() {
  const { isParent, toast } = useApp();
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ['assistant'], queryFn: () => api<AssistantInfo>('GET', '/assistant'), enabled: isParent });
  const [kids, setKids] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [web, setWeb] = useState(false);
  const [kidsWeb, setKidsWeb] = useState(false);
  const [kidSites, setKidSites] = useState('');
  const [memP, setMemP] = useState(true);
  const [memK, setMemK] = useState(true);
  const [saving, setSaving] = useState(false);
  const d = info.data;
  useEffect(() => {
    if (d && kids === null) { setKids(d.kidsEnabled ?? true); setNote(d.kidNote ?? ''); setName(d.name); setWeb(d.webSearch ?? false); setKidsWeb(d.kidsWeb ?? false); setKidSites((d.kidSites ?? []).join('\n')); setMemP(d.memoryParents ?? true); setMemK(d.memoryKids ?? true); }
  }, [d, kids]);
  if (!isParent || !d || kids === null || note === null) return null;

  const save = async () => {
    setSaving(true);
    try {
      await api('PUT', '/assistant/settings', { name, kidsEnabled: kids, kidNote: note, webSearch: web, kidsWeb, kidSites: kidSites.split('\n').map((x) => x.trim()).filter(Boolean), memoryParents: memP, memoryKids: memK });
      qc.invalidateQueries({ queryKey: ['assistant'] });
      toast('Saved');
    } catch (e) { toast((e as Error).message, 'error'); } finally { setSaving(false); }
  };
  return <>
    <SectionTitle>Assistant</SectionTitle>
    <div className="card space-y-4 p-4">
      <div className="flex items-center gap-2 text-sm font-medium" role="status">
        <span className={cx('size-2.5 rounded-full', d.online ? 'bg-good' : 'bg-bad')} aria-hidden="true" />
        {d.online ? 'Ready' : 'The home AI isn’t answering'}
      </div>
      <Label text="Name" hint="What your family calls the assistant. Leave it empty for no name.">
        <input className="field" value={name} maxLength={24} placeholder="For example Sunny" autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </Label>
      <Toggle label="Kids can use the assistant" on={kids} onChange={setKids} />
      <Label text="About our family (helps it answer well)" hint="For example the kids’ ages, or things you’d like it to keep in mind.">
        <textarea className="field min-h-24 resize-y" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
      </Label>
      <p className="text-sm text-muted">For kids, the assistant only gives kid-friendly answers and explains its thinking. It is a small AI and can be wrong, so you can always see what the kids asked.</p>
      <div>
        {d.webAvailable
          ? <Toggle label="Let parents’ questions search the web" on={web} onChange={setWeb} />
          : <div inert aria-disabled="true" className="opacity-50"><Toggle label="Let parents’ questions search the web" on={false} onChange={() => {}} /></div>}
        <p className="mt-1 text-sm text-muted">
          Off by default. When on, a short search phrase is sent from your home server to search engines for questions that need current information. The family calendar is never sent. Kids’ questions are covered by the separate switch below and only ever use the kids’ websites listed there.
          {!d.webAvailable && <span className="mt-1 block font-medium">Web search isn’t set up on the server.</span>}
        </p>
      </div>
      <div>
        {d.webAvailable
          ? <Toggle label="Let kids look things up on kids’ websites" on={kidsWeb} onChange={setKidsWeb} />
          : <div inert aria-disabled="true" className="opacity-50"><Toggle label="Let kids look things up on kids’ websites" on={false} onChange={() => {}} /></div>}
        {d.webAvailable && kidsWeb && (
          <div className="mt-2">
            <Label text="Kids’ websites">
              <textarea className="field min-h-24 resize-y" rows={7} value={kidSites} spellCheck={false} autoCapitalize="none" onChange={(e) => setKidSites(e.target.value)} />
            </Label>
            <p className="mt-1 text-sm text-muted">Kids’ questions only ever search these sites, only after the question is checked as safe, and they see site names but no links. One website per line, like kids.britannica.com.</p>
          </div>
        )}
      </div>
      <div>
        <Toggle label="Remember things parents tell it" on={memP} onChange={setMemP} />
        <Toggle label="Remember things kids tell it" on={memK} onChange={setMemK} />
        <p className="mt-1 text-sm text-muted">Memories are kept on your home server. You can see and delete them from the Memory button on the assistant’s page.</p>
      </div>
      <div className="flex justify-end"><Btn kind="primary" busy={saving} onClick={save}>Save</Btn></div>
    </div>
  </>;
}

// ---------------- What the kids asked: per child. Only flagged questions ask for attention ----------------
interface LogSummary { memberId: number; unseen: number; seen: number; total: number }
interface LogPage { rows: LogRow[]; more: boolean }
type LogView = 'new' | 'seen' | 'all';

/** One child's questions in a view (flagged and new, flagged and seen, or everything), loaded 30 at a time. */
function useLogPages(memberId: number, view: LogView, enabled: boolean) {
  const [pages, setPages] = useState(1);
  const q = useQuery({
    queryKey: ['assistant-log', 'kid', memberId, view, pages],
    enabled,
    queryFn: async () => {
      const rows: LogRow[] = [];
      let more = false;
      for (let i = 0; i < pages; i++) {
        const before = rows.length ? `&before=${rows[rows.length - 1].id}` : '';
        const p = await api<LogPage>('GET', `/assistant/log?member=${memberId}&view=${view}${before}`);
        rows.push(...p.rows);
        more = p.more;
        if (!more) break;
      }
      return { rows, more };
    },
    placeholderData: (prev) => prev,
  });
  useEffect(() => setPages(1), [memberId]);
  return { ...q, loadMore: () => setPages((n) => n + 1) };
}

const seenNote = (r: LogRow, byId: (id?: number | null) => { name: string } | undefined) =>
  r.seenAt ? `Seen${r.seenBy ? ` by ${byId(r.seenBy)?.name ?? 'a parent'}` : ''} ${ago(r.seenAt)}` : undefined;

/** Secondary: every question one child asked, flagged or not. */
function AllQuestionsSheet({ memberId, name, onClose }: { memberId: number; name: string; onClose: () => void }) {
  const { byId } = useApp();
  const list = useLogPages(memberId, 'all', true);
  const rows = list.data?.rows ?? [];
  return (
    <Sheet title={`Everything ${name} asked`} onClose={onClose}>
      <p className="text-sm text-muted">Every question from the last 90 days, newest first. Questions that needed a look are labelled.</p>
      {list.isLoading ? <p className="py-4 text-sm text-muted">Loading…</p>
        : rows.length === 0 ? <p className="py-4 text-sm text-muted">{name} hasn’t asked anything yet.</p>
          : <ul className="mt-2 divide-y divide-line">{rows.map((r) => <LogItem key={r.id} row={r} note={seenNote(r, byId)} />)}</ul>}
      {list.data?.more && <div className="border-t border-line py-2 text-center"><Btn small kind="ghost" onClick={list.loadMore}>Show older questions</Btn></div>}
    </Sheet>
  );
}

export function KidsQuestions() {
  const { isParent, kids, byId, toast } = useApp();
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ['assistant-log', 'summary'], queryFn: () => api<LogSummary[]>('GET', '/assistant/log/summary'), enabled: isParent });
  const [pick, setPick] = useState<number | null>(null);
  const [showSeen, setShowSeen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const counts = new Map((summary.data ?? []).map((s) => [s.memberId, s]));
  // Kids still in the family first, then anyone removed who still has questions on record.
  const people = [...kids.map((k) => k.id), ...[...counts.keys()].filter((id) => !kids.some((k) => k.id === id))];
  const firstNew = people.find((id) => (counts.get(id)?.unseen ?? 0) > 0);
  const current = pick !== null && people.includes(pick) ? pick : (firstNew ?? people[0] ?? 0);
  const fresh = useLogPages(current, 'new', isParent && current > 0);
  const seen = useLogPages(current, 'seen', isParent && current > 0 && showSeen);
  useEffect(() => setShowSeen(false), [current]);
  if (!isParent || !people.length) return null;

  const name = byId(current)?.name ?? 'Someone';
  const c = counts.get(current);
  const mark = async (b: { ids?: number[]; memberId?: number; upTo?: number; seen?: boolean }, msg: string) => {
    setBusy(true);
    try {
      await api('POST', '/assistant/log/seen', b);
      await qc.invalidateQueries({ queryKey: ['assistant-log'] });
      toast(msg);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const newRows = fresh.data?.rows ?? [];
  const total = c?.total ?? 0;

  return <>
    <SectionTitle>Kids’ questions to look at</SectionTitle>
    {people.length > 1 && (
      <div className="mb-2 flex flex-wrap gap-2" role="tablist" aria-label="Choose a child">
        {people.map((id) => {
          const m = byId(id);
          const n = counts.get(id)?.unseen ?? 0;
          const on = id === current;
          return (
            <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setPick(id)}
              aria-label={`${m?.name ?? 'Someone'}${n ? `, ${n} to look at` : ''}`}
              className={cx('flex min-h-11 items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm font-medium transition',
                on ? 'border-ink bg-surface text-ink' : 'border-line text-muted hover:text-ink')}>
              <Avatar m={m} size={30} />{m?.name ?? 'Someone'}
              {n > 0 && <span className="tnum rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-on-accent" aria-hidden="true">{n}</span>}
            </button>
          );
        })}
      </div>
    )}

    <div className="card px-4">
      {newRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line py-3">
          <span className="min-w-0 flex-1 font-semibold">{c?.unseen ?? newRows.length} from {name} worth a look</span>
          <Btn small disabled={busy} onClick={() => mark({ memberId: current, upTo: newRows[0].id }, `Marked ${name}’s questions as seen`)}>
            <Check size={14} /> Mark all as seen
          </Btn>
        </div>
      )}
      {fresh.isLoading ? <p className="py-4 text-sm text-muted">Loading…</p>
        : newRows.length === 0
          ? <p className="py-4 text-sm text-muted">Nothing from {name} needs your attention.</p>
          : <ul className="divide-y divide-line">{newRows.map((r) => (
            <LogItem key={r.id} row={r} action={<Btn small kind="ghost" disabled={busy} onClick={() => mark({ ids: [r.id] }, 'Marked as seen')} aria-label="Mark this question as seen"><Check size={14} /> Seen</Btn>} />
          ))}</ul>}
      {fresh.data?.more && <div className="border-t border-line py-2 text-center"><Btn small kind="ghost" onClick={fresh.loadMore}>Show older ones</Btn></div>}

      {(c?.seen ?? 0) > 0 && (
        <div className="border-t border-line">
          <button type="button" aria-expanded={showSeen} onClick={() => setShowSeen(!showSeen)}
            className="flex min-h-12 w-full items-center gap-2 text-left text-sm font-medium text-muted hover:text-ink">
            <ChevronDown size={16} className={cx('transition', showSeen && 'rotate-180')} />
            Already seen ({c!.seen})
          </button>
          {showSeen && <>
            {seen.isLoading ? <p className="pb-4 text-sm text-muted">Loading…</p>
              : <ul className="divide-y divide-line border-t border-line">{(seen.data?.rows ?? []).map((r) => (
                <LogItem key={r.id} row={r} muted note={seenNote(r, byId)}
                  action={<Btn small kind="ghost" disabled={busy} onClick={() => mark({ ids: [r.id], seen: false }, 'Moved back')} aria-label="Move this question back to the list"><RotateCcw size={14} /> Move back</Btn>} />
              ))}</ul>}
            {seen.data?.more && <div className="border-t border-line py-2 text-center"><Btn small kind="ghost" onClick={seen.loadMore}>Show more</Btn></div>}
          </>}
        </div>
      )}
    </div>
    <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-1">
      <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
        Only questions the assistant marked sensitive or didn’t answer show here. It can miss things, so everything is kept for 90 days.
        Marking as seen just tidies this list; nothing is deleted.
      </p>
      {total > 0 && (
        <button type="button" onClick={() => setShowAll(true)} className="min-h-11 text-sm font-medium text-muted underline underline-offset-2 hover:text-ink">
          {total === 1 ? `See ${name}’s question` : `See all ${total} of ${name}’s questions`}
        </button>
      )}
    </div>
    {showAll && <AllQuestionsSheet memberId={current} name={name} onClose={() => setShowAll(false)} />}
  </>;
}
