import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmt, useApp } from './lib';
import { Btn, ErrorNote, Label, SectionTitle, Toggle, cx, useBusy } from './ui';

interface Photo { id: string; taken: string | null }
interface Album { id: string; name: string; count: number }
interface Immich { url: string; hasKey: boolean; ok: boolean; version?: string; albums?: Album[]; error?: string }
interface Slideshow { on: boolean; source: string; seconds: number; connected: boolean }

const src = (p: Photo) => `/api/photos/${p.id}`;

/** The photo on screen, last in the list, and the one it fades in over. Each is loaded before it is shown. */
function useRolling(photos: Photo[] | undefined, seconds: number) {
  const [shown, setShown] = useState<Photo[]>([]);
  useEffect(() => {
    if (!photos?.length) { setShown([]); return; }
    let timer = 0, next = 0, dead = false;
    const step = () => {
      const p = photos[next++ % photos.length];
      const img = new Image();
      img.onload = () => {
        if (dead) return;
        setShown((s) => (s.at(-1)?.id === p.id ? s : [...s.slice(-1), p]));
        timer = window.setTimeout(step, seconds * 1000);
      };
      img.onerror = () => { if (!dead) timer = window.setTimeout(step, 5000); }; // skip it; the last one stays up
      img.src = src(p);
    };
    step();
    return () => { dead = true; clearTimeout(timer); };
  }, [photos, seconds]);
  return shown;
}

/** Empty while photos are off or none has loaded yet, so the display can lay itself out without them. */
export function useKioskPhotos() {
  const { data } = useQuery({
    queryKey: ['photos'], queryFn: () => api<{ seconds: number; photos: Photo[] }>('GET', '/photos'),
    refetchInterval: 5 * 60_000, // the server picks new ones every half hour
  });
  return useRolling(data?.photos, data?.seconds ?? 20);
}

/** The big rolling photo on the kitchen display. */
export function PhotoFrame({ shown, className }: { shown: Photo[]; className?: string }) {
  const taken = shown.at(-1)?.taken;
  return (
    <section aria-label="Photos" className={className}>
      <SectionTitle>Photos</SectionTitle>
      <div className="card relative aspect-video max-h-[calc(100dvh-22rem)] w-full overflow-hidden">
        {shown.map((p) => (
          <div key={p.id} className="absolute inset-0 overflow-hidden bg-sunk [animation:fade_1.2s_ease-out]">
            {/* Tall photos are shown whole, over a blurred copy of themselves, so nobody's head is cut off. */}
            <img src={src(p)} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl" />
            <img src={src(p)} alt="Family photo" className="absolute inset-0 size-full object-contain" />
          </div>
        ))}
        {taken && (
          <span className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-sm font-semibold text-white">
            {fmt(`${taken}-01`, { month: 'long', year: 'numeric' })}
          </span>
        )}
      </div>
    </section>
  );
}

const useImmich = () => useQuery({ queryKey: ['immich'], queryFn: () => api<Immich>('GET', '/immich'), staleTime: 0 });

/** Settings: connect the family's own Immich server. */
export function ImmichSettings() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const { data } = useImmich();
  const [f, setF] = useState<{ url: string; key: string } | null>(null);
  const { busy, error, run } = useBusy();
  useEffect(() => { if (data && !f) setF({ url: data.url, key: '' }); }, [data, f]);
  if (!data || !f) return null;
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['slideshow'] }), qc.invalidateQueries({ queryKey: ['photos'] })]);
  const save = () => run(async () => {
    const now = await api<Immich>('PUT', '/immich', { url: f.url, key: f.key || undefined });
    qc.setQueryData(['immich'], now);
    setF({ url: now.url, key: '' });
    await refresh();
    toast(now.ok ? 'Connected to Immich' : 'Saved, but it does not work yet', now.ok ? 'ok' : 'error');
  });
  const disconnect = () => {
    if (!window.confirm('Disconnect Immich? The saved API key is deleted and photos leave the kitchen display.')) return;
    void run(async () => {
      await api('DELETE', '/immich');
      setF(null);
      await qc.invalidateQueries({ queryKey: ['immich'] });
      await refresh();
    });
  };
  return <>
    <SectionTitle>Photos from Immich</SectionTitle>
    <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {data.hasKey && (
        <p className="flex items-center gap-2 font-medium">
          <span className={cx('size-2.5 shrink-0 rounded-full', data.ok ? 'bg-good' : 'bg-bad')} />
          {data.ok ? `Connected · Immich ${data.version}` : data.error}
        </p>
      )}
      <p className="text-sm text-muted">Show photos from your own <b>Immich</b> server on the kitchen display. In Immich, open Account Settings → API Keys and make a key with only these permissions: <b>album.read</b>, <b>asset.read</b> and <b>asset.view</b>. Huddlenest can then look but never change anything. The key is stored encrypted.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label text="Immich address" hint="Its home network address, or its Tailscale one, such as http://photos.example.ts.net:2283."><input className="field" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="http://192.168.1.20:2283" maxLength={200} inputMode="url" autoCapitalize="none" autoComplete="off" /></Label>
        <Label text="API key"><input className="field" type="password" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} placeholder={data.hasKey ? 'Saved. Type to replace' : ''} maxLength={200} autoComplete="new-password" /></Label>
      </div>
      {data.ok && <p className="text-sm text-muted">Next, choose which photos to show under <a className="font-medium text-accent underline" href="#/setup">Set up a device</a>.</p>}
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Btn small kind="primary" busy={busy} disabled={!f.url.trim()}>Save and test</Btn>
        {data.hasKey && <Btn small type="button" disabled={busy} onClick={disconnect}>Disconnect</Btn>}
      </div>
    </form>
  </>;
}

const PACE = [[10, '10 seconds'], [20, '20 seconds'], [60, 'minute'], [300, '5 minutes'], [900, '15 minutes']] as const;

/** Part of the kitchen display's settings: which photos it shows, and how fast they change. */
export function SlideshowSettings() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const settings = useQuery({ queryKey: ['slideshow'], queryFn: () => api<Slideshow>('GET', '/settings/photos') });
  const s = settings.data;
  const immich = useQuery({ queryKey: ['immich'], queryFn: () => api<Immich>('GET', '/immich'), enabled: !!s?.connected });
  const { error, run } = useBusy();
  const [asking, setAsking] = useState(false); // switched on, but which photos is not chosen yet
  if (!s) return null;
  if (!s.connected) return <p className="text-sm text-muted">Want family photos on it too? <a className="font-medium text-accent underline" href="#/settings">Connect your Immich server in Settings</a>.</p>;
  const on = s.on || asking;
  const save = (change: Partial<Slideshow>) => run(async () => {
    const { connected: _, ...next } = { ...s, ...change };
    await api('PUT', '/settings/photos', next);
    setAsking(false);
    await qc.invalidateQueries({ queryKey: ['slideshow'] });
    toast('Saved');
  });
  const toggle = (want: boolean) => {
    if (want && !s.source) setAsking(true);
    else if (!want && !s.on) setAsking(false);
    else void save({ on: want });
  };
  const albums = immich.data?.albums ?? [];
  const known = ['', 'favorites', 'all', ...albums.map((a) => `album:${a.id}`)].includes(s.source);
  return (
    <div className="space-y-3">
      <Toggle label="Show rolling photos from Immich" on={on} onChange={toggle} />
      {on && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Label text="Which photos" hint="Everyone who walks past can see them. An album made for this is the safest choice.">
            <select className="field" value={s.source} onChange={(e) => e.target.value && void save({ on: true, source: e.target.value })}>
              {!s.source && <option value="">Choose…</option>}
              {!known && <option value={s.source}>The album chosen before</option>}
              {albums.length > 0 && <optgroup label="Albums">{albums.map((a) => <option key={a.id} value={`album:${a.id}`}>{a.name} ({a.count})</option>)}</optgroup>}
              <option value="favorites">Favourites</option>
              <option value="all">All photos</option>
            </select>
          </Label>
          <Label text="New photo every">
            <select className="field" value={s.seconds} onChange={(e) => void save({ on: s.on, seconds: Number(e.target.value) })}>
              {PACE.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
            </select>
          </Label>
        </div>
      )}
      {on && immich.data && !immich.data.ok && <p className="text-sm font-semibold text-bad">{immich.data.error}</p>}
      <ErrorNote error={error} />
    </div>
  );
}
