// Recovery for a forgotten parent password. Run on the server, never exposed over the network:
//   docker compose exec web node server/reset-password.ts "Dad"
// Sets a new random temporary password, signs that person out everywhere, and prints the password once.
import { randomInt } from 'node:crypto';
import { all, get, run } from './db.ts';
import { hashSecret } from './secrets.ts';

const name = process.argv[2]?.trim();
if (!name) {
  const who = all<{ name: string; role: string }>('SELECT name, role FROM members WHERE archived=0 ORDER BY id');
  console.error('Usage: node server/reset-password.ts "<name>"\nPeople: ' + who.map((m) => `${m.name} (${m.role})`).join(', '));
  process.exit(2);
}
const m = get<{ id: number; name: string; role: string }>('SELECT id, name, role FROM members WHERE name=? AND archived=0', name);
if (!m) {
  console.error(`No active member named "${name}".`);
  process.exit(1);
}
const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
const pick = (n: number) => Array.from({ length: n }, () => abc[randomInt(abc.length)]).join('');
const secret = m.role === 'kid' ? String(randomInt(1000, 10000)) : `${pick(4)}-${pick(4)}-${pick(4)}`;
run('UPDATE members SET secret_hash=? WHERE id=?', await hashSecret(secret), m.id);
run('DELETE FROM sessions WHERE member_id=?', m.id);
console.log(`\n${m.name}'s new ${m.role === 'kid' ? 'PIN' : 'password'}: ${secret}\nSign in, then change it under your avatar → Change my password.\n`);
