import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff } from 'lucide-react';
import { api, useApp } from './lib';
import { Btn, ErrorNote, Label, Seg, Sheet, Toggle, useBusy } from './ui';

type Prefs = { events: number; messages: boolean; mentions: boolean; rewards: boolean; inbox: boolean; chores: boolean };
type PushInfo = { publicKey: string; prefs: Prefs; devices: number };

const FLAG = 'fh-push';
const getFlag = () => { try { return localStorage.getItem(FLAG) === 'on'; } catch { return false; } };
const setFlag = (on: boolean) => { try { if (on) localStorage.setItem(FLAG, 'on'); else localStorage.removeItem(FLAG); } catch { /* ignore */ } };

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;

function urlBase64ToUint8Array(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isStandalone = () => !!(navigator as any).standalone || window.matchMedia('(display-mode: standalone)').matches;

const subBody = (sub: PushSubscription) => {
  const j = sub.toJSON();
  return { endpoint: sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' } };
};

async function currentSub(register: boolean): Promise<PushSubscription | null> {
  let reg = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!reg && register) reg = await navigator.serviceWorker.register('/sw.js');
  if (!reg) return null;
  reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** Re-link this device's existing subscription to whoever is signed in now. Never throws, never prompts. */
export async function syncPush(): Promise<void> {
  try {
    if (!getFlag() || !supported() || Notification.permission !== 'granted') return;
    const sub = await currentSub(true);
    if (sub) await api('POST', '/push/subscribe', subBody(sub));
  } catch { /* silent */ }
}

export function NotificationsSheet({ onClose }: { onClose: () => void }) {
  const { isParent, toast } = useApp();
  const qc = useQueryClient();
  const ok = supported();
  const ios = isIOS();
  const needsInstall = ios && !isStandalone();
  const [perm, setPerm] = useState<NotificationPermission>(() => ('Notification' in window ? Notification.permission : 'default'));
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const { busy, error, run } = useBusy();
  const info = useQuery({ queryKey: ['push'], queryFn: () => api<PushInfo>('GET', '/push'), enabled: ok });

  useEffect(() => {
    if (!ok) { setSubscribed(false); return; }
    let live = true;
    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (live) setSubscribed(!!sub && getFlag());
      } catch { if (live) setSubscribed(false); }
    })();
    return () => { live = false; };
  }, [ok]);

  const turnOn = () => run(async () => {
    const result = await Notification.requestPermission();
    setPerm(result);
    if (result !== 'granted') return;
    const key = info.data?.publicKey ?? (await api<PushInfo>('GET', '/push')).publicKey;
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) as unknown as BufferSource });
    await api('POST', '/push/subscribe', subBody(sub));
    setFlag(true);
    setSubscribed(true);
    qc.invalidateQueries({ queryKey: ['push'] });
    toast('Notifications are on');
  });

  const turnOff = () => run(async () => {
    const sub = await currentSub(false);
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      await api('POST', '/push/unsubscribe', { endpoint });
    }
    setFlag(false);
    setSubscribed(false);
    qc.invalidateQueries({ queryKey: ['push'] });
    toast('Notifications are off on this device');
  });

  const test = () => run(async () => {
    const r = await api<{ sent: number }>('POST', '/push/test');
    if (r.sent === 0) toast('Nothing was sent. Try turning notifications off and on again.', 'error');
    else toast('Test sent');
  });

  const savePrefs = async (patch: Partial<Prefs>) => {
    const cur = qc.getQueryData<PushInfo>(['push']);
    if (!cur) return;
    const next = { ...cur.prefs, ...patch };
    qc.setQueryData<PushInfo>(['push'], { ...cur, prefs: next });
    try { await api('PUT', '/push/prefs', next); }
    catch { qc.setQueryData<PushInfo>(['push'], cur); toast('Could not save that change', 'error'); }
  };

  const prefs = info.data?.prefs;
  const note = 'rounded-xl bg-sunk px-4 py-3 text-sm text-muted';

  return (
    <Sheet title="Notifications" onClose={onClose}>
      <div className="space-y-5">
        {needsInstall && (
          <div className={note}>
            <p className="mb-1 font-semibold text-ink">On iPhone and iPad, install Huddlenest first</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Tap the Share button in Safari, then choose “Add to Home Screen”.</li>
              <li>Open Huddlenest from its new Home Screen icon, then come back to this page.</li>
            </ol>
          </div>
        )}

        {!ok && (
          <div className={note}>
            <p className="mb-1 font-semibold text-ink">Notifications can’t be turned on here</p>
            {!window.isSecureContext
              ? <p>Open Huddlenest at its https address. Browsers only allow notifications on secure (https) pages.</p>
              : <p>This browser doesn’t support notifications for web apps. {ios ? 'Install Huddlenest to your Home Screen (see above) and try again.' : 'Try a recent version of Chrome, Edge, Firefox or Safari, using Huddlenest’s https address.'}</p>}
          </div>
        )}

        {ok && perm === 'denied' && (
          <div className={note}>
            <p className="mb-1 font-semibold text-ink">Notifications are blocked</p>
            <p>This device was told not to allow notifications from Huddlenest. To change that, open your browser’s site settings (or the app’s settings on your phone), set Notifications to Allow, then come back here.</p>
          </div>
        )}

        {ok && perm !== 'denied' && subscribed === false && !needsInstall && (
          <div className="space-y-2">
            <p className="text-muted">Get a nudge for event reminders, new messages and more, even when Huddlenest is closed.</p>
            <Btn kind="primary" className="w-full" busy={busy} onClick={turnOn}><Bell size={18} /> Turn on notifications on this device</Btn>
          </div>
        )}

        {ok && subscribed === true && perm !== 'denied' && (
          <div className="card space-y-3 p-4">
            <p className="flex items-center gap-2 font-semibold"><Bell size={18} className="text-accent" /> On for this device</p>
            <div className="flex flex-wrap gap-2">
              <Btn small busy={busy} onClick={test}>Send a test</Btn>
              <Btn small kind="ghost" disabled={busy} onClick={turnOff}><BellOff size={14} /> Turn off on this device</Btn>
            </div>
          </div>
        )}

        <ErrorNote error={error} />

        {ok && info.isError && <ErrorNote error={info.error} />}

        {ok && prefs && (
          <div className="space-y-2">
            <h3 className="eyebrow">What to tell me about</h3>
            <p className="text-sm text-muted">These choices apply to you on all your devices.</p>
            <Label text="Event reminders">
              <Seg value={String(prefs.events)} onChange={(v) => savePrefs({ events: Number(v) })}
                options={[{ value: '0', label: 'Off' }, { value: '15', label: '15 min' }, { value: '30', label: '30 min' }, { value: '60', label: '1 hour' }]} />
            </Label>
            <div className="divide-y divide-line">
              <Toggle label="When someone @mentions me" on={prefs.mentions !== false} onChange={(mentions) => savePrefs({ mentions })} />
              <Toggle label="Other new messages on the board" on={prefs.messages} onChange={(messages) => savePrefs({ messages })} />
              <Toggle label={isParent ? 'Reward requests' : 'When a parent answers my reward'} on={prefs.rewards} onChange={(rewards) => savePrefs({ rewards })} />
              {!isParent && <Toggle label="Chores still to do (5 pm)" on={prefs.chores} onChange={(chores) => savePrefs({ chores })} />}
              {isParent && <Toggle label="New events from email to check" on={prefs.inbox} onChange={(inbox) => savePrefs({ inbox })} />}
            </div>
          </div>
        )}

        {ok && (
          <p className="text-xs text-muted">Notifications travel through Apple’s or Google’s push service, end-to-end encrypted, so they can’t read them.</p>
        )}
      </div>
    </Sheet>
  );
}
