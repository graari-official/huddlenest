// The Immich connector: the one place the server talks to a family's own Immich photo server (https://immich.app).
// It knows nothing about who may see what or where photos are shown; that is api-photos.ts, its first user.
// Read-only: it lists albums, picks random photos and fetches one preview image at a time.
import { getMeta, setMeta } from './db.ts';
import { decrypt, encrypt } from './secrets.ts';

/** Test hook: replace `fetch` to stub the network. */
export const transport = { fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, init) };

export interface Album { id: string; name: string; count: number }
/** taken: the month it was taken, like 2021-06. Nothing else about a photo (place, people, file name) is kept. */
export interface Photo { id: string; taken: string | null }
export type Source = { kind: 'all' } | { kind: 'favorites' } | { kind: 'album'; id: string };

/** Its message is written for a parent to read. */
export class ImmichError extends Error {}

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|avif|gif)$/;

export const immichConfig = () => ({ url: getMeta('immich.url') ?? '', hasKey: !!getMeta('immich.key') });
export const immichConnected = () => { const c = immichConfig(); return !!c.url && c.hasKey; };
/** People paste the address with or without a trailing slash or /api. */
export const cleanUrl = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/api$/, '');
export function saveImmich(url: string, key?: string) {
  setMeta('immich.url', url);
  if (key) setMeta('immich.key', encrypt(key));
}
export function forgetImmich() {
  setMeta('immich.url', null);
  setMeta('immich.key', null);
}

async function call(path: string, permission: string, json?: unknown): Promise<Response> {
  if (!immichConnected()) throw new ImmichError('Immich is not connected yet');
  let key: string;
  try { key = decrypt(getMeta('immich.key')!); } catch { throw new ImmichError('The saved API key can no longer be read. Enter it again.'); }
  let res: Response;
  try {
    res = await transport.fetch(`${immichConfig().url}/api${path}`, {
      method: json === undefined ? 'GET' : 'POST',
      headers: { 'x-api-key': key, ...(json === undefined ? {} : { 'content-type': 'application/json' }) },
      body: json === undefined ? undefined : JSON.stringify(json),
      redirect: 'error', // the key only ever goes to the address a parent typed
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ImmichError('Could not reach Immich at that address');
  }
  if (res.ok) return res;
  void res.body?.cancel().catch(() => {});
  if (res.status === 401) throw new ImmichError('Immich did not accept that API key');
  if (res.status === 403) throw new ImmichError(`The API key needs the ${permission} permission`);
  throw new ImmichError(`Immich answered with an error (${res.status})`);
}
async function callJson(path: string, permission: string, json?: unknown): Promise<any> {
  const res = await call(path, permission, json);
  try { return await res.json(); } catch { throw new ImmichError('That address does not answer like an Immich server'); }
}
const list = (v: unknown): any[] => {
  if (!Array.isArray(v)) throw new ImmichError('That address does not answer like an Immich server');
  return v;
};

async function version(): Promise<{ major: number; minor: number; text: string }> {
  const v = await callJson('/server/version', 'server.about');
  if (!Number.isInteger(v?.major) || !Number.isInteger(v?.minor)) throw new ImmichError('That address does not answer like an Immich server');
  return { major: v.major, minor: v.minor, text: `${v.major}.${v.minor}.${Number(v.patch) || 0}` };
}

export async function albums(): Promise<Album[]> {
  const found = list(await callJson('/albums', 'album.read'));
  // Before version 3, albums other people shared with this account came only when asked for.
  if ((await version()).major < 3) found.push(...list(await callJson('/albums?shared=true', 'album.read')));
  const byId = new Map<string, Album>();
  for (const a of found) if (UUID.test(a?.id)) byId.set(a.id, { id: a.id, name: String(a.albumName || 'Untitled').slice(0, 100), count: Number(a.assetCount) || 0 });
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Random photos: never videos, and never anything archived, hidden, locked or in the bin. */
export async function randomPhotos(source: Source, size: number): Promise<Photo[]> {
  const v = await version();
  // 3.2 brought a new way to search and marked the old fields as going away. In an album, the new way also finds
  // the photos other people added; the old one finds only those of the key's owner and their partners.
  const query = v.major > 3 || (v.major === 3 && v.minor >= 2)
    ? { filter: {
      type: { eq: 'IMAGE' }, visibility: { eq: 'timeline' },
      ...(source.kind === 'favorites' ? { isFavorite: { eq: true } } : {}),
      ...(source.kind === 'album' ? { albumIds: { any: [source.id] } } : {}),
    } }
    : {
      type: 'IMAGE', visibility: 'timeline',
      ...(source.kind === 'favorites' ? { isFavorite: true } : {}),
      ...(source.kind === 'album' ? { albumIds: [source.id] } : {}),
    };
  return list(await callJson('/search/random', 'asset.read', { size, ...query }))
    .filter((a) => UUID.test(a?.id) && a.type === 'IMAGE' && !a.isTrashed)
    .map((a) => ({ id: a.id, taken: /^\d{4}-\d{2}/.exec(String(a.localDateTime ?? ''))?.[0] ?? null }));
}

/** One screen-sized preview, never the original file. */
export async function preview(id: string): Promise<{ type: string; data: Uint8Array<ArrayBuffer> }> {
  if (!UUID.test(id)) throw new ImmichError('That is not a photo');
  const res = await call(`/assets/${id}/thumbnail?size=preview`, 'asset.view');
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.test(type) || !res.body) {
    void res.body?.cancel().catch(() => {});
    throw new ImmichError('Immich did not send a picture');
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const part of res.body) {
      size += part.length;
      if (size > MAX_IMAGE_BYTES) break; // leaving the loop cancels the download
      parts.push(part);
    }
  } catch {
    throw new ImmichError('The connection to Immich was lost');
  }
  if (size > MAX_IMAGE_BYTES) throw new ImmichError('That picture is too big');
  return { type, data: new Uint8Array(Buffer.concat(parts)) };
}

/** Tries each thing the connector does, so a missing permission shows up in Settings and not as an empty screen. */
export async function checkImmich(): Promise<{ ok: true; version: string; albums: Album[] } | { ok: false; error: string }> {
  try {
    const v = await version();
    const found = await albums();
    const [one] = await randomPhotos({ kind: 'all' }, 1);
    if (one) await preview(one.id);
    return { ok: true, version: v.text, albums: found };
  } catch (e) {
    if (e instanceof ImmichError) return { ok: false, error: e.message };
    throw e;
  }
}
