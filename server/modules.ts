// Optional modules. Each folder in modules/ (or $MODULES_DIR) with a server/index.ts is loaded at start-up:
// its migrations run, its routes are mounted (app.ts), its kitchen-display permissions are added, and the
// assistant gets its facts (assistant.ts). See modules/README.md. Without any modules Huddlenest runs as usual.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { allowForKiosk } from './auth.ts';
import { db, getMeta, setMeta } from './db.ts';
import type { ServerModule } from './sdk.ts';

const dir = process.env.MODULES_DIR || path.resolve('modules');

function migrateModule(m: ServerModule) {
  const key = `module.${m.id}.version`;
  const list = m.migrations ?? [];
  for (let i = Number(getMeta(key) ?? 0); i < list.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(list[i]);
      setMeta(key, String(i + 1));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export const modules: ServerModule[] = [];
for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
  const entry = path.join(dir, name, 'server', 'index.ts');
  if (!fs.existsSync(entry)) continue;
  const m = (await import(pathToFileURL(entry).href)).default as ServerModule | undefined;
  if (!m?.id) throw new Error(`modules/${name}/server/index.ts must "export default defineModule({ id, ... })"`);
  if (modules.some((x) => x.id === m.id)) throw new Error(`Two modules use the id "${m.id}"`);
  migrateModule(m);
  if (m.kioskMay) allowForKiosk(...m.kioskMay);
  modules.push(m);
}
if (modules.length) console.log(`Modules: ${modules.map((m) => m.id).join(', ')}`);
