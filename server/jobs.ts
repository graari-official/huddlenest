// Background work runs inside the server with its own identity — no signed-in user needed.
import fs from 'node:fs';
import path from 'node:path';
import { db, getMeta, run, setMeta } from './db.ts';
import { mailConfig, syncMail } from './mail.ts';
import { nowLocal } from './time.ts';
import { sendReminders } from './push.ts';

const backupDir = process.env.BACKUP_DIR || path.resolve('backups');
const KEEP = 21;

export function backupNow(): string {
  fs.mkdirSync(backupDir, { recursive: true });
  const { date, time } = nowLocal();
  const file = path.join(backupDir, `hub-${date}-${time.replace(':', '')}.db`);
  fs.rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  const old = fs.readdirSync(backupDir).filter((f) => /^hub-.*\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) fs.rmSync(path.join(backupDir, f), { force: true });
  setMeta('backup.last', date);
  return file;
}

function tick() {
  const { date, time } = nowLocal();
  try {
    if (getMeta('backup.last') !== date && time >= '03:00') console.log('Nightly backup →', backupNow());
  } catch (e) {
    console.error('Backup failed:', e);
  }
  try {
    run(`DELETE FROM sessions WHERE expires_at < datetime('now')`);
  } catch { /* next tick */ }
  const last = Date.parse(getMeta('mail.last_run') ?? '') || 0;
  if (mailConfig().enabled && Date.now() - last > 14 * 60_000) {
    syncMail().then((r) => {
      if (r.added || r.suggestions || r.error) console.log('Mail sync:', JSON.stringify(r));
    }).catch((e) => console.error('Mail sync failed:', e));
  }
}

export function startJobs() {
  setTimeout(tick, 15_000);
  setInterval(tick, 5 * 60_000);
  setInterval(() => sendReminders().catch((e) => console.error('Reminders failed:', e)), 60_000);
}
