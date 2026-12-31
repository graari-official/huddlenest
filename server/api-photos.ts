// Photos from the family's Immich server (immich.ts) on the kitchen display: connecting it, choosing what to show,
// and handing the pictures out. The browser never sees Immich's address or key: every picture passes through here.
import { Hono } from 'hono';
import { z } from 'zod';
import { getMeta, setMeta } from './db.ts';
import { requireAuth, requireParent } from './auth.ts';
import { type Ctx, type Env, body, emit, fail } from './http.ts';
import {
  type Photo, type Source, ImmichError, UUID, checkImmich, cleanUrl, forgetImmich, immichConfig, immichConnected,
  preview, randomPhotos, saveImmich,
} from './immich.ts';

export const photos = new Hono<Env>();
photos.use('*', requireAuth);

// ---- The connection: parents only ----
photos.get('/immich', requireParent, async (c) =>
  c.json({ ...immichConfig(), ...(immichConnected() ? await checkImmich() : { ok: false }) }));

const Url = z.string().max(200).transform(cleanUrl).refine((u) => {
  try {
    const p = new URL(u);
    return /^https?:$/.test(p.protocol) && !p.username && !p.password && !p.search && !p.hash;
  } catch { return false; }
}, 'Use an address like http://192.168.1.20:2283');
photos.put('/immich', requireParent, async (c) => {
  const b = await body(c, z.object({ url: Url, key: z.string().trim().max(200).optional() }));
  // Like the mailbox password: a saved key only ever goes to the server it was entered for.
  const now = immichConfig();
  if (!b.key && !now.hasKey) fail(400, 'Enter an API key from Immich');
  if (!b.key && b.url !== now.url) fail(400, 'Enter the API key again when you change the address');
  // Another server has other albums, so what to show is chosen again.
  if (b.url !== now.url) stopSlideshow();
  saveImmich(b.url, b.key);
  startOver();
  return c.json({ ...immichConfig(), ...(await checkImmich()) });
});
photos.delete('/immich', requireParent, (c) => {
  forgetImmich();
  stopSlideshow();
  startOver();
  return c.json({ ok: true });
});

// ---- What the kitchen display shows. Off, and nothing chosen, until a parent picks. ----
const SourceIn = z.string().refine((s) => s === '' || s === 'favorites' || s === 'all' || (s.startsWith('album:') && UUID.test(s.slice(6))), 'Choose which photos to show');
const slideshow = () => ({
  on: getMeta('photos.on') === '1',
  source: getMeta('photos.source') ?? '',
  seconds: Number(getMeta('photos.seconds')) || 20,
});
function stopSlideshow() {
  setMeta('photos.on', '0');
  setMeta('photos.source', null);
}
photos.get('/settings/photos', requireParent, (c) => c.json({ ...slideshow(), connected: immichConnected() }));
photos.put('/settings/photos', requireParent, async (c) => {
  const b = await body(c, z.object({ on: z.boolean(), source: SourceIn, seconds: z.number().int().min(5).max(3600) }));
  if (b.on && !immichConnected()) fail(400, 'Connect Immich in Settings first');
  if (b.on && !b.source) fail(400, 'Choose which photos to show');
  setMeta('photos.on', b.on ? '1' : '0');
  setMeta('photos.source', b.source || null);
  setMeta('photos.seconds', String(b.seconds));
  startOver();
  return c.json({ ok: true });
});

// ---- The rolling photos ----
const BATCH = 60;
const FRESH_MS = 30 * 60_000; // then a new random batch
const RETRY_MS = 60_000; // after Immich failed to answer
let batch: Photo[] = [];
let before: Photo[] = []; // the batch a display may still be going through
let pickAfter = 0;
let picking: Promise<void> | null = null;
let round = 0; // goes up when the settings change, so a slow answer for the old settings is dropped

function startOver() {
  round++;
  batch = [];
  before = [];
  pickAfter = 0;
  picking = null;
  emit('photos');
}
function parseSource(s: string): Source {
  if (s.startsWith('album:')) return { kind: 'album', id: s.slice(6) };
  return s === 'all' ? { kind: 'all' } : { kind: 'favorites' };
}
async function pick(source: string) {
  const mine = round;
  try {
    const next = await randomPhotos(parseSource(source), BATCH);
    if (mine !== round) return;
    before = batch;
    batch = next;
    pickAfter = Date.now() + FRESH_MS;
  } catch (e) {
    if (!(e instanceof ImmichError)) throw e;
    if (mine === round) pickAfter = Date.now() + RETRY_MS; // keep showing the photos we have
  } finally {
    if (mine === round) picking = null;
  }
}
/** Kids have no page that shows these, so only the display and parents may ask. */
const mayLook = (c: Ctx) => { if (c.get('member').role === 'kid') fail(403, 'Photos are only on the kitchen display'); };

photos.get('/photos', async (c) => {
  mayLook(c);
  const s = slideshow();
  if (!s.on || !s.source || !immichConnected()) return c.json({ seconds: s.seconds, photos: [] });
  if (Date.now() >= pickAfter) await (picking ??= pick(s.source));
  return c.json({ seconds: s.seconds, photos: batch });
});
photos.get('/photos/:id', async (c) => {
  mayLook(c);
  const id = c.req.param('id');
  // Only photos picked for the slideshow, never any photo whose id someone knows.
  if (!slideshow().on || ![...batch, ...before].some((p) => p.id === id)) fail(404, 'That photo is not in the slideshow');
  try {
    const { type, data } = await preview(id);
    // Long enough to load a photo ahead of time and then show it without fetching it twice.
    return c.body(data, 200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=600' });
  } catch (e) {
    if (e instanceof ImmichError) return fail(502, e.message);
    throw e;
  }
});
