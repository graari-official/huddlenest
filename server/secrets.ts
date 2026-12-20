import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './db.ts';

// ---- Password / PIN hashing (scrypt: memory-hard, built into Node, no native add-on) ----
const N = 1 << 15;
function derive(secret: string, salt: Buffer, n: number): Promise<Buffer> {
  return new Promise((ok, fail) =>
    scrypt(secret.normalize('NFKC'), salt, 32, { N: n, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) =>
      e ? fail(e) : ok(k),
    ),
  );
}
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(secret, salt, N);
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const [alg, n, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await derive(secret, Buffer.from(salt, 'base64'), Number(n));
  return want.length === got.length && timingSafeEqual(want, got);
}

export const newToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// ---- Encryption at rest for the mailbox password (AES-256-GCM, key from APP_SECRET) ----
function appSecret(): string {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 32) return process.env.APP_SECRET;
  // Dev fallback only: production sets APP_SECRET in .env so the key never sits beside the database.
  if (!fs.existsSync(devKeyFile)) {
    if (process.env.NODE_ENV === 'production') throw new Error('APP_SECRET is not set (see .env.example)');
    fs.writeFileSync(devKeyFile, newToken(48), { mode: 0o600 });
  }
  return fs.readFileSync(devKeyFile, 'utf8').trim();
}
const devKeyFile = path.join(dataDir, 'dev-secret.key');
/**
 * 'env': APP_SECRET is set. 'file': an older or development install whose key sits beside the database.
 * 'missing': neither, which a production server refuses to start with (main.ts).
 */
export const secretSource = (): 'env' | 'file' | 'missing' =>
  (process.env.APP_SECRET ?? '').length >= 32 ? 'env'
    : fs.existsSync(devKeyFile) || process.env.NODE_ENV !== 'production' ? 'file' : 'missing';
let key: Buffer | undefined;
// 'family-hub' is the app's first name. It is part of the key: changing it makes every saved secret unreadable.
const encKey = () => (key ??= Buffer.from(hkdfSync('sha256', appSecret(), 'family-hub', 'mail-credentials', 32)));

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join(':');
}
export function decrypt(blob: string): string {
  const [v, iv, tag, body] = blob.split(':');
  if (v !== 'v1') throw new Error('Unknown ciphertext version');
  const d = createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}
