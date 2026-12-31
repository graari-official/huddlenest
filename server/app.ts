import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { serveStatic } from '@hono/node-server/serve-static';
import { ZodError } from 'zod';
import { core } from './api-core.ts';
import { calendar } from './api-calendar.ts';
import { stars } from './api-stars.ts';
import { misc } from './api-misc.ts';
import { photos } from './api-photos.ts';
import { pushApi } from './api-push.ts';
import { assistantApi } from './api-assistant.ts';
import { voice } from './api-voice.ts';
import { type Env, HttpError } from './http.ts';
import { modules } from './modules.ts';
import { feed } from './ics.ts';
import { getMeta } from './db.ts';

export const app = new Hono<Env>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Frame-Options', 'DENY');
  c.header('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  // Everything the app loads comes from this server: no CDNs, fonts or analytics from outside.
  c.header('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
    "connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
});

// A web page somewhere else can point its own domain name at a home address ("DNS rebinding") and then talk to
// this server from a visitor's browser. Such a name never looks like a home address, so only those are answered:
// IP addresses, names without a dot, home-network and tailnet names, and the addresses set under "Set up a device".
const HOME_NAMES = /(^|\.)(localhost|local|lan|home|internal|home\.arpa|ts\.net)$/;
const hostOf = (v: string) => { try { return new URL(/^https?:\/\//.test(v) ? v : `http://${v}`).hostname.toLowerCase(); } catch { return ''; } };
export function hostAllowed(host: string | undefined): boolean {
  if (!host) return true; // not a browser
  const name = hostOf(host);
  if (!name) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(name) || name.startsWith('[') || !name.includes('.') || HOME_NAMES.test(name)) return true;
  const mine = [getMeta('server.lan_url'), getMeta('server.https_url'), process.env.LAN_URL, process.env.HTTPS_URL,
    ...(process.env.ALLOWED_HOSTS ?? '').split(',')].map((v) => hostOf((v ?? '').trim())).filter(Boolean);
  return mine.includes(name);
}
app.use('*', async (c, next) => {
  if (!hostAllowed(c.req.header('host'))) {
    return c.text('Huddlenest does not know this address. Open it by its home address, or add this name to ALLOWED_HOSTS in .env (see docs/guide.md).', 421);
  }
  await next();
});

const api = new Hono<Env>();
api.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  // CSRF: writes must carry a custom header, which a cross-site form or image can never send.
  // (x-family-hub is its older name, still sent by older modules' tests and by pages opened before an upgrade.)
  if (!['GET', 'HEAD'].includes(c.req.method) && (c.req.header('x-huddlenest') ?? c.req.header('x-family-hub')) !== '1') {
    return c.json({ error: 'Bad request origin' }, 403);
  }
  await next();
});
// Nobody, signed in or not, can make the server read a huge request. Voice clips have their own limit (api-voice.ts).
const limitBody = bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'That is too much to send at once' }, 413) });
api.use('*', (c, next) => (c.req.path === '/api/voice/transcribe' ? next() : limitBody(c, next)));
api.route('/', core);
api.route('/', calendar);
api.route('/', stars);
api.route('/', misc);
api.route('/', photos);
api.route('/', pushApi);
api.route('/', assistantApi);
api.route('/', voice);
for (const m of modules) if (m.routes) api.route('/', m.routes); // optional modules (modules.ts)
api.all('*', (c) => c.json({ error: 'Not found' }, 404));
api.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as any);
  if (err instanceof ZodError) return c.json({ error: err.issues[0]?.message ?? 'That does not look right' }, 400);
  console.error(err);
  return c.json({ error: 'Something went wrong on the server' }, 500);
});
app.route('/api', api);

app.get('/ics/:file', (c) => {
  const token = c.req.param('file').replace(/\.ics$/, '');
  const text = feed(token, c.req.query('all') === '1');
  if (!text) return c.text('Not found', 404);
  return c.body(text, 200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' });
});
app.get('/healthz', (c) => c.text('ok'));

const webRoot = process.env.WEB_ROOT || path.resolve('web/dist');
if (fs.existsSync(webRoot)) {
  const index = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });
  app.use('/sw.js', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-cache');
  });
  app.use('*', serveStatic({ root: path.relative(process.cwd(), webRoot) || '.' }));
  app.get('*', (c) => c.html(index, 200, { 'Cache-Control': 'no-cache' }));
}
