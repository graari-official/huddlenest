import { serve } from '@hono/node-server';
import { getMeta } from './db.ts';
import { app } from './app.ts';
import { ensureSetupCode } from './auth.ts';
import { startJobs } from './jobs.ts';
import { setZone } from './time.ts';

const savedZone = getMeta('timezone');
if (savedZone) {
  try { setZone(savedZone); } catch { /* fall back to TZ_NAME */ }
}
if ((process.env.APP_SECRET ?? '').length < 32) {
  console.warn('APP_SECRET is not set (or is shorter than 32 characters). The key that protects the saved mailbox password is being kept next to the database instead; see .env.example.');
}
ensureSetupCode();
startJobs();

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port, hostname: process.env.HOST || '0.0.0.0' }, () =>
  console.log(`Huddlenest is listening on :${port}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => process.exit(0));
