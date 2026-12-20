import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { Copy, Home, Pencil, ShieldCheck } from 'lucide-react';
import { api, useApp } from './lib';
import { Btn, ErrorNote, Label, SectionTitle, Sheet, useBusy } from './ui';

interface Info { lanUrl: string; httpsUrl: string }

/** A QR code drawn as inline SVG, so nothing is fetched from anywhere. */
function Qr({ text }: { text: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="size-36 shrink-0 rounded-xl bg-white" role="img" aria-label={`QR code for ${text}`} shapeRendering="crispEdges">
      <path d={d} fill="#000" />
    </svg>
  );
}

function Address({ icon, title, url, good, limits }: { icon: React.ReactNode; title: string; url: string; good: string; limits?: string }) {
  const { toast } = useApp();
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Address copied'); } catch { toast('Select the address and copy it', 'error'); } };
  return (
    <div className="flex flex-wrap items-center gap-4 py-4">
      <Qr text={url} />
      <div className="min-w-0 flex-1 basis-52">
        <div className="flex items-center gap-2 font-semibold">{icon}{title}</div>
        <div className="mt-1 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-sunk px-2 py-1.5 text-sm select-all">{url}</code>
          <Btn small onClick={copy} aria-label={`Copy ${title} address`}><Copy size={14} /> Copy</Btn>
        </div>
        <p className="mt-2 text-sm text-muted">{good}</p>
        {limits && <p className="mt-1 text-sm text-muted">{limits}</p>}
      </div>
    </div>
  );
}

export function ConnectDevices() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['server-info'], queryFn: () => api<Info>('GET', '/server-info') });
  const [edit, setEdit] = useState(false);
  if (!data) return null;
  const here = location.origin;
  return (
    <>
      <SectionTitle action={<Btn small kind="ghost" onClick={() => setEdit(true)}><Pencil size={14} /> Edit</Btn>}>Connect a device</SectionTitle>
      <div className="card divide-y divide-line px-4">
        <p className="py-4 text-sm text-muted">
          Scan a code with the new device’s camera, or type the address into its browser. Then choose <b>Install app</b> (Android)
          or <b>Share → Add to Home Screen</b> (iPhone). A parent signs in first on every new device.
        </p>
        {data.lanUrl && (
          <Address icon={<Home size={18} />} title="At home (Wi-Fi)" url={data.lanUrl}
            good="For devices that never leave the house, like the kitchen tablet. No extra app needed."
            limits="Only works on the home network. Notifications and keep-screen-awake are not available at this address." />
        )}
        {data.httpsUrl && (
          <Address icon={<ShieldCheck size={18} />} title="Anywhere (secure)" url={data.httpsUrl}
            good="For phones. Works at home and away, with notifications."
            limits="The device needs the Tailscale app, signed in to the family’s account." />
        )}
        {!data.lanUrl && !data.httpsUrl && <p className="py-4 text-sm text-muted">No addresses are set yet. Tap Edit to add them.</p>}
        <p className="py-3 text-xs text-muted">
          You are using <code>{here}</code> right now. Each address keeps its own sign-in, so pick one per device and stick with it.
        </p>
      </div>
      {edit && <EditSheet info={data} onClose={() => { setEdit(false); qc.invalidateQueries({ queryKey: ['server-info'] }); }} />}
    </>
  );
}

function EditSheet({ info, onClose }: { info: Info; onClose: () => void }) {
  const [f, setF] = useState(info);
  const { busy, error, run } = useBusy();
  useEffect(() => setF(info), [info]);
  return (
    <Sheet title="Server addresses" onClose={onClose}
      footer={<><Btn kind="ghost" onClick={onClose}>Cancel</Btn><span className="flex-1" /><Btn kind="primary" busy={busy} onClick={() => run(async () => { await api('PUT', '/server-info', f); onClose(); })}>Save</Btn></>}>
      <div className="space-y-4">
        <p className="text-sm text-muted">These are only shown to help set up devices; changing them does not move the server.</p>
        <Label text="Home network address" hint="The server’s address on your Wi-Fi, with the port. Leave empty to hide it.">
          <input className="field" value={f.lanUrl} onChange={(e) => setF({ ...f, lanUrl: e.target.value })} placeholder="http://192.168.1.20:3001" inputMode="url" autoCapitalize="none" />
        </Label>
        <Label text="Secure address (Tailscale)" hint="The https address from Tailscale Serve. Leave empty to hide it.">
          <input className="field" value={f.httpsUrl} onChange={(e) => setF({ ...f, httpsUrl: e.target.value })} placeholder="https://my-server.tailnet.ts.net" inputMode="url" autoCapitalize="none" />
        </Label>
        <ErrorNote error={error} />
      </div>
    </Sheet>
  );
}
