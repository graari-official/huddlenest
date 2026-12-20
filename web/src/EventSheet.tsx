import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Car, Mail, MapPin, Pencil, Repeat, StickyNote, Trash2 } from 'lucide-react';
import { type EventDraft, type Occ, api, fmt, repeatLabel, timeRange, useApp, weekday } from './lib';
import { AvatarStack, Btn, DayChips, ErrorNote, Label, MemberChips, Sheet, Toggle, useBusy } from './ui';

export type EventMode = { kind: 'new' } | { kind: 'edit'; id: number; scope: 'all' | 'one'; occDate: string } | { kind: 'suggestion'; id: number };

export function blankEvent(date: string, hour?: number): EventDraft {
  const h = Math.min(22, hour ?? 9);
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    title: '', notes: '', location: '', allDay: false, date, endDate: null, startTime: `${p(h)}:00`, endTime: `${p(h + 1)}:00`,
    freq: null, interval: 1, byday: [], until: null, driverId: null, memberIds: [],
  };
}
const draftOf = (o: Occ): EventDraft => ({
  title: o.title, notes: o.notes, location: o.location, allDay: o.allDay, date: o.date, endDate: o.endDate, startTime: o.startTime,
  endTime: o.endTime, freq: o.freq, interval: o.interval, byday: o.byday, until: o.until, driverId: o.driverId, memberIds: o.memberIds,
});

type RepeatKey = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly';
const repeatKey = (e: EventDraft): RepeatKey => (!e.freq ? 'none' : e.freq === 'weekly' && e.interval === 2 ? 'biweekly' : e.freq);

export function EventSheet({ initial, mode, onClose }: { initial: EventDraft; mode: EventMode; onClose: () => void }) {
  const { members, parents, toast } = useApp();
  const qc = useQueryClient();
  const [e, setE] = useState<EventDraft>(initial);
  const { busy, error, run } = useBusy();
  const set = (patch: Partial<EventDraft>) => setE((old) => ({ ...old, ...patch }));
  const single = mode.kind === 'edit' && mode.scope === 'one';
  const setRepeat = (k: RepeatKey) =>
    set(k === 'none' ? { freq: null, interval: 1, byday: [], until: null }
      : k === 'biweekly' ? { freq: 'weekly', interval: 2, byday: e.byday.length ? e.byday : [weekday(e.date)] }
      : { freq: k, interval: 1, byday: k === 'weekly' ? (e.byday.length ? e.byday : [weekday(e.date)]) : [] });

  const save = () => run(async () => {
    const event = { ...e, endTime: e.allDay ? null : e.endTime || null, startTime: e.allDay ? null : e.startTime };
    if (mode.kind === 'new') await api('POST', '/events', event);
    else if (mode.kind === 'edit') await api('PATCH', `/events/${mode.id}`, { scope: mode.scope, occDate: mode.occDate, event });
    else await api('POST', `/suggestions/${mode.id}/approve`, { event });
    qc.invalidateQueries({ queryKey: ['events'] });
    qc.invalidateQueries({ queryKey: ['inbox'] });
    qc.invalidateQueries({ queryKey: ['inbox-count'] });
    toast(mode.kind === 'edit' ? 'Saved' : 'Added to the calendar');
    onClose();
  });

  return (
    <Sheet title={mode.kind === 'edit' ? 'Edit event' : mode.kind === 'suggestion' ? 'Check and add' : 'New event'} onClose={onClose}
      footer={<><Btn kind="ghost" onClick={onClose}>Cancel</Btn><span className="flex-1" /><Btn kind="primary" busy={busy} onClick={save} disabled={!e.title.trim()}>{mode.kind === 'edit' ? 'Save' : 'Add'}</Btn></>}>
      <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); save(); }}>
        <input className="field !text-lg font-medium" placeholder="What’s happening?" value={e.title} onChange={(ev) => set({ title: ev.target.value })} autoFocus={mode.kind === 'new'} maxLength={120} />
        <Label text="Who"><MemberChips members={members} value={e.memberIds} onChange={(memberIds) => set({ memberIds })} /></Label>
        <div className="card px-4 py-1"><Toggle label="All day" on={e.allDay} onChange={(allDay) => set({ allDay })} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Label text={e.allDay ? 'Starts' : 'Date'}><input className="field" type="date" value={e.date} onChange={(ev) => ev.target.value && set({ date: ev.target.value })} required /></Label>
          {e.allDay
            ? <Label text="Ends (optional)"><input className="field" type="date" value={e.endDate ?? ''} min={e.date} onChange={(ev) => set({ endDate: ev.target.value || null })} /></Label>
            : <div className="grid grid-cols-2 gap-3">
                <Label text="From"><input className="field" type="time" value={e.startTime ?? ''} onChange={(ev) => set({ startTime: ev.target.value || null })} required /></Label>
                <Label text="To"><input className="field" type="time" value={e.endTime ?? ''} onChange={(ev) => set({ endTime: ev.target.value || null })} /></Label>
              </div>}
        </div>
        {!single && (
          <div className="space-y-3">
            <Label text="Repeats">
              <select className="field" value={repeatKey(e)} onChange={(ev) => setRepeat(ev.target.value as RepeatKey)}>
                <option value="none">Doesn’t repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option>
                <option value="biweekly">Every 2 weeks</option><option value="monthly">Every month</option><option value="yearly">Every year</option>
              </select>
            </Label>
            {e.freq === 'weekly' && <DayChips value={e.byday} onChange={(byday) => set({ byday: byday.length ? byday : [weekday(e.date)] })} />}
            {e.freq && <Label text="Until (optional)"><input className="field" type="date" value={e.until ?? ''} min={e.date} onChange={(ev) => set({ until: ev.target.value || null })} /></Label>}
          </div>
        )}
        <Label text="Who’s driving"><MemberChips single members={parents} value={e.driverId ? [e.driverId] : []} onChange={(v) => set({ driverId: v[0] ?? null })} /></Label>
        <Label text="Where"><input className="field" value={e.location} onChange={(ev) => set({ location: ev.target.value })} placeholder="Add a place" maxLength={200} /></Label>
        <Label text="Notes"><textarea className="field" rows={2} value={e.notes} onChange={(ev) => set({ notes: ev.target.value })} placeholder="What to bring, who to call…" maxLength={2000} /></Label>
        <ErrorNote error={error} />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** Read view for one occurrence; parents can edit or delete from here. */
export function EventDetail({ o, onClose }: { o: Occ; onClose: () => void }) {
  const { byId, isParent, toast } = useApp();
  const qc = useQueryClient();
  const [ask, setAsk] = useState<'edit' | 'delete' | null>(null);
  const [edit, setEdit] = useState<{ initial: EventDraft; mode: EventMode } | null>(null);
  const { busy, error, run } = useBusy();
  const driver = byId(o.driverId);

  const startEdit = (scope: 'all' | 'one') =>
    setEdit({
      initial: scope === 'one' ? { ...draftOf(o), date: o.occDate, endDate: o.occEndDate, freq: null, until: null, byday: [] } : draftOf(o),
      mode: { kind: 'edit', id: o.id, scope, occDate: o.occDate },
    });
  const del = (scope: 'all' | 'one' | 'future') => run(async () => {
    await api('DELETE', `/events/${o.id}?scope=${scope}&date=${o.occDate}`);
    qc.invalidateQueries({ queryKey: ['events'] });
    toast('Removed');
    onClose();
  });
  if (edit) return <EventSheet {...edit} onClose={onClose} />;

  const when = o.occEndDate
    ? `${fmt(o.occDate, { weekday: 'short', month: 'short', day: 'numeric' })} – ${fmt(o.occEndDate, { weekday: 'short', month: 'short', day: 'numeric' })}`
    : fmt(o.occDate, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <Sheet title={o.title} onClose={onClose}
      footer={isParent && !ask ? <>
        <Btn kind="danger" onClick={() => (o.freq ? setAsk('delete') : del('all'))} busy={busy}><Trash2 size={16} /> Delete</Btn>
        <span className="flex-1" />
        <Btn kind="primary" onClick={() => (o.freq ? setAsk('edit') : startEdit('all'))}><Pencil size={16} /> Edit</Btn>
      </> : undefined}>
      <div className="space-y-3">
        <p className="text-lg font-medium">{when}<span className="text-muted"> · {timeRange(o)}</span></p>
        {o.memberIds.length > 0 && <div className="flex items-center gap-2"><AvatarStack members={o.memberIds.map(byId)} size={32} /><span className="font-semibold">{o.memberIds.map((id) => byId(id)?.name).filter(Boolean).join(', ')}</span></div>}
        {driver && <p className="flex items-center gap-2"><Car size={18} className="text-muted" /> {driver.name} is driving</p>}
        {o.location && <p className="flex items-center gap-2"><MapPin size={18} className="text-muted" /> {o.location}</p>}
        {o.freq && <p className="flex items-center gap-2"><Repeat size={18} className="text-muted" /> {repeatLabel(o)}</p>}
        {o.notes && <p className="flex gap-2 whitespace-pre-wrap"><StickyNote size={18} className="mt-0.5 shrink-0 text-muted" /> {o.notes}</p>}
        {o.fromEmail && <p className="flex items-center gap-2 text-sm text-muted"><Mail size={16} /> Added from an email</p>}
        <ErrorNote error={error} />
        {ask && (
          <div className="card rise space-y-2 p-4">
            <p className="font-semibold">This event repeats. {ask === 'edit' ? 'Change…' : 'Delete…'}</p>
            <Btn className="w-full" onClick={() => (ask === 'edit' ? startEdit('one') : del('one'))}>Just {fmt(o.occDate, { month: 'short', day: 'numeric' })}</Btn>
            {ask === 'delete' && <Btn className="w-full" onClick={() => del('future')}>This and all later ones</Btn>}
            <Btn className="w-full" onClick={() => (ask === 'edit' ? startEdit('all') : del('all'))}>Every time</Btn>
            <Btn kind="ghost" className="w-full" onClick={() => setAsk(null)}>Cancel</Btn>
          </div>
        )}
      </div>
    </Sheet>
  );
}
