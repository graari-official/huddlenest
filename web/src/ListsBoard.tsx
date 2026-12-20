import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Check, Pencil, Pin, PinOff, Plus, Send, SmilePlus, Trash2, X } from 'lucide-react';
import { EMOJI, ago, api, colorOf, useApp, type Member } from './lib';
import { splitMentions } from './mentions';
import { Avatar, Btn, EmojiPick, Empty, ErrorNote, IconBtn, Label, Sheet, cx, useBusy } from './ui';
import { Emoji } from './Emoji';
import { MicButton } from './Dictate';

interface Item { id: number; text: string; done: boolean; addedBy: number | null }
interface List { id: number; title: string; emoji: string; items: Item[] }

export function Lists() {
  const { isParent, byId, toast } = useApp();
  const qc = useQueryClient();
  const { data: lists = [], isLoading } = useQuery({ queryKey: ['lists'], queryFn: () => api<List[]>('GET', '/lists') });
  const [sel, setSel] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [edit, setEdit] = useState<List | 'new' | null>(null);
  const list = lists.find((l) => l.id === sel) ?? lists[0];
  const refresh = () => qc.invalidateQueries({ queryKey: ['lists'] });
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { toast((e as Error).message, 'error'); } refresh(); };

  const add = () => {
    const t = text.trim();
    if (!t || !list) return;
    setText('');
    act(() => api('POST', `/lists/${list.id}/items`, { text: t }));
  };
  const toggle = (it: Item) => {
    qc.setQueryData<List[]>(['lists'], (old) => old?.map((l) => ({ ...l, items: l.items.map((i) => (i.id === it.id ? { ...i, done: !i.done } : i)) })));
    act(() => api('PATCH', `/items/${it.id}`, { done: !it.done }));
  };
  const open = list?.items.filter((i) => !i.done) ?? [];
  const done = list?.items.filter((i) => i.done) ?? [];

  return (
    <div className="rise mx-auto max-w-2xl">
      <header className="flex items-center gap-2">
        <h1 className="mr-auto text-3xl font-bold">Lists</h1>
        {isParent && list && <IconBtn label="Edit this list" onClick={() => setEdit(list)}><Pencil size={18} /></IconBtn>}
        {isParent && <Btn small onClick={() => setEdit('new')}><Plus size={16} /> List</Btn>}
      </header>
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {lists.map((l) => (
          <button key={l.id} onClick={() => setSel(l.id)} aria-pressed={l.id === list?.id}
            className={cx('flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 font-semibold transition', l.id === list?.id ? 'border-accent bg-accent-soft' : 'border-line text-muted')}>
            <Emoji e={l.emoji} size={18} />{l.title}
            {l.items.some((i) => !i.done) && <span className="tnum rounded-full bg-surface px-1.5 text-xs">{l.items.filter((i) => !i.done).length}</span>}
          </button>
        ))}
      </div>
      {!list ? <Empty emoji="📝" title={isLoading ? 'Loading…' : 'No lists yet'}>{isParent ? 'Make one for groceries, packing or to-dos.' : 'Ask a parent to make one.'}</Empty> : <>
        <form className="card mt-3 flex items-center gap-1 py-1.5 pr-1.5 pl-4" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="min-h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" value={text} onChange={(e) => setText(e.target.value)}
            placeholder={`Add to ${list.title}…`} aria-label={`Add to ${list.title}`} maxLength={120} enterKeyHint="done" />
          <IconBtn label="Add" className="!bg-primary !text-on-primary" disabled={!text.trim()}><Plus size={20} /></IconBtn>
        </form>
        <div className="card mt-3 p-2">
          {open.length === 0 && done.length === 0 && <Empty emoji={list.emoji} title="All clear">Add the first thing above.</Empty>}
          {open.length === 0 && done.length > 0 && <p className="px-3 py-4 text-center font-medium text-muted">Everything’s ticked off!</p>}
          {[...open, ...done].map((it) => (
            <div key={it.id} className="group flex items-center gap-1">
              <button onClick={() => toggle(it)} aria-pressed={it.done} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left hover:bg-sunk">
                <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg border transition', it.done ? 'border-good bg-good text-white' : 'border-line')}>{it.done && <Check size={16} strokeWidth={3.5} />}</span>
                <span className={cx('min-w-0 flex-1 truncate font-semibold', it.done && 'text-muted line-through')}>{it.text}</span>
                {byId(it.addedBy) && <span className="opacity-70" title={`Added by ${byId(it.addedBy)!.name}`}><Emoji e={byId(it.addedBy)!.emoji} size={14} /></span>}
              </button>
              <IconBtn label={`Delete ${it.text}`} onClick={() => act(() => api('DELETE', `/items/${it.id}`))} className="sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"><X size={16} /></IconBtn>
            </div>
          ))}
        </div>
        {done.length > 0 && <div className="mt-2 text-right"><Btn small kind="ghost" onClick={() => act(() => api('POST', `/lists/${list.id}/clear-done`))}>Clear {done.length} ticked</Btn></div>}
      </>}
      {edit && <ListForm item={edit === 'new' ? undefined : edit} onClose={() => { setEdit(null); refresh(); }} />}
    </div>
  );
}
function ListForm({ item, onClose }: { item?: List; onClose: () => void }) {
  const [f, setF] = useState({ title: item?.title ?? '', emoji: item?.emoji ?? '📝' });
  const { busy, error, run } = useBusy();
  return (
    <Sheet title={item ? 'Edit list' : 'New list'} onClose={onClose}
      footer={<>
        {item && <Btn kind="danger" onClick={() => confirm(`Delete “${item.title}” and everything on it?`) && run(async () => { await api('DELETE', `/lists/${item.id}`); onClose(); })}>Delete</Btn>}
        <span className="flex-1" />
        <Btn kind="primary" busy={busy} disabled={!f.title.trim()} onClick={() => run(async () => { await api(item ? 'PATCH' : 'POST', item ? `/lists/${item.id}` : '/lists', f); onClose(); })}>Save</Btn>
      </>}>
      <div className="space-y-4">
        <Label text="Name"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Camping trip" maxLength={40} autoFocus /></Label>
        <EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={EMOJI.lists} />
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}

// ---------------- Family board ----------------
interface Msg { id: number; authorId: number | null; body: string; pinned: boolean; createdAt: string; reactions: { memberId: number; emoji: string }[] }
const REACTIONS = ['❤️', '👍', '😂', '🎉', '😮', '🙏'];

const MENTION_TRIGGER = /(^|[^\p{L}\p{N}_])@([\p{L}\p{N}_ .'-]{0,30})$/u;

/** Message text with @mentions rendered as chips. `mine` = sitting on the accent bubble. */
function MentionText({ body, members, mine }: { body: string; members: Member[]; mine?: boolean }) {
  return (
    <>
      {splitMentions(body, members).map((p, i) => {
        const mem = p.memberId === undefined ? undefined : members.find((x) => x.id === p.memberId);
        if (!mem) return <span key={i}>{p.text}</span>;
        return (
          <span key={i} title={mem.name} style={{ '--c': colorOf(mem) } as CSSProperties}
            className={cx('rounded-md px-1 font-semibold', mine ? 'bg-white/20' : 'tint tint-ink')}>{p.text}</span>
        );
      })}
    </>
  );
}

export function Board() {
  const { me, isParent, byId, toast, members } = useApp();
  const qc = useQueryClient();
  const { data: msgs = [], isLoading } = useQuery({ queryKey: ['messages'], queryFn: () => api<Msg[]>('GET', '/messages') });
  // Opening the Board marks what is on screen as seen, which clears the unread badge.
  const newest = msgs.reduce((m, x) => Math.max(m, x.id), 0);
  useEffect(() => {
    if (!newest) return;
    api('POST', '/messages/seen', { lastId: newest }).then(() => qc.invalidateQueries({ queryKey: ['board-unread'] })).catch(() => {});
  }, [newest, qc]);
  const [text, setText] = useState('');
  const [picker, setPicker] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const skipEval = useRef(false);
  const blurTimer = useRef<number | undefined>(undefined);
  const listId = useId();
  const [frag, setFrag] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const refresh = () => qc.invalidateQueries({ queryKey: ['messages'] });
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { toast((e as Error).message, 'error'); } refresh(); };
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    setFrag(null);
    act(() => api('POST', '/messages', { body: t }));
  };
  const options = frag === null ? [] : (() => {
    const f = frag.toLowerCase();
    return members.filter((x) => x.name.toLowerCase().startsWith(f)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 6);
  })();
  const open = options.length > 0;
  const optId = (i: number) => `${listId}-opt-${i}`;
  const evaluate = (el: HTMLTextAreaElement | null) => {
    if (!el || skipEval.current) return;
    const m = MENTION_TRIGGER.exec(el.value.slice(0, el.selectionStart));
    const next = m ? m[2] : null;
    if (next !== frag) setActive(0);
    setFrag(next);
  };
  const insert = (mem: Member) => {
    const el = ta.current;
    if (!el) return;
    const caret = el.selectionStart;
    const m = MENTION_TRIGGER.exec(el.value.slice(0, caret));
    if (!m) return;
    const start = caret - m[2].length - 1;
    const ins = '@' + mem.name + ' ';
    const pos = start + ins.length;
    skipEval.current = true;
    setText(el.value.slice(0, start) + ins + el.value.slice(caret));
    setFrag(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
      requestAnimationFrame(() => { skipEval.current = false; });
    });
  };
  const startMention = () => {
    const el = ta.current;
    if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd;
    const prev = el.value.charAt(s - 1);
    const ins = s > 0 && !/\s/.test(prev) ? ' @' : '@';
    const pos = s + ins.length;
    setText(el.value.slice(0, s) + ins + el.value.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
      evaluate(el);
    });
  };
  const pinned = msgs.filter((m) => m.pinned);
  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <h1 className="text-3xl font-bold">Board</h1>
      {pinned.length > 0 && (
        <div className="mt-3 space-y-2">
          {pinned.map((m) => (
            <div key={m.id} className="flex items-start gap-2 rounded-xl bg-note p-3">
              <Pin size={16} className="mt-1 shrink-0 text-muted" />
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words"><MentionText body={m.body} members={members} /></p>
              {isParent && <IconBtn label="Unpin" className="-my-2" onClick={() => act(() => api('POST', `/messages/${m.id}/pin`, { pinned: false }))}><PinOff size={16} /></IconBtn>}
            </div>
          ))}
        </div>
      )}
      <div className="mt-4 space-y-4 pb-24">
        {!isLoading && msgs.length === 0 && <Empty emoji="💬" title="Say hi!">Notes for the whole family live here. Parents can pin the important ones.</Empty>}
        {msgs.filter((m) => !m.pinned).map((m) => {
          const a = byId(m.authorId);
          const mine = m.authorId === me.id;
          const tagsMe = !mine && splitMentions(m.body, members).some((p) => p.memberId === me.id);
          const groups = REACTIONS.map((e) => ({ e, who: m.reactions.filter((r) => r.emoji === e) })).filter((g) => g.who.length);
          return (
            <div key={m.id} className={cx('group flex items-end gap-2', mine && 'flex-row-reverse')}>
              <Avatar m={a} size={32} />
              <div className={cx('max-w-[80%] min-w-0', mine && 'text-right')}>
                <div className="mb-0.5 px-1 text-xs font-medium text-muted">{a?.name ?? 'Someone'} · {ago(m.createdAt)}{tagsMe && <span className="ml-1.5 font-semibold text-ink">· mentioned you</span>}</div>
                <div className={cx('inline-block rounded-2xl px-4 py-2.5 text-left whitespace-pre-wrap break-words', mine ? 'rounded-br-lg bg-accent text-on-accent' : 'card rounded-bl-lg !shadow-none', tagsMe && 'ring-2 ring-accent')}><MentionText body={m.body} members={members} mine={mine} /></div>
                <div className={cx('mt-1 flex flex-wrap items-center gap-1', mine && 'justify-end')}>
                  {groups.map((g) => (
                    <button key={g.e} onClick={() => act(() => api('POST', `/messages/${m.id}/react`, { emoji: g.e }))} title={g.who.map((r) => byId(r.memberId)?.name).join(', ')}
                      className={cx('tnum rounded-full border px-2 py-0.5 text-sm font-medium', g.who.some((r) => r.memberId === me.id) ? 'border-accent bg-accent-soft' : 'border-line bg-surface')}>
                      <Emoji e={g.e} size={14} /> {g.who.length}
                    </button>
                  ))}
                  {picker === m.id ? (
                    <span className="card flex gap-0.5 rounded-full p-1">
                      {REACTIONS.map((e) => <button key={e} className="grid size-9 place-items-center rounded-full hover:bg-sunk" onClick={() => { setPicker(null); act(() => api('POST', `/messages/${m.id}/react`, { emoji: e })); }}><Emoji e={e} size={18} /></button>)}
                    </span>
                  ) : <IconBtn label="React" className="!size-8" onClick={() => setPicker(m.id)}><SmilePlus size={16} /></IconBtn>}
                  {isParent && <IconBtn label="Pin" className="!size-8" onClick={() => act(() => api('POST', `/messages/${m.id}/pin`, { pinned: true }))}><Pin size={15} /></IconBtn>}
                  {(isParent || mine) && <IconBtn label="Delete message" className="!size-8" onClick={() => confirm('Delete this message?') && act(() => api('DELETE', `/messages/${m.id}`))}><Trash2 size={15} /></IconBtn>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(); }}
        className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 px-4 md:bottom-4 md:left-60">
        <div className="relative mx-auto max-w-2xl">
          {open && (
            <div id={listId} role="listbox" aria-label="Mention someone" className="card absolute bottom-full left-0 mb-2 w-64 max-w-full !rounded-2xl p-1 !shadow-xl">
              {options.map((mem, i) => (
                <div key={mem.id} id={optId(i)} role="option" aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); insert(mem); }} onMouseEnter={() => setActive(i)}
                  className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 font-semibold', i === active && 'bg-sunk')}>
                  <Avatar m={mem} size={28} />
                  <span className="min-w-0 truncate">{mem.name}</span>
                </div>
              ))}
            </div>
          )}
          <div className="card flex items-end gap-1 !rounded-2xl py-1.5 pr-1.5 pl-4 !shadow-xl">
            <textarea ref={ta} className="max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 outline-none placeholder:text-muted" rows={1} value={text} maxLength={1000}
              onChange={(e) => { skipEval.current = false; setText(e.target.value); evaluate(e.currentTarget); }} placeholder="Write to the family…" aria-label="Message"
              aria-autocomplete="list" aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open ? optId(active) : undefined}
              onSelect={(e) => evaluate(e.currentTarget)} onClick={(e) => evaluate(e.currentTarget)}
              onFocus={() => window.clearTimeout(blurTimer.current)}
              onBlur={() => { blurTimer.current = window.setTimeout(() => setFrag(null), 150); }}
              onKeyUp={(e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== 'Tab' && e.key !== 'Escape') evaluate(e.currentTarget); }}
              onKeyDown={(e) => {
                if (open && !e.nativeEvent.isComposing) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % options.length); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + options.length) % options.length); return; }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(options[Math.min(active, options.length - 1)]); return; }
                  if (e.key === 'Escape') { e.preventDefault(); setFrag(null); return; }
                }
                if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(); }
              }} />
            <IconBtn type="button" label="Mention someone" onClick={startMention}><AtSign size={18} /></IconBtn>
            <MicButton value={text} onText={setText} onError={(m) => toast(m, 'error')} />
            <IconBtn label="Send" className="!bg-primary !text-on-primary" disabled={!text.trim()}><Send size={18} /></IconBtn>
          </div>
        </div>
      </form>
    </div>
  );
}
