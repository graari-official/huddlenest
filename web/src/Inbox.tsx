import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, RefreshCw } from 'lucide-react';
import { type EventDraft, ago, api, relDay, timeRange, useApp } from './lib';
import { EventSheet } from './EventSheet';
import { AvatarStack, Btn, Empty, SectionTitle, useBusy } from './ui';

interface Suggestion { id: number; data: any; subject: string | null; sender: string | null; receivedAt: string | null }
interface InboxData {
  suggestions: Suggestion[]; failed: { id: number; subject: string; error: string }[];
  mail: { enabled: boolean; user: string; folder: string; hasPassword: boolean; lastRun: string | null; lastError: string | null; counts: Record<string, number> };
}
const toDraft = ({ requestedBy: _by, audience: _a, group: _g, ...d }: any): EventDraft => ({ freq: null, interval: 1, byday: [], until: null, driverId: null, ...d });

export function Inbox() {
  const { today, byId, toast, go } = useApp();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['inbox'], queryFn: () => api<InboxData>('GET', '/inbox') });
  const [check, setCheck] = useState<Suggestion | null>(null);
  const [showOther, setShowOther] = useState(false);
  const { busy, run } = useBusy();
  const refresh = () => { qc.invalidateQueries({ queryKey: ['inbox'] }); qc.invalidateQueries({ queryKey: ['inbox-count'] }); qc.invalidateQueries({ queryKey: ['events'] }); };
  const act = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); ok && toast(ok); } catch (e) { toast((e as Error).message, 'error'); } refresh(); };
  const sync = () => run(async () => {
    try {
      const r = await api<any>('POST', '/mail/sync');
      toast(r.error ? r.error : `${r.added} new email${r.added === 1 ? '' : 's'}, ${r.forUs ?? r.suggestions} event${(r.forUs ?? r.suggestions) === 1 ? '' : 's'} found`, r.error ? 'error' : 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
    refresh();
  });
  const mail = data?.mail;
  const ready = mail?.enabled && mail.hasPassword && mail.folder;
  // Events the AI judged to be for other grades, classes or clubs stay out of the way.
  const all = data?.suggestions ?? [];
  const shown = all.filter((s) => s.data.audience !== 'other');
  const other = all.filter((s) => s.data.audience === 'other');

  const card = (s: Suggestion) => (
    <article key={s.id} className="card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{s.data.title}</h2>
          <p className="font-semibold">{relDay(s.data.date, today)}{s.data.endDate ? ` – ${relDay(s.data.endDate, today)}` : ''} · {timeRange(s.data)}{s.data.location ? ` · ${s.data.location}` : ''}</p>
          {s.data.notes && <p className="mt-1 text-sm text-muted">{s.data.notes}</p>}
        </div>
        <AvatarStack members={(s.data.memberIds ?? []).map(byId)} size={28} />
      </div>
      {s.subject && <p className="mt-2 flex items-center gap-1.5 truncate text-xs font-semibold text-muted"><Mail size={13} className="shrink-0" /><span className="truncate">{s.subject}</span></p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn small kind="primary" onClick={() => act(() => api('POST', `/suggestions/${s.id}/approve`, { event: toDraft(s.data) }), 'Added to the calendar')}>Add</Btn>
        <Btn small onClick={() => setCheck(s)}>Edit first</Btn>
        <span className="flex-1" />
        <Btn small kind="ghost" onClick={() => act(() => api('POST', `/suggestions/${s.id}/dismiss`))}>Dismiss</Btn>
      </div>
    </article>
  );

  return (
    <div className="rise mx-auto max-w-2xl">
      <header className="flex items-center gap-2">
        <h1 className="mr-auto text-3xl font-bold">Inbox</h1>
        {ready && <Btn small busy={busy} onClick={sync}><RefreshCw size={15} /> Check mail</Btn>}
      </header>
      <p className="mt-1 text-muted">Events your home AI found in school and activity emails. Nothing goes on the calendar until you say so.</p>

      {!isLoading && !ready && (
        <div className="card mt-4"><Empty emoji="📬" title="Email import is off">
          Connect the mailbox label where school emails land, and events will show up here to approve.
          <div className="mt-3"><Btn kind="primary" onClick={() => go('settings')}>Set it up</Btn></div>
        </Empty></div>
      )}
      {ready && shown.length === 0 && <div className="card mt-4"><Empty emoji="✨" title="All caught up">New events from email will appear here.</Empty></div>}

      <div className="mt-4 space-y-3">{shown.map(card)}</div>

      {other.length > 0 && (
        <div className="mt-4 space-y-3">
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
            <span>{other.length} more for other grades or clubs</span>
            <button className="font-medium text-accent underline" onClick={() => setShowOther(!showOther)}>{showOther ? 'Hide' : 'Show'}</button>
            <button className="font-medium text-accent underline" onClick={() => act(() => Promise.all(other.map((s) => api('POST', `/suggestions/${s.id}/dismiss`))), 'Dismissed')}>Dismiss all</button>
          </p>
          {showOther && other.map(card)}
        </div>
      )}

      {(data?.failed.length ?? 0) > 0 && <>
        <SectionTitle action={<Btn small onClick={() => act(() => api('POST', '/emails/retry'), 'Trying again…')}>Try again</Btn>}>Couldn’t read {data!.failed.length} email{data!.failed.length > 1 ? 's' : ''}</SectionTitle>
        <div className="card divide-y divide-line px-4">
          {data!.failed.map((f) => <div key={f.id} className="py-2"><div className="truncate font-semibold">{f.subject}</div><div className="truncate text-xs text-bad">{f.error}</div></div>)}
        </div>
      </>}
      {ready && (
        <p className="mt-5 text-center text-sm text-muted">
          Reading “{mail!.folder}” in {mail!.user} · checked {mail!.lastRun ? ago(mail!.lastRun) : 'never'}
          {mail!.counts.pending ? ` · ${mail!.counts.pending} waiting for the AI` : ''}
          {mail!.lastError && <span className="block font-semibold text-bad">{mail!.lastError}</span>}
        </p>
      )}
      {check && <EventSheet initial={toDraft(check.data)} mode={{ kind: 'suggestion', id: check.id }} onClose={() => { setCheck(null); refresh(); }} />}
    </div>
  );
}
