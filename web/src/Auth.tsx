import { useState } from 'react';
import { ArrowLeft, Delete, Lock } from 'lucide-react';
import { EMOJI, type Member, api } from './lib';
import { Avatar, Btn, ColorPick, EmojiPick, ErrorNote, Label, cx, useBusy } from './ui';

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="safe-t safe-b grid min-h-full place-items-center px-5 py-8">
      <div className="rise w-full max-w-md">{children}</div>
    </div>
  );
}
const Logo = () => <img src="/icon-line.svg" alt="" className="mx-auto mb-4 size-16 rounded-2xl shadow-card" />;

export function Setup({ onDone, timezone }: { onDone: () => void; timezone: string }) {
  const [f, setF] = useState({ code: '', familyName: '', name: '', password: '', color: 'teal', emoji: '🦊' });
  const { busy, error, run } = useBusy();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  return (
    <Frame>
      <Logo />
      <h1 className="text-center text-3xl font-bold">Welcome home</h1>
      <p className="mt-1 mb-6 text-center text-muted">Let’s set up your family’s private hub. Everything stays on your own server.</p>
      <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/setup', { ...f, timezone: tz }); onDone(); }); }}>
        <Label text="Setup code" hint="Shown in the server log, and saved in data/setup-code.txt on the server. It proves you own this server.">
          <input className="field tracking-widest uppercase" value={f.code} onChange={set('code')} placeholder="XXXX-XXXX" autoCapitalize="characters" autoComplete="off" required />
        </Label>
        <Label text="Family name"><input className="field" value={f.familyName} onChange={set('familyName')} placeholder="The Robinsons" required maxLength={40} /></Label>
        <Label text="Your name"><input className="field" value={f.name} onChange={set('name')} placeholder="Mom, Dad, Sam…" required maxLength={30} autoComplete="username" /></Label>
        <Label text="Password" hint="At least 8 characters. You are the first parent; add everyone else after this.">
          <input className="field" type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" />
        </Label>
        <Label text="Your colour"><ColorPick value={f.color} onChange={(color) => setF({ ...f, color })} /></Label>
        <Label text="Your picture"><EmojiPick value={f.emoji} onChange={(emoji) => setF({ ...f, emoji })} options={EMOJI.people} /></Label>
        <ErrorNote error={error} />
        <Btn kind="primary" busy={busy} className="w-full">Create our hub</Btn>
      </form>
    </Frame>
  );
}

export function Login({ members, paired, familyName, onDone }: { members: Member[]; paired: boolean; familyName: string | null; onDone: () => void }) {
  const [who, setWho] = useState<Member | null>(null);
  if (!paired || !members.length) return <ParentForm onDone={onDone} />;
  if (who) return who.role === 'kid'
    ? <PinPad m={who} onBack={() => setWho(null)} onDone={onDone} />
    : <ParentForm m={who} onBack={() => setWho(null)} onDone={onDone} />;
  return (
    <Frame>
      <Logo />
      <h1 className="text-center text-3xl font-bold">{familyName}</h1>
      <p className="mt-1 mb-6 text-center text-muted">Who’s here?</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {members.map((m) => (
          <button key={m.id} onClick={() => setWho(m)} className="card flex flex-col items-center gap-2 p-4 transition hover:-translate-y-0.5 active:scale-95">
            <Avatar m={m} size={72} />
            <span className="text-lg font-semibold">{m.name}</span>
          </button>
        ))}
      </div>
    </Frame>
  );
}

function ParentForm({ m, onBack, onDone }: { m?: Member; onBack?: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const { busy, error, run } = useBusy();
  return (
    <Frame>
      {m ? <div className="mb-3 flex justify-center"><Avatar m={m} size={88} /></div> : <Logo />}
      <h1 className="text-center text-3xl font-bold">{m ? `Hi, ${m.name}` : 'Huddlenest'}</h1>
      <p className="mt-1 mb-6 text-center text-muted">{m ? 'Enter your password.' : 'A parent signs in first on a new device.'}</p>
      <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/login', m ? { memberId: m.id, secret } : { name, secret }); onDone(); }); }}>
        {!m && <Label text="Your name"><input className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" required autoFocus /></Label>}
        <Label text="Password"><input className="field" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" required autoFocus={!!m} /></Label>
        <ErrorNote error={error} />
        <Btn kind="primary" busy={busy} className="w-full"><Lock size={16} /> Sign in</Btn>
      </form>
      {onBack && <div className="mt-4 text-center"><Btn kind="ghost" onClick={onBack}><ArrowLeft size={16} /> Someone else</Btn></div>}
      {!m && <p className="mt-4 text-center text-sm text-muted">Kids can sign in with their PIN once a parent has signed in on this device.</p>}
    </Frame>
  );
}

function PinPad({ m, onBack, onDone }: { m: Member; onBack: () => void; onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const { busy, error, run, setError } = useBusy();
  const submit = (p: string) => run(async () => {
    try { await api('POST', '/login', { memberId: m.id, secret: p }); onDone(); }
    catch (e) { setPin(''); setShake(true); setTimeout(() => setShake(false), 400); throw e; }
  });
  const press = (d: string) => { setError(null); if (pin.length < 8) setPin(pin + d); };
  return (
    <Frame>
      <div className="mb-3 flex justify-center"><Avatar m={m} size={88} /></div>
      <h1 className="text-center text-3xl font-bold">Hi, {m.name}!</h1>
      <p className="mt-1 text-center text-muted">Type your secret PIN</p>
      <div className={cx('my-5 flex h-6 justify-center gap-3', shake && 'shake')} aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
          <span key={i} className={cx('size-4 rounded-full transition', i < pin.length ? 'scale-110 bg-accent' : 'bg-line')} />
        ))}
      </div>
      <div className="mx-auto grid max-w-72 grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Key key={d} onClick={() => press(d)}>{d}</Key>)}
        <Key onClick={() => setPin(pin.slice(0, -1))} label="Delete" plain><Delete size={24} /></Key>
        <Key onClick={() => press('0')}>0</Key>
        <button disabled={pin.length < 4 || busy} onClick={() => submit(pin)}
          className="grid aspect-square place-items-center rounded-full bg-primary text-lg font-semibold text-on-primary transition active:scale-90">Go</button>
      </div>
      <div className="mt-4 min-h-10"><ErrorNote error={error} /></div>
      <div className="text-center"><Btn kind="ghost" onClick={onBack}><ArrowLeft size={16} /> Someone else</Btn></div>
    </Frame>
  );
}
function Key({ children, onClick, label, plain }: { children: React.ReactNode; onClick: () => void; label?: string; plain?: boolean }) {
  return (
    <button onClick={onClick} aria-label={label}
      className={cx('grid aspect-square place-items-center rounded-full text-2xl font-semibold transition active:scale-90', plain ? 'text-muted' : 'card')}>
      {children}
    </button>
  );
}
