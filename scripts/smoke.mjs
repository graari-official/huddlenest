// Startup smoke test:  npm run smoke   (after npm run build:web)
// Starts the demo family (server/demo.ts, a new temporary database) on a free local port, then checks that the web
// app and its files are served and that the main read routes answer for a parent and for a kid. Fails on any error
// answer and on any error the server writes to its log. Makes no calls outside this computer.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

const port = await new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const base = `http://127.0.0.1:${port}`;
// Node 22 needs a flag to run TypeScript; Node 24 (what Huddlenest targets) does not.
const flags = Number(process.versions.node.split('.')[0]) < 23 ? ['--experimental-strip-types', '--no-warnings'] : [];
const server = spawn(process.execPath, [...flags, 'server/demo.ts'], {
  cwd: root,
  // The AI address points at a closed local port, so AI status checks answer "offline" at once.
  env: { ...process.env, DEMO_PORT: String(port), HOST: '127.0.0.1', LLM_BASE_URL: 'http://127.0.0.1:9/v1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '', errLog = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { errLog += d; });
let exited = null;
server.on('exit', (code) => { exited = code; });

const stop = () => { if (exited === null) server.kill('SIGTERM'); };
process.on('exit', stop);

async function waitUp() {
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    if (exited !== null) return false;
    try { if ((await fetch(`${base}/healthz`)).ok) return true; } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

class Client {
  jar = new Map();
  async call(method, url, body) {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'content-type': 'application/json', 'x-huddlenest': '1', cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      const [k, v] = [kv.slice(0, i), kv.slice(i + 1)];
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(sc) || !v) this.jar.delete(k); else this.jar.set(k, v);
    }
    return res;
  }
  async json(url) {
    const res = await this.call('GET', url);
    const text = await res.text();
    let ok = res.ok && /json/.test(res.headers.get('content-type') ?? '');
    if (ok) try { JSON.parse(text); } catch { ok = false; }
    check(ok, `GET ${url} → ${res.status}`);
    return ok ? JSON.parse(text) : null;
  }
}

try {
  check(await waitUp(), `demo server starts on ${base}`);
  if (failures.length) throw new Error('server did not start');

  // ---- The web app: its page, every file the page loads, and the installable-app files ----
  const web = new Client();
  const page = await web.call('GET', '/');
  const html = await page.text();
  check(page.ok && /<div id="root">/.test(html), `GET / → ${page.status} (app page)`);
  check(/default-src 'self'/.test(page.headers.get('content-security-policy') ?? ''), 'page carries the self-only CSP');
  const deep = await web.call('GET', '/some/client/route');
  check(deep.ok && (await deep.text()) === html, `GET /some/client/route → ${deep.status} (falls back to the app page)`);
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  check(files.some((f) => f.endsWith('.js')) && files.some((f) => f.endsWith('.css')), 'app page loads a script and a stylesheet');
  for (const f of new Set([...files, '/manifest.webmanifest', '/sw.js'])) {
    const res = await web.call('GET', f);
    await res.arrayBuffer();
    // A missing file would get the app page back (the fallback for client routes), so an HTML answer is a miss.
    const type = res.headers.get('content-type') ?? '';
    check(res.ok && !type.startsWith('text/html'), `GET ${f} → ${res.status} ${type.split(';')[0]}`);
  }
  const manifest = await (await web.call('GET', '/manifest.webmanifest')).json().catch(() => null);
  for (const src of new Set((manifest?.icons ?? []).map((i) => new URL(i.src, `${base}/`).pathname))) {
    const res = await web.call('GET', src);
    await res.arrayBuffer();
    check(res.ok && (res.headers.get('content-type') ?? '').startsWith('image/'), `GET manifest icon ${src} → ${res.status}`);
  }

  // ---- Signed out: only bootstrap answers ----
  const boot = await web.json('/api/bootstrap');
  check(boot && boot.needsSetup === false && boot.me === null, 'bootstrap: demo family exists, nobody signed in');
  const locked = await web.call('GET', '/api/events');
  check(locked.status === 401, `GET /api/events signed out → ${locked.status} (expected 401)`);

  // ---- A parent ----
  const parent = new Client();
  const login = await parent.call('POST', '/api/login', { name: 'Mom', secret: 'demo-family' });
  check(login.ok, `POST /api/login as Mom → ${login.status}`);
  const me = await parent.json('/api/bootstrap');
  check(me?.me?.role === 'parent', 'bootstrap: signed in as a parent');
  const today = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  for (const url of ['/api/members', '/api/settings', `/api/events?from=${today}&to=${later}`, '/api/chores', '/api/stars',
    '/api/rewards', '/api/lists', '/api/messages', '/api/messages/unread', '/api/inbox', '/api/inbox/count',
    '/api/server-info', '/api/immich', '/api/settings/photos', '/api/photos', '/api/devices', '/api/push', '/api/ai', '/api/assistant', '/api/assistant/chats',
    '/api/assistant/memories', '/api/assistant/log', '/api/assistant/log/summary']) await parent.json(url);
  const feed = await parent.json('/api/me/feed');
  const feedPath = feed && Object.values(feed).find((v) => typeof v === 'string' && v.includes('/ics/'));
  if (feedPath) {
    const ics = await parent.call('GET', new URL(feedPath, base).pathname);
    check(ics.ok && (await ics.text()).startsWith('BEGIN:VCALENDAR'), `GET calendar feed → ${ics.status}`);
  }

  // ---- A kid, with a PIN, on the device the parent just paired ----
  const ava = me?.members?.find((m) => m.name === 'Ava');
  check(!!ava, 'bootstrap lists the kid Ava');
  const kid = new Client();
  kid.jar = new Map(parent.jar);
  await kid.call('POST', '/api/logout');
  const kidLogin = await kid.call('POST', '/api/login', { memberId: ava?.id, secret: '1234' });
  check(kidLogin.ok, `POST /api/login as Ava with a PIN → ${kidLogin.status}`);
  const kidMe = await kid.json('/api/bootstrap');
  check(kidMe?.me?.role === 'kid', 'bootstrap: signed in as a kid');
  for (const url of ['/api/members', `/api/events?from=${today}&to=${later}`, '/api/chores', '/api/stars', '/api/rewards',
    '/api/lists', '/api/messages', '/api/assistant']) await kid.json(url);
  const kidInbox = await kid.call('GET', '/api/inbox');
  const kidPhotos = await kid.call('GET', '/api/photos');
  check(kidPhotos.status === 403, `GET /api/photos as a kid → ${kidPhotos.status} (expected 403)`);
  check(kidInbox.status === 403, `GET /api/inbox as a kid → ${kidInbox.status} (expected 403)`);
} catch (err) {
  failures.push(String(err?.message ?? err));
} finally {
  stop();
  await new Promise((r) => (exited !== null ? r() : server.once('exit', r)));
}

// Anything the server logged as an error fails the run, even when every answer looked fine.
// Node's own notices (an experimental feature, a deprecation) are not the app's errors.
const serverErrors = errLog.split('\n').filter((l) => l.trim() && !/^\(node:\d+\) \w*Warning:|^\(Use `node --trace-/.test(l));
check(serverErrors.length === 0, 'server logged no errors');
if (serverErrors.length || failures.length) {
  console.log('\n---- server output ----\n' + log + errLog);
  console.log(`\n${failures.length} check(s) failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nSmoke test passed.');
