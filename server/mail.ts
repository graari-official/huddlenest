// Email import. Step 1 fetches new mail into a local queue; step 2 asks the local AI for events.
// An email only leaves the queue when the AI has actually answered, so an offline AI never loses mail.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { all, get, getMeta, run, setMeta } from './db.ts';
import { emit } from './http.ts';
import { extractFromEmail } from './llm.ts';
import { decrypt } from './secrets.ts';
import { notify, parentIds } from './push.ts';
import { emailText, MAX_EMAIL_CHARS } from './school.ts';

const MAX_ATTEMPTS = 6;
const MAX_BODY = 24_000;
const WINDOW_DAYS = 45;
const MAX_MAIL_BYTES = 10 * 1024 * 1024; // bigger emails are skipped without being downloaded
const MAX_PDF_BYTES = 5 * 1024 * 1024;

export function mailConfig() {
  return {
    enabled: getMeta('mail.enabled') === '1',
    host: getMeta('mail.host') || 'imap.gmail.com',
    port: Number(getMeta('mail.port') || 993),
    user: getMeta('mail.user') || '',
    folder: getMeta('mail.folder') || '',
    hasPassword: !!getMeta('mail.pass'),
  };
}
function client(password?: string) {
  const cfg = mailConfig();
  const pass = password ?? (getMeta('mail.pass') ? decrypt(getMeta('mail.pass')!) : '');
  if (!cfg.user || !pass) throw new Error('The mailbox is not set up yet');
  // TLS with certificate verification (the library default) — never disabled.
  return new ImapFlow({ host: cfg.host, port: cfg.port, secure: true, auth: { user: cfg.user, pass }, logger: false });
}

export async function listFolders(password?: string): Promise<string[]> {
  const imap = client(password);
  await imap.connect();
  try {
    return (await imap.list()).map((f) => f.path).filter((p) => !p.startsWith('[Gmail]')).sort();
  } finally {
    await imap.logout().catch(() => {});
  }
}

async function pdfText(buf: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true });
    return String(text).slice(0, 8000);
  } catch {
    return '';
  }
}

/** Reads one downloaded email. Only text and attachments are used, so the parser skips the work for showing it as a page. */
export const parseMail = (source: Buffer) =>
  simpleParser(source, { maxHtmlLengthToParse: MAX_EMAIL_CHARS, skipImageLinks: true, skipTextToHtml: true });

export async function bodyOf(mail: Awaited<ReturnType<typeof simpleParser>>): Promise<string> {
  // When the parser gives up on the HTML part, mail.text holds only the other parts, such as a mailing list's footer.
  let text = emailText(mail.textConversionError && mail.html ? '' : mail.text, mail.html);
  for (const a of (mail.attachments || []).filter((a) => a.contentType === 'application/pdf' && a.content.length <= MAX_PDF_BYTES).slice(0, 4)) {
    const t = await pdfText(a.content);
    if (t) text += `\n\n[Attachment: ${a.filename ?? 'PDF'}]\n${t}`;
  }
  return text.slice(0, MAX_BODY);
}

// A damaged Date header can arrive as plain text or an invalid date; such an email counts as received now.
export function receivedAt(date: Date | string | undefined): string {
  const d = new Date(date || Date.now());
  return (Number.isNaN(d.getTime()) ? new Date() : d).toISOString();
}

async function fetchNew(): Promise<number> {
  const cfg = mailConfig();
  if (!cfg.folder) throw new Error('Choose which mail label to read');
  const imap = client();
  await imap.connect();
  let added = 0;
  try {
    const lock = await imap.getMailboxLock(cfg.folder, { readOnly: true });
    try {
      const since = new Date(Date.now() - WINDOW_DAYS * 86400_000);
      const uids = (await imap.search({ since }, { uid: true })) || [];
      const fresh: number[] = [];
      for await (const msg of imap.fetch(uids, { envelope: true, uid: true, size: true }, { uid: true })) {
        if ((msg.size ?? 0) > MAX_MAIL_BYTES) continue;
        const mid = msg.envelope?.messageId || `uid-${cfg.folder}-${msg.uid}`;
        if (!get('SELECT 1 FROM emails WHERE message_id=?', mid)) fresh.push(msg.uid);
      }
      for (const uid of fresh.slice(-60)) {
        const msg = await imap.fetchOne(String(uid), { source: true, envelope: true }, { uid: true });
        if (!msg || !msg.source || msg.source.length > MAX_MAIL_BYTES) continue;
        try {
          const mail = await parseMail(msg.source);
          run(
            'INSERT OR IGNORE INTO emails(message_id,subject,sender,received_at,body) VALUES(?,?,?,?,?)',
            mail.messageId || msg.envelope?.messageId || `uid-${cfg.folder}-${uid}`,
            (mail.subject || '(no subject)').slice(0, 300), (mail.from?.text || '').slice(0, 200),
            receivedAt(mail.date), await bodyOf(mail));
          added++;
        } catch (err: any) {
          // One email that cannot be read must not stop the rest, or be fetched again every time: note it and move on.
          run(
            `INSERT OR IGNORE INTO emails(message_id,subject,sender,received_at,body,status,attempts,error) VALUES(?,?,?,?,'','failed',?,?)`,
            msg.envelope?.messageId || `uid-${cfg.folder}-${uid}`, (msg.envelope?.subject || '(no subject)').slice(0, 300),
            (msg.envelope?.from?.[0]?.address || '').slice(0, 200), receivedAt(msg.envelope?.date),
            MAX_ATTEMPTS, `This email could not be read: ${String(err?.message ?? err).slice(0, 200)}`);
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await imap.logout().catch(() => {});
  }
  return added;
}

async function processQueue() {
  // forUs: new events not marked "probably not for you".
  const res = { processed: 0, failed: 0, suggestions: 0, forUs: 0 };
  const queue = all<any>(
    `SELECT * FROM emails WHERE status='pending' OR (status='failed' AND attempts < ?) ORDER BY received_at LIMIT 30`, MAX_ATTEMPTS);
  for (const e of queue) {
    try {
      const read = await extractFromEmail(e.subject, e.sender, e.body, e.received_at);
      if (!e.summary_only) { // summary_only: an already handled email read again; never draft its events twice
        for (const d of read.drafts) {
          // Also skip what a parent already dismissed, so a repeated reminder email doesn't bring it back.
          const dup = get('SELECT 1 FROM events WHERE date=? AND lower(title)=lower(?)', d.date, d.title)
            || get(`SELECT 1 FROM suggestions WHERE status IN ('pending','dismissed') AND json_extract(data,'$.date')=? AND lower(json_extract(data,'$.title'))=lower(?)`, d.date, d.title);
          if (dup) continue;
          run('INSERT INTO suggestions(email_id,data) VALUES(?,?)', e.id, JSON.stringify(d));
          res.suggestions++;
          if (d.audience !== 'other') res.forUs++;
        }
      }
      // The app is not a mail reader: keep only a short excerpt once the email is handled.
      run(`UPDATE emails SET status='processed', error=NULL, processed_at=datetime('now'), audience=?, for_ids=?, summary_only=0, body=substr(body,1,1500) WHERE id=?`,
        read.audience, read.forIds.join(','), e.id);
      res.processed++;
    } catch (err: any) {
      run(`UPDATE emails SET status='failed', attempts=attempts+1, error=? WHERE id=?`, String(err?.message ?? err).slice(0, 300), e.id);
      res.failed++;
      if (/answering|fetch failed|ECONNREFUSED|No AI model/i.test(String(err?.message ?? err))) {
        // The AI is down: stop here and don't burn retries on the rest of the queue.
        run(`UPDATE emails SET attempts=attempts-1 WHERE id=?`, e.id);
        break;
      }
    }
  }
  return res;
}

let running: Promise<unknown> | null = null;
export async function syncMail(): Promise<{ added: number; processed: number; failed: number; suggestions: number; forUs: number; error?: string }> {
  if (running) await running.catch(() => {});
  const job = (async () => {
    let added = 0;
    let error: string | undefined;
    try {
      added = await fetchNew();
    } catch (e: any) {
      error = e?.authenticationFailed ? 'The mailbox refused the password' : String(e?.message ?? e).slice(0, 200);
    }
    const res = await processQueue();
    setMeta('mail.last_run', new Date().toISOString());
    setMeta('mail.last_error', error ?? null);
    emit('inbox');
    // Only what is for this family pings a phone; "probably not for you" just waits in the Inbox.
    if (res.forUs > 0) {
      void notify(parentIds(), 'inbox', { title: `${res.forUs} new event${res.forUs > 1 ? 's' : ''} from email`, body: 'Tap to check and add them to the calendar.', url: '/#/inbox', tag: 'inbox' });
    }
    return { added, ...res, error };
  })();
  running = job;
  try {
    return await job;
  } finally {
    running = null;
  }
}
