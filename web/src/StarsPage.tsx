import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Settings2 } from 'lucide-react';
import { EMOJI, type Member, ago, api, relDay, useApp } from './lib';
import { type Chore, ChoreList, QuestBar, type Reward, useChores, useRewards, useStars } from './shared';
import { Avatar, Btn, DayChips, EmojiPick, Empty, ErrorNote, IconBtn, Label, MemberChips, SectionTitle, Seg, Sheet, Stars, confetti, cx, useBusy } from './ui';
import { Emoji } from './Emoji';

type Editing = { kind: 'chore'; item?: Chore } | { kind: 'reward'; item?: Reward } | { kind: 'quest' } | { kind: 'adjust' } | { kind: 'manage' } | null;

export function StarsPage() {
  const { me, kids, isParent, today, toast } = useApp();
  const qc = useQueryClient();
  const [kidId, setKidId] = useState(me.role === 'kid' ? me.id : kids[0]?.id);
  const kid = kids.find((k) => k.id === kidId) ?? kids[0];
  const stars = useStars();
  const chores = useChores(today);
  const rewards = useRewards();
  const ledger = useQuery({ queryKey: ['ledger', kid?.id], queryFn: () => api<any[]>('GET', `/ledger?memberId=${kid!.id}`), enabled: !!kid });
  const [edit, setEdit] = useState<Editing>(null);
  const refresh = () => ['rewards', 'stars', 'ledger', 'chores'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  if (!kid) {
    return <Empty emoji="⭐" title="Stars are for kids">Add a kid in Settings → Family, then give them chores and rewards here.</Empty>;
  }
  const s = stars.data?.kids.find((k) => k.memberId === kid.id);
  const balance = s?.balance ?? 0;
  const canAct = isParent || me.id === kid.id;
  const pending = rewards.data?.pending.filter((r) => r.memberId === kid.id) ?? [];

  const redeem = async (r: Reward) => {
    try {
      await api('POST', `/rewards/${r.id}/redeem`, { memberId: kid.id });
      confetti();
      toast(isParent ? 'Requested' : 'Asked! A parent will say yes or no.');
    } catch (e) { toast((e as Error).message, 'error'); }
    refresh();
  };
  const cancel = async (id: number) => {
    try { await api('POST', `/redemptions/${id}/decide`, { decision: 'cancel' }); toast('Stars are back'); } catch (e) { toast((e as Error).message, 'error'); }
    refresh();
  };

  return (
    <div className="rise">
      <header className="flex items-center gap-3">
        <h1 className="mr-auto text-3xl font-bold">Stars</h1>
        {isParent && <Btn small onClick={() => setEdit({ kind: 'manage' })}><Settings2 size={16} /> Manage</Btn>}
      </header>
      {isParent && kids.length > 1 && (
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
          {kids.map((k) => (
            <button key={k.id} onClick={() => setKidId(k.id)} aria-pressed={k.id === kid.id}
              className={cx('flex items-center gap-2 rounded-full border py-1 pr-4 pl-1 font-semibold transition', k.id === kid.id ? 'border-accent bg-accent-soft' : 'border-line text-muted')}>
              <Avatar m={k} size={32} />{k.name}
            </button>
          ))}
        </div>
      )}

      <div className="card mt-4 flex items-center gap-4 p-5">
        <Avatar m={kid} size={64} />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-muted">{kid.name} has</div>
          <div key={balance} className="tnum pop origin-left text-5xl leading-none font-bold"><Emoji e="⭐" size={36} /> {balance}</div>
        </div>
        <div className="text-right text-sm font-semibold">
          <div className="tnum">{(s?.streak ?? 0) > 0 ? <><Emoji e="🔥" size={14} /> {s!.streak}-day streak</> : 'Start a streak today!'}</div>
          <div className="tnum text-muted">+{s?.weekEarned ?? 0} this week</div>
        </div>
      </div>
      {stars.data?.quest && <div className="mt-3"><QuestBar q={stars.data.quest} /></div>}

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <SectionTitle>Chores</SectionTitle>
          <div className="card p-2"><ChoreList kid={kid} chores={chores.data ?? []} date={today} canTick={canAct} /></div>

          <SectionTitle>History</SectionTitle>
          <div className="card divide-y divide-line px-4">
            {ledger.data?.length ? ledger.data.slice(0, 12).map((l) => (
              <div key={l.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{l.note || l.kind}</span><span className="text-xs text-muted">{ago(l.createdAt + 'Z')}</span></span>
                <span className={cx('tnum font-semibold', l.delta > 0 ? 'text-good' : 'text-muted')}>{l.delta > 0 ? '+' : ''}{l.delta}</span>
              </div>
            )) : <p className="py-4 text-center text-muted">No stars yet. Tick a chore to earn the first one!</p>}
          </div>
        </section>

        <section>
          <SectionTitle>Rewards</SectionTitle>
          {pending.map((r) => (
            <div key={r.id} className="card mb-2 flex items-center gap-3 p-3">
              <Emoji e={r.emoji} size={24} />
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{r.title}</span><span className="text-sm text-muted">Waiting for a parent <Emoji e="⏳" size={14} /></span></span>
              {canAct && <Btn small kind="ghost" onClick={() => cancel(r.id)}>Cancel</Btn>}
            </div>
          ))}
          {rewards.data?.rewards.length ? (
            <div className="grid grid-cols-2 gap-3">
              {rewards.data.rewards.map((r) => {
                const need = r.cost - balance;
                return (
                  <div key={r.id} className="card flex flex-col items-center gap-1 p-4 text-center">
                    <Emoji e={r.emoji} size={36} />
                    <span className="leading-tight font-semibold">{r.title}</span>
                    <Stars n={r.cost} size="sm" />
                    {need > 0 ? (
                      <div className="mt-2 w-full">
                        <div className="h-2 overflow-hidden rounded-full bg-sunk"><div className="h-full rounded-full bg-star" style={{ width: `${(balance / r.cost) * 100}%` }} /></div>
                        <span className="tnum mt-1 block text-xs font-medium text-muted">{need} more to go</span>
                      </div>
                    ) : <Btn small kind="primary" className="mt-2 w-full" disabled={!canAct} onClick={() => redeem(r)}>Get it!</Btn>}
                  </div>
                );
              })}
            </div>
          ) : <div className="card"><Empty emoji="🎁" title="No rewards yet">{isParent ? 'Add a few in Manage: movie pick, extra screen time, ice cream…' : 'Ask a parent to add some!'}</Empty></div>}
        </section>
      </div>

      {edit?.kind === 'manage' && <Manage chores={chores.data ?? []} rewards={rewards.data?.rewards ?? []} hasQuest={!!stars.data?.quest} onEdit={setEdit} onClose={() => setEdit(null)} />}
      {edit?.kind === 'chore' && <ChoreForm item={edit.item} kids={kids} onClose={() => { setEdit({ kind: 'manage' }); refresh(); }} />}
      {edit?.kind === 'reward' && <RewardForm item={edit.item} onClose={() => { setEdit({ kind: 'manage' }); refresh(); }} />}
      {edit?.kind === 'quest' && <QuestForm onClose={() => { setEdit(null); refresh(); }} />}
      {edit?.kind === 'adjust' && <AdjustForm kid={kid} onClose={() => { setEdit(null); refresh(); }} />}
    </div>
  );
}

function Manage({ chores, rewards, hasQuest, onEdit, onClose }: { chores: Chore[]; rewards: Reward[]; hasQuest: boolean; onEdit: (e: Editing) => void; onClose: () => void }) {
  const { byId, today } = useApp();
  return (
    <Sheet title="Manage stars" onClose={onClose}>
      <SectionTitle action={<Btn small kind="primary" onClick={() => onEdit({ kind: 'chore' })}><Plus size={14} /> Chore</Btn>}>Chores</SectionTitle>
      <div className="card divide-y divide-line px-3">
        {chores.length ? chores.map((c) => (
          <div key={c.id} className="flex items-center gap-2 py-2">
            <Emoji e={c.emoji} size={20} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.title}</span>
              <span className="text-xs text-muted">{c.freq === 'once' ? `One time, ${relDay(c.dueOn!, today)}` : c.freq === 'weekly' ? 'Weekly' : c.days ? 'Some days' : 'Every day'} · {c.memberIds.map((id) => byId(id)?.name).join(', ')}</span></span>
            <Stars n={c.points} size="sm" />
            <IconBtn label={`Edit ${c.title}`} onClick={() => onEdit({ kind: 'chore', item: c })}><Pencil size={16} /></IconBtn>
          </div>
        )) : <p className="py-3 text-muted">No chores yet.</p>}
      </div>
      <SectionTitle action={<Btn small kind="primary" onClick={() => onEdit({ kind: 'reward' })}><Plus size={14} /> Reward</Btn>}>Rewards</SectionTitle>
      <div className="card divide-y divide-line px-3">
        {rewards.length ? rewards.map((r) => (
          <div key={r.id} className="flex items-center gap-2 py-2">
            <Emoji e={r.emoji} size={20} /><span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
            <Stars n={r.cost} size="sm" />
            <IconBtn label={`Edit ${r.title}`} onClick={() => onEdit({ kind: 'reward', item: r })}><Pencil size={16} /></IconBtn>
          </div>
        )) : <p className="py-3 text-muted">No rewards yet.</p>}
      </div>
      <SectionTitle>More</SectionTitle>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => onEdit({ kind: 'quest' })}>{hasQuest ? 'Change' : 'Start a'} family quest</Btn>
        <Btn onClick={() => onEdit({ kind: 'adjust' })}>Give or take stars</Btn>
      </div>
    </Sheet>
  );
}

function ChoreForm({ item, kids, onClose }: { item?: Chore; kids: Member[]; onClose: () => void }) {
  const { today } = useApp();
  const [f, setF] = useState({
    title: item?.title ?? '', emoji: item?.emoji ?? '🛏️', points: item?.points ?? 2, freq: item?.freq ?? ('daily' as Chore['freq']), dueOn: item?.dueOn ?? today,
    days: item?.days ?? [0, 1, 2, 3, 4, 5, 6], memberIds: item?.memberIds ?? kids.map((k) => k.id),
  });
  const { busy, error, run } = useBusy();
  const save = () => run(async () => {
    const b = { ...f, days: f.freq === 'daily' && f.days.length < 7 ? f.days : null, dueOn: f.freq === 'once' ? f.dueOn : null };
    await api(item ? 'PATCH' : 'POST', item ? `/chores/${item.id}` : '/chores', b);
    onClose();
  });
  return (
    <Sheet title={item ? 'Edit chore' : 'New chore'} onClose={onClose}
      footer={<>
        {item && <Btn kind="danger" onClick={() => run(async () => { await api('DELETE', `/chores/${item.id}`); onClose(); })}>Remove</Btn>}
        <span className="flex-1" /><Btn kind="primary" busy={busy} disabled={!f.title.trim()} onClick={save}>Save</Btn>
      </>}>
      <div className="space-y-4">
        <Label text="Chore"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Make your bed" maxLength={80} autoFocus /></Label>
        <EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={EMOJI.chores} />
        <Label text="Who"><MemberChips members={kids} value={f.memberIds} onChange={(memberIds) => setF({ ...f, memberIds })} /></Label>
        <Label text="How often">
          <Seg value={f.freq} onChange={(freq) => setF({ ...f, freq })} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'once', label: 'One time' }]} />
        </Label>
        {f.freq === 'daily' && <DayChips value={f.days} onChange={(days) => setF({ ...f, days })} />}
        {f.freq === 'once' && (
          <Label text="Day" hint="It shows up on this day and stays until it’s done.">
            <input className="field" type="date" value={f.dueOn} onChange={(e) => e.target.value && setF({ ...f, dueOn: e.target.value })} required />
          </Label>
        )}
        <Label text="Stars"><Stepper value={f.points} onChange={(points) => setF({ ...f, points })} min={0} max={100} /></Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}
function Stepper({ value, onChange, min, max, step = 1 }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number }) {
  return (
    <div className="flex items-center gap-3">
      <Btn type="button" small onClick={() => onChange(Math.max(min, value - step))} aria-label="Less">−</Btn>
      <input className="field tnum !w-24 text-center text-lg font-semibold" type="number" inputMode="numeric" value={value} min={min} max={max}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Math.round(+e.target.value || 0))))} />
      <Btn type="button" small onClick={() => onChange(Math.min(max, value + step))} aria-label="More">+</Btn>
    </div>
  );
}
function RewardForm({ item, onClose }: { item?: Reward; onClose: () => void }) {
  const [f, setF] = useState({ title: item?.title ?? '', emoji: item?.emoji ?? '🎬', cost: item?.cost ?? 20 });
  const { busy, error, run } = useBusy();
  return (
    <Sheet title={item ? 'Edit reward' : 'New reward'} onClose={onClose}
      footer={<>
        {item && <Btn kind="danger" onClick={() => run(async () => { await api('DELETE', `/rewards/${item.id}`); onClose(); })}>Remove</Btn>}
        <span className="flex-1" />
        <Btn kind="primary" busy={busy} disabled={!f.title.trim()} onClick={() => run(async () => { await api(item ? 'PATCH' : 'POST', item ? `/rewards/${item.id}` : '/rewards', f); onClose(); })}>Save</Btn>
      </>}>
      <div className="space-y-4">
        <Label text="Reward"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Pick the Friday movie" maxLength={60} autoFocus /></Label>
        <EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={EMOJI.rewards} />
        <Label text="Costs this many stars"><Stepper value={f.cost} onChange={(cost) => setF({ ...f, cost })} min={1} max={100000} step={5} /></Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}
function QuestForm({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ title: '', emoji: '🍕', target: 100 });
  const { busy, error, run } = useBusy();
  return (
    <Sheet title="Family quest" onClose={onClose}
      footer={<>
        <Btn kind="ghost" onClick={() => run(async () => { await api('DELETE', '/quest'); onClose(); })}>End current quest</Btn><span className="flex-1" />
        <Btn kind="primary" busy={busy} disabled={!f.title.trim()} onClick={() => run(async () => { await api('POST', '/quest', f); onClose(); })}>Start</Btn>
      </>}>
      <div className="space-y-4">
        <p className="text-muted">Everyone’s chore stars add up toward one shared treat. Starting a new quest resets the progress bar; nobody loses stars.</p>
        <Label text="When we get there, we…"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Have a pizza and movie night" maxLength={60} autoFocus /></Label>
        <EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={['🍕', '🎬', '🏕️', '🎢', '🍦', '🎳', '🏖️', '🎉']} />
        <Label text="Stars needed, all together"><Stepper value={f.target} onChange={(target) => setF({ ...f, target })} min={1} max={100000} step={10} /></Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}
function AdjustForm({ kid, onClose }: { kid: Member; onClose: () => void }) {
  const [delta, setDelta] = useState(5);
  const [note, setNote] = useState('');
  const { busy, error, run } = useBusy();
  return (
    <Sheet title={`Stars for ${kid.name}`} onClose={onClose}
      footer={<><span className="flex-1" /><Btn kind="primary" busy={busy} disabled={!note.trim() || !delta} onClick={() => run(async () => { await api('POST', '/stars/adjust', { memberId: kid.id, delta, note }); onClose(); })}>{delta >= 0 ? 'Give' : 'Take'} {Math.abs(delta)} stars</Btn></>}>
      <div className="space-y-4">
        <Label text="How many (negative takes stars away)"><Stepper value={delta} onChange={setDelta} min={-500} max={500} /></Label>
        <Label text="What for" hint="This shows in their history."><input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Helped carry the groceries" maxLength={80} /></Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}
