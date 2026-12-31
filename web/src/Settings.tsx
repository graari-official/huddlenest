import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarPlus, Copy, KeyRound, LogOut, Monitor, Palette, Plus, Settings as Cog, Trash2 } from 'lucide-react';
import { EMOJI, type Member, type Theme, ago, api, getTheme, setTheme, useApp } from './lib';
import { KioskSettings, StartKiosk } from './Kiosk';
import { ImmichSettings } from './Photos';
import { ConnectDevices } from './Connect';
import { AssistantSettings, KidsQuestions } from './Assistant';
import { NotificationsSheet } from './Notifications';
import { Avatar, Btn, ColorPick, EmojiPick, ErrorNote, Label, SectionTitle, Seg, Sheet, Toggle, cx, useBusy } from './ui';

// ---------------- "Me" sheet: available to everyone ----------------
export function MeSheet({ onClose }: { onClose: () => void }) {
  const { me, isParent, signOut, go } = useApp();
  const [sub, setSub] = useState<'look' | 'secret' | 'feed' | 'push' | 'kiosk' | null>(null);
  const [theme, setThemeState] = useState<Theme>(getTheme);
  if (sub === 'look') return <MemberForm item={me} self onClose={onClose} />;
  if (sub === 'secret') return <SecretForm m={me} self onClose={onClose} />;
  if (sub === 'feed') return <FeedSheet onClose={onClose} />;
  if (sub === 'push') return <NotificationsSheet onClose={onClose} />;
  if (sub === 'kiosk') return <StartKiosk onClose={onClose} />;
  const Row = ({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) => (
    <button onClick={onClick} className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3 text-left font-medium hover:bg-sunk">
      <span className="text-muted">{icon}</span>{label}
    </button>
  );
  return (
    <Sheet title="" onClose={onClose}>
      <div className="-mt-8 mb-4 flex flex-col items-center gap-2"><Avatar m={me} size={84} /><div className="text-2xl font-bold">{me.name}</div></div>
      <div className="card p-1.5">
        <Row icon={<Palette size={20} />} label="Change my colour and picture" onClick={() => setSub('look')} />
        <Row icon={<KeyRound size={20} />} label={me.role === 'kid' ? 'Change my PIN' : 'Change my password'} onClick={() => setSub('secret')} />
        <Row icon={<Bell size={20} />} label="Notifications" onClick={() => setSub('push')} />
        <Row icon={<CalendarPlus size={20} />} label="Show the calendar on my phone" onClick={() => setSub('feed')} />
        <Row icon={<Monitor size={20} />} label="Switch to kitchen display" onClick={() => setSub('kiosk')} />
        {isParent && <Row icon={<Cog size={20} />} label="Settings" onClick={() => { go('settings'); onClose(); }} />}
      </div>
      <div className="card mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <span className="font-medium">Appearance <span className="block text-xs font-normal text-muted">On this device</span></span>
        <Seg value={theme} onChange={(t) => { setTheme(t); setThemeState(t); }} options={[{ value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </div>
      <Btn className="mt-4 w-full" onClick={signOut}><LogOut size={18} /> Switch person</Btn>
    </Sheet>
  );
}

function FeedSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['feed'], queryFn: () => api<{ path: string; familyPath: string }>('GET', '/me/feed') });
  const [which, setWhich] = useState<'mine' | 'all'>('mine');
  const url = data ? location.origin + (which === 'mine' ? data.path : data.familyPath) : '';
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast('Select the link and copy it', 'error'); } };
  return (
    <Sheet title="Calendar on my phone" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-muted">Subscribe once and Huddlenest events appear in your phone’s own calendar app, read-only. It works while the phone is on Tailscale.</p>
        <Seg value={which} onChange={setWhich} options={[{ value: 'mine', label: 'My events' }, { value: 'all', label: 'Whole family' }]} />
        <div className="card flex items-center gap-2 p-2 pl-3"><code className="min-w-0 flex-1 truncate text-sm select-all">{url}</code><Btn small onClick={copy}><Copy size={14} /> Copy</Btn></div>
        <a href={url.replace(/^https?:/, 'webcal:')} className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] bg-primary px-4 font-medium text-on-primary">Subscribe on this device</a>
        <p className="text-sm text-muted"><b>iPhone:</b> Settings → Apps → Calendar → Calendar Accounts → Add Account → Other → Add Subscribed Calendar, then paste the link.</p>
        <p className="text-sm text-muted">Treat this link like a key: anyone on your tailnet who has it can read these events.
          <button className="ml-1 font-medium text-accent underline" onClick={async () => { if (confirm('Make a new link? The old one stops working.')) { await api('POST', '/me/feed/rotate'); qc.invalidateQueries({ queryKey: ['feed'] }); } }}>Make a new link</button></p>
      </div>
    </Sheet>
  );
}

function MemberForm({ item, self, onClose }: { item?: Member; self?: boolean; onClose: () => void }) {
  const { me, toast } = useApp();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: item?.name ?? '', role: item?.role ?? ('kid' as 'kid' | 'parent'), color: item?.color ?? 'pink', emoji: item?.emoji ?? '🦄', secret: '', aliases: (item?.aliases ?? []).join(', ') });
  const sc = item?.school;
  const [school, setSchool] = useState({ grade: sc?.grade ?? '', cls: sc?.cls ?? '', teachers: (sc?.teachers ?? []).join(', '), groups: (sc?.groups ?? []).join(', ') });
  const schoolOut = () => ({ grade: school.grade, cls: school.cls, teachers: school.teachers.split(',').map((s) => s.trim()).filter(Boolean), groups: school.groups.split(',').map((s) => s.trim()).filter(Boolean) });
  const { busy, error, run } = useBusy();
  const done = () => { qc.invalidateQueries({ queryKey: ['bootstrap'] }); onClose(); };
  const save = () => run(async () => {
    if (item) await api('PATCH', `/members/${item.id}`, self ? { color: f.color, emoji: f.emoji } : { name: f.name, color: f.color, emoji: f.emoji, aliases: f.aliases.split(','), ...(item.role === 'kid' ? { school: schoolOut() } : {}) });
    else await api('POST', '/members', f);
    toast('Saved');
    done();
  });
  return (
    <Sheet title={self ? 'My look' : item ? `Edit ${item.name}` : 'Add someone'} onClose={onClose}
      footer={<>
        {item && !self && item.id !== me.id && <Btn kind="danger" onClick={() => confirm(`Remove ${item.name} from the family? Their chores and stars history are kept on the server.`) && run(async () => { await api('DELETE', `/members/${item.id}`); done(); })}><Trash2 size={16} /> Remove</Btn>}
        <span className="flex-1" /><Btn kind="primary" busy={busy} onClick={save} disabled={!f.name.trim()}>Save</Btn>
      </>}>
      <div className="space-y-4">
        <div className="flex justify-center"><Avatar m={{ id: 0, name: f.name, role: f.role, color: f.color, emoji: f.emoji }} size={84} /></div>
        {!self && <Label text="Name"><input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={30} autoFocus={!item} /></Label>}
        {item && !self && (
          <Label text="Also known as" hint={`Real names as they appear on tickets, bookings and emails, separated by commas. They help the app and the assistant recognise ${f.name || 'them'}; the app still shows the name above. Only parents see these.`}>
            <input className="field" value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} placeholder="e.g. Robert, Bob" maxLength={200} autoComplete="off" />
          </Label>
        )}
        {item && !self && item.role === 'kid' && (
          <fieldset className="space-y-3 rounded-[10px] border border-line p-3">
            <legend className="px-1 text-sm font-semibold">School</legend>
            <p className="text-xs text-muted">Helps pick out the school events that are for {f.name || 'them'}. Only parents see this.</p>
            <div className="grid grid-cols-2 gap-3">
              <Label text="Grade"><input className="field" value={school.grade} onChange={(e) => setSchool({ ...school, grade: e.target.value })} placeholder="e.g. 4th grade" maxLength={40} autoComplete="off" /></Label>
              <Label text="Class or homeroom"><input className="field" value={school.cls} onChange={(e) => setSchool({ ...school, cls: e.target.value })} placeholder="e.g. 4C" maxLength={40} autoComplete="off" /></Label>
            </div>
            <Label text="Teachers and coaches" hint="Names as they sign emails, or their email addresses, separated by commas.">
              <input className="field" value={school.teachers} onChange={(e) => setSchool({ ...school, teachers: e.target.value })} placeholder="e.g. Jane Hill, coach@example.com" maxLength={400} autoComplete="off" />
            </Label>
            <Label text="Clubs and teams" hint="Only these clubs count as theirs; events for other clubs are tucked away in the Inbox.">
              <input className="field" value={school.groups} onChange={(e) => setSchool({ ...school, groups: e.target.value })} placeholder="e.g. Chess club, Swim team" maxLength={400} autoComplete="off" />
            </Label>
          </fieldset>
        )}
        {!item && <>
          <Label text="They are a"><Seg value={f.role} onChange={(role) => setF({ ...f, role, secret: '' })} options={[{ value: 'kid', label: 'Kid' }, { value: 'parent', label: 'Parent' }]} /></Label>
          <Label text={f.role === 'kid' ? 'PIN (4 to 8 digits)' : 'Password (8+ characters)'} hint={f.role === 'kid' ? 'Kids sign in with this on devices a parent has signed in on.' : 'Parents can add events, manage chores and approve rewards.'}>
            <input className="field" value={f.secret} onChange={(e) => setF({ ...f, secret: f.role === 'kid' ? e.target.value.replace(/\D/g, '').slice(0, 8) : e.target.value })}
              inputMode={f.role === 'kid' ? 'numeric' : 'text'} type={f.role === 'kid' ? 'text' : 'password'} autoComplete="new-password" />
          </Label>
        </>}
        <Label text="Colour"><ColorPick value={f.color} onChange={(color) => setF({ ...f, color })} /></Label>
        <Label text="Picture"><EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={EMOJI.people} /></Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}

function SecretForm({ m, self, onClose }: { m: Member; self?: boolean; onClose: () => void }) {
  const { toast } = useApp();
  const [current, setCurrent] = useState('');
  const [secret, setSecret] = useState('');
  const { busy, error, run } = useBusy();
  const kid = m.role === 'kid';
  const clean = (v: string) => (kid ? v.replace(/\D/g, '').slice(0, 8) : v);
  return (
    <Sheet title={`${self ? 'My' : `${m.name}’s`} ${kid ? 'PIN' : 'password'}`} onClose={onClose}
      footer={<><span className="flex-1" /><Btn kind="primary" busy={busy} disabled={!secret} onClick={() => run(async () => { await api('POST', `/members/${m.id}/secret`, { secret, current }); toast('Changed'); onClose(); })}>Save</Btn></>}>
      <div className="space-y-4">
        {self && <Label text={`Current ${kid ? 'PIN' : 'password'}`}><input className="field" type="password" inputMode={kid ? 'numeric' : 'text'} value={current} onChange={(e) => setCurrent(clean(e.target.value))} autoComplete="current-password" autoFocus /></Label>}
        <Label text={kid ? 'New PIN (4 to 8 digits)' : 'New password (8+ characters)'} hint="Other devices signed in as this person are signed out.">
          <input className="field" type={kid ? 'text' : 'password'} inputMode={kid ? 'numeric' : 'text'} value={secret} onChange={(e) => setSecret(clean(e.target.value))} autoComplete="new-password" />
        </Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}

// ---------------- Settings page: parents only ----------------
export function Settings() {
  const { members, familyName, tz, toast } = useApp();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<{ kind: 'member'; item?: Member } | { kind: 'secret'; m: Member } | null>(null);
  const [fam, setFam] = useState({ familyName, timezone: tz });
  const { busy, error, run } = useBusy();
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api<any[]>('GET', '/devices') });
  const zones: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? [tz];

  return (
    <div className="rise mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">Settings</h1>

      <SectionTitle action={<Btn small kind="primary" onClick={() => setEdit({ kind: 'member' })}><Plus size={14} /> Add</Btn>}>Family</SectionTitle>
      <div className="card divide-y divide-line px-3">
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-3 py-2.5">
            <Avatar m={m} size={40} />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.name}</span><span className="text-xs font-medium text-muted capitalize">{m.role}</span></span>
            <Btn small kind="ghost" onClick={() => setEdit({ kind: 'secret', m })}>{m.role === 'kid' ? 'PIN' : 'Password'}</Btn>
            <Btn small onClick={() => setEdit({ kind: 'member', item: m })}>Edit</Btn>
          </div>
        ))}
      </div>

      <SectionTitle>Household</SectionTitle>
      <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('PUT', '/settings', fam); qc.invalidateQueries({ queryKey: ['bootstrap'] }); toast('Saved'); }); }}>
        <Label text="Family name"><input className="field" value={fam.familyName} onChange={(e) => setFam({ ...fam, familyName: e.target.value })} maxLength={40} /></Label>
        <Label text="Time zone"><select className="field" value={fam.timezone} onChange={(e) => setFam({ ...fam, timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Label>
        <ErrorNote error={error} />
        <Btn small kind="primary" busy={busy}>Save</Btn>
      </form>

      <MailSettings />
      <ImmichSettings />

      <SectionTitle>Devices</SectionTitle>
      <p className="mb-2 px-1 text-sm text-muted">Browsers a parent has signed in on. Kids can only use their PIN on these. Remove one to sign everyone out of it.</p>
      <div className="card divide-y divide-line px-4">
        {devices.data?.map((d) => (
          <div key={d.id} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.label}{d.current ? ' (this one)' : ''}</span>
              <span className="text-xs text-muted">Last used {ago(d.lastSeen + 'Z')}{d.signedIn ? ` · ${d.signedIn.replaceAll(',', ', ')}` : ''}</span></span>
            {!d.current && <Btn small kind="danger" onClick={async () => { if (confirm(`Remove “${d.label}”?`)) { await api('DELETE', `/devices/${d.id}`); devices.refetch(); } }}>Remove</Btn>}
          </div>
        ))}
      </div>

      <SectionTitle>Privacy and backups</SectionTitle>
      <div className="card space-y-2 p-4 text-sm text-muted">
        <p>Everything lives in one database file on your home server. The app loads nothing from the internet, and the AI that reads email runs on your own computer.</p>
        <p>A snapshot is saved every night to the backups folder on your home server (the last 21 are kept).</p>
      </div>

      {edit?.kind === 'member' && <MemberForm item={edit.item} onClose={() => setEdit(null)} />}
      {edit?.kind === 'secret' && <SecretForm m={edit.m} self={false} onClose={() => setEdit(null)} />}
    </div>
  );
}

// ---------------- AI management: parents only ----------------
export function AiPage() {
  return (
    <div className="rise mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">AI management</h1>
      <p className="mt-1 text-muted">Kids’ questions worth a look, the assistant, and the local AI that reads email and powers quick-add.</p>
      <KidsQuestions />
      <AssistantSettings />
      <AiSettings />
    </div>
  );
}

// ---------------- Set up a device: parents only ----------------
export function SetupDevicePage() {
  return (
    <div className="rise mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">Set up a device</h1>
      <p className="mt-1 text-muted">Add a phone or tablet, or turn one into the kitchen display.</p>
      <ConnectDevices />
      <KioskSettings />
    </div>
  );
}

function MailSettings() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['inbox'], queryFn: () => api<any>('GET', '/inbox') });
  const [f, setF] = useState<{ enabled: boolean; host: string; port: number; user: string; password: string; folder: string } | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const { busy, error, run } = useBusy();
  useEffect(() => { if (data && !f) setF({ enabled: data.mail.enabled, host: data.mail.host, port: data.mail.port, user: data.mail.user, password: '', folder: data.mail.folder }); }, [data, f]);
  if (!f || !data) return null;
  const save = (thenFolders: boolean) => run(async () => {
    await api('PUT', '/mail', { ...f, password: f.password || undefined });
    setF({ ...f, password: '' });
    qc.invalidateQueries({ queryKey: ['inbox'] });
    if (thenFolders) setFolders((await api<{ folders: string[] }>('POST', '/mail/folders')).folders);
    else toast('Saved');
  });
  return <>
    <SectionTitle>Email to calendar</SectionTitle>
    <div className="card space-y-3 p-4">
      <Toggle label="Read school emails and suggest events" on={f.enabled} onChange={(enabled) => setF({ ...f, enabled })} />
      <p className="text-sm text-muted">In Gmail, label the emails you want read (a filter can do it automatically). Huddlenest only opens that label, read-only. Use a Google <b>app password</b>, not your real one; it is stored encrypted.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label text="Email address"><input className="field" type="email" value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} autoComplete="off" /></Label>
        <Label text="App password"><input className="field" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder={data.mail.hasPassword ? 'Saved. Type to replace' : '16 letters'} autoComplete="new-password" /></Label>
        <Label text="Mail server"><input className="field" value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} /></Label>
        <Label text="Label to read">
          {folders.length ? <select className="field" value={f.folder} onChange={(e) => setF({ ...f, folder: e.target.value })}><option value="">Choose…</option>{folders.map((x) => <option key={x}>{x}</option>)}</select>
            : <input className="field" value={f.folder} onChange={(e) => setF({ ...f, folder: e.target.value })} placeholder="School" />}
        </Label>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2"><Btn small kind="primary" busy={busy} onClick={() => save(false)}>Save</Btn><Btn small disabled={busy} onClick={() => save(true)}>Save and show my labels</Btn></div>
    </div>
  </>;
}

function AiSettings() {
  const { toast } = useApp();
  const ai = useQuery({ queryKey: ['ai'], queryFn: () => api<{ baseUrl: string; model: string; ok: boolean; models: string[]; error?: string }>('GET', '/ai'), staleTime: 0 });
  const [f, setF] = useState<{ baseUrl: string; model: string } | null>(null);
  const { busy, error, run } = useBusy();
  useEffect(() => { if (ai.data && !f) setF({ baseUrl: ai.data.baseUrl, model: ai.data.model }); }, [ai.data, f]);
  if (!f || !ai.data) return null;
  return <>
    <SectionTitle>Local AI</SectionTitle>
    <div className="card space-y-3 p-4">
      <p className="flex items-center gap-2 font-medium">
        <span className={cx('size-2.5 rounded-full', ai.data.ok ? 'bg-good' : 'bg-bad')} />
        {ai.data.ok ? `Connected · ${ai.data.models.length} model${ai.data.models.length === 1 ? '' : 's'} available` : ai.data.error}
      </p>
      <p className="text-sm text-muted">Used for reading emails and for quick-add. It runs on this home server (Ollama or LM Studio), so nothing about your family is sent anywhere.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label text="Server address"><input className="field" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></Label>
        <Label text="Model">
          {ai.data.models.length ? <select className="field" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })}><option value="">Choose…</option>{[...new Set([...ai.data.models, f.model].filter(Boolean))].map((m) => <option key={m}>{m}</option>)}</select>
            : <input className="field" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder="gemma3:4b" />}
        </Label>
      </div>
      <ErrorNote error={error} />
      <Btn small kind="primary" busy={busy} onClick={() => run(async () => { await api('PUT', '/ai', f); await ai.refetch(); toast('Saved'); })}>Save and test</Btn>
    </div>
  </>;
}
