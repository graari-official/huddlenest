// Try Huddlenest with a made-up family:  npm run demo  → http://localhost:3100
// Everything lives in a new temporary folder, so it can never read or change a real family's data, and it only
// listens on this computer (unless HOST is set). The people, emails and plans below are invented.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huddlenest-demo-'));
delete process.env.DB_PATH;
Object.assign(process.env, { APP_SECRET: randomBytes(48).toString('base64url'), DATA_DIR: dir, BACKUP_DIR: path.join(dir, 'backups'), HOST: process.env.HOST || '127.0.0.1', PORT: process.env.DEMO_PORT || '3100' });
// Imported only now: opening the database happens on import.
const { run, setMeta, tx } = await import('./db.ts');
const { hashSecret, newToken } = await import('./secrets.ts');
const { addDays, mondayOf, today, weekday } = await import('./time.ts');

const PASSWORD = 'demo-family', PIN = '1234';
const [password, pin] = await Promise.all([hashSecret(PASSWORD), hashSecret(PIN)]);
const now = today();
const at = (daysAgo: number, time: string) => `${addDays(now, -daysAgo)} ${time}:00`;

tx(() => {
  setMeta('family.name', 'The Robinsons');
  setMeta('assistant.kid_note', 'Ava is 8 and loves animals. Ben is 11 and is into space and building things.');
  const person = (name: string, role: string, color: string, emoji: string, school = '') =>
    run('INSERT INTO members(name,role,color,emoji,secret_hash,ics_token,school) VALUES(?,?,?,?,?,?,?)', name, role, color, emoji, role === 'kid' ? pin : password, newToken(24), school);
  const mom = person('Mom', 'parent', 'teal', '🦊');
  const dad = person('Dad', 'parent', 'blue', '🐻');
  const ava = person('Ava', 'kid', 'pink', '🦄', JSON.stringify({ grade: '3rd grade', cls: '3A', teachers: ['Ms. Rivers'], groups: ['Art club'] }));
  const ben = person('Ben', 'kid', 'orange', '🚀', JSON.stringify({ grade: '6th grade', cls: '6C', teachers: ['Mr. Stone'], groups: ['Robotics club'] }));

  // ---- Calendar ----
  const event = (title: string, date: string, start: string | null, end: string | null, who: number[], more: { location?: string; notes?: string; freq?: string; driver?: number; endDate?: string } = {}) => {
    const id = run('INSERT INTO events(title,notes,location,all_day,date,end_date,start_time,end_time,freq,byday,driver_id,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      title, more.notes ?? '', more.location ?? '', start ? 0 : 1, date, more.endDate ?? null, start, end, more.freq ?? null,
      more.freq === 'weekly' ? String(weekday(date)) : null, more.driver ?? null, mom);
    for (const m of who) run('INSERT INTO event_members(event_id,member_id) VALUES(?,?)', id, m);
  };
  const monday = mondayOf(now);
  event('Swim practice', now, '16:00', '17:00', [ava], { location: 'Community pool', driver: dad });
  event('Taco night', now, '18:30', null, [], { notes: 'Ben is making the guacamole' });
  event('Robotics club', addDays(now, 1), '15:30', '17:00', [ben], { location: 'School library', freq: 'weekly', driver: mom });
  event('Dentist', addDays(now, 2), '09:15', '10:00', [ava, ben], { location: 'Maple Street Dental', driver: mom });
  event('Movie night', addDays(now, 2), '19:00', null, [], { notes: 'Ava picks' });
  event('Grandma visits', addDays(now, 3), null, null, [], { endDate: addDays(now, 4) });
  event('Hike at Pine Ridge', addDays(now, 4), '10:00', '13:00', [mom, dad, ava, ben]);
  event('Piano lesson', addDays(monday, -7), '17:00', '17:30', [ava], { freq: 'weekly' });
  event('Soccer', addDays(monday, -2), '09:00', '10:30', [ben], { location: 'Field 2', freq: 'weekly' });
  event('Book club', addDays(now, 8), '19:30', '21:00', [mom]);
  event('Camping weekend', addDays(now, 10), null, null, [mom, dad, ava, ben], { endDate: addDays(now, 12) });
  event('Dad’s birthday', addDays(now, 16), null, null, [dad], { freq: 'yearly' });

  // ---- Chores, stars, rewards, quest ----
  const chore = (title: string, emoji: string, points: number, freq: string, who: number[]) => {
    const id = run('INSERT INTO chores(title,emoji,points,freq) VALUES(?,?,?,?)', title, emoji, points, freq);
    for (const m of who) run('INSERT INTO chore_members(chore_id,member_id) VALUES(?,?)', id, m);
    return { id, title, points, freq };
  };
  const bed = chore('Make your bed', '🛏️', 1, 'daily', [ava, ben]);
  const cat = chore('Feed the cat', '🐱', 2, 'daily', [ava]);
  const read = chore('Read for 20 minutes', '📚', 3, 'daily', [ava, ben]);
  const table = chore('Set the table', '🍽️', 2, 'daily', [ben]);
  chore('Tidy your room', '🧸', 5, 'weekly', [ava, ben]);
  run('UPDATE chores SET due_on=? WHERE id=?', now, chore('Help wash the car', '🧽', 4, 'once', [ben]).id);
  run('INSERT INTO quests(title,emoji,target,created_at) VALUES(?,?,?,?)', 'Pizza and a movie out', '🍕', 80, at(6, '08:00'));
  for (let d = 6; d >= 0; d--) {
    for (const [who, list] of [[ava, d ? [bed, cat, read] : [bed, cat]], [ben, d ? [bed, read, table] : [bed]]] as const) {
      for (const c of list) {
        const id = run('INSERT INTO completions(chore_id,member_id,period,day) VALUES(?,?,?,?)', c.id, who, addDays(now, -d), addDays(now, -d));
        run(`INSERT INTO ledger(member_id,delta,kind,note,ref_id,actor_id,created_at) VALUES(?,?,'chore',?,?,?,?)`, who, c.points, c.title, id, who, at(d, '07:40'));
      }
    }
  }
  const bonus = (who: number, n: number, note: string) => run(`INSERT INTO ledger(member_id,delta,kind,note,actor_id,created_at) VALUES(?,?,'bonus',?,?,?)`, who, n, note, mom, at(12, '18:00'));
  bonus(ava, 14, 'Helped carry the groceries');
  bonus(ben, 20, 'Fixed the garden gate with Dad');
  const reward = (title: string, emoji: string, cost: number) => run('INSERT INTO rewards(title,emoji,cost) VALUES(?,?,?)', title, emoji, cost);
  const ice = reward('Ice cream trip', '🍦', 20);
  reward('Pick the movie', '🎬', 25);
  reward('Baking with Dad', '🧁', 30);
  reward('Trampoline park', '🛝', 120);
  const asked = run('INSERT INTO redemptions(reward_id,member_id,title,emoji,cost) VALUES(?,?,?,?,?)', ice, ava, 'Ice cream trip', '🍦', 20);
  run(`INSERT INTO ledger(member_id,delta,kind,note,ref_id,actor_id,created_at) VALUES(?,-20,'reward','Ice cream trip',?,?,?)`, ava, asked, ava, at(0, '13:30'));

  // ---- Lists and the board ----
  const list = (title: string, emoji: string, position: number, items: string[]) => {
    const id = run('INSERT INTO lists(title,emoji,position) VALUES(?,?,?)', title, emoji, position);
    items.forEach((text, i) => run('INSERT INTO list_items(list_id,text,added_by) VALUES(?,?,?)', id, text, [mom, dad, ben][i % 3]));
  };
  list('Groceries', '🛒', 0, ['Avocados', 'Tortillas', 'Oat milk', 'Cat food', 'Strawberries']);
  list('Camping', '🏕️', 1, ['Tent pegs', 'Marshmallows', 'Headlamps', 'Rain jackets']);
  const say = (who: number, body: string, when: string, pinned = 0) => run('INSERT INTO messages(author_id,body,pinned,created_at) VALUES(?,?,?,?)', who, body, pinned, when);
  const react = (message: number, who: number, emoji: string) => run('INSERT INTO reactions(message_id,member_id,emoji) VALUES(?,?,?)', message, who, emoji);
  say(mom, 'Grandma arrives on the 10:40 train. Let’s make a welcome sign!', at(1, '19:05'), 1);
  const sign = say(ava, 'I can draw the sign!! With a cat on it', at(1, '19:12'));
  react(sign, mom, '❤️'); react(sign, dad, '❤️'); react(sign, ben, '😂');
  const robot = say(ben, 'Our robot finally turns left 🤖', at(1, '20:01'));
  react(robot, dad, '🎉'); react(robot, mom, '🎉');
  say(dad, '@Ben amazing! Show me tonight?', at(1, '20:04'));
  const taco = say(mom, 'Taco night tonight. Who is on guacamole?', at(0, '11:30'));
  react(taco, ben, '👍');

  // ---- Inbox: what the local AI drafted from school emails ----
  const email = (subject: string, sender: string, drafts: object[]) => {
    const id = run(`INSERT INTO emails(message_id,subject,sender,received_at,status) VALUES(?,?,?,?,'processed')`, newToken(8), subject, sender, `${now}T09:00:00.000Z`);
    for (const d of drafts) run('INSERT INTO suggestions(email_id,data) VALUES(?,?)', id, JSON.stringify({ endDate: null, allDay: false, startTime: null, endTime: null, location: '', notes: '', memberIds: [], ...d }));
  };
  email('3A: museum trip', 'Ms. Rivers <rivers@school.example.com>', [
    { title: 'Museum field trip', date: addDays(now, 7), startTime: '08:45', endTime: '14:30', location: 'Science museum', notes: 'Pack a lunch and wear the class T-shirt.', memberIds: [ava], audience: 'ours', group: '3A' }]);
  email('This week at school', 'School office <office@school.example.com>', [
    { title: 'Book fair', date: addDays(now, 6), allDay: true, location: 'Library', audience: 'school', group: 'All students' },
    { title: '8th grade graduation photos', date: addDays(now, 5), startTime: '13:00', audience: 'other', group: '8th grade' },
    { title: 'Chess club', date: addDays(now, 5), startTime: '15:15', audience: 'other', group: 'Chess club' }]);
});

await import('./main.ts');
console.log(`
  Demo family: http://localhost:${process.env.PORT}
  Sign in as "Mom" or "Dad" with the password ${PASSWORD}. After that, Ava and Ben can sign in with the PIN ${PIN}.
  Temporary data in ${dir}; press Ctrl+C to stop.
`);
