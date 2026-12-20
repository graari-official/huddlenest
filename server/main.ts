import { serve } from '@hono/node-server';
import { getMeta } from './db.ts';
import { app } from './app.ts';
import { ensureSetupCode } from './auth.ts';
import { startJobs } from './jobs.ts';
import { setZone } from './time.ts';
import { secretSource } from './secrets.ts';

const savedZone = getMeta('timezone');
if (savedZone) {
  try { setZone(savedZone); } catch { /* fall back to TZ_NAME */ }
}
const secret = secretSource();
if (secret === 'missing') {
  console.error('APP_SECRET is not set (or is shorter than 32 characters), so Huddlenest will not start.\n' +
    'Put a long random value in .env, as .env.example explains (for example: openssl rand -hex 32), then run "docker compose up -d" again.');
  process.exit(1);
}
if (secret === 'file') {
  console.warn('APP_SECRET is not set (or is shorter than 32 characters). The key that protects the saved mailbox password is being kept next to the database instead; see .env.example.');
}
ensureSetupCode();
startJobs();

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port, hostname: process.env.HOST || '0.0.0.0' }, () =>
  console.log(`Huddlenest is listening on :${port}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => process.exit(0));
