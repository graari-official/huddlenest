// Voice typing. The browser records a short clip (16 kHz mono WAV) and we ask the local model
// (Ollama, gemma4 E2B/E4B hear audio) to write it down. Audio never leaves the house and is never stored:
// it is held in memory for the one request and the text goes back into the person's text box to check.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { requireAuth } from './auth.ts';
import { run } from './db.ts';
import { type Env, emit, fail } from './http.ts';
import { aiConfig } from './llm.ts';

// 30 s is the model's audio limit: 30 s × 16 000 samples × 2 bytes ≈ 960 KB, plus a little slack.
const MAX_BYTES = 1_100_000;
const PER_MINUTE = 20;
/** What the parents' log shows as the question for something a child dictated. */
export const VOICE_NOTE = '(voice typing)';

const busy = new Set<number>();
const recent = new Map<number, number[]>();

export const voice = new Hono<Env>();
voice.use('*', requireAuth);

voice.post('/voice/transcribe',
  bodyLimit({ maxSize: MAX_BYTES, onError: (c) => c.json({ error: 'That recording is too long. Keep it under 30 seconds.' }, 413) }),
  async (c) => {
    const me = c.get('member');
    const now = Date.now();
    const times = (recent.get(me.id) ?? []).filter((t) => now - t < 60_000);
    if (times.length >= PER_MINUTE) fail(429, 'Lots of voice typing just now. Wait a minute and try again.');
    if (busy.has(me.id)) fail(429, 'Still writing down the last one.');

    const wav = new Uint8Array(await c.req.arrayBuffer());
    const tag = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4));
    if (wav.length < 1000 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') fail(400, 'That recording did not come through. Try again.');

    const { baseUrl, model } = aiConfig();
    if (!model) fail(503, 'Voice typing needs the local AI. A parent can set it up in Settings.');

    times.push(now);
    recent.set(me.id, times);
    busy.add(me.id);
    try {
      const form = new FormData();
      form.set('model', model);
      form.set('file', new Blob([wav], { type: 'audio/wav' }), 'voice.wav');
      let r: Response;
      try {
        // Generous: the first request after the model was unloaded has to load it again.
        r = await fetch(`${baseUrl}/audio/transcriptions`, { method: 'POST', body: form, signal: AbortSignal.timeout(90_000) });
      } catch {
        return fail(503, 'The local AI is not answering, so voice typing is off for now. Typing still works.');
      }
      if (!r.ok) {
        console.error('voice: AI server answered', r.status, (await r.text().catch(() => '')).slice(0, 300));
        return fail(503, 'The local AI could not write that down. Try again, or type it.');
      }
      const j = (await r.json().catch(() => ({}))) as { text?: unknown };
      const text = typeof j.text === 'string' ? j.text.replace(/\s+/g, ' ').trim().slice(0, 1000) : '';
      // The model wrote this text for a child, so parents can read it like any other answer (the audio is not kept).
      if (me.role === 'kid' && text) {
        run('INSERT INTO assistant_log(member_id,question,answer) VALUES(?,?,?)', me.id, VOICE_NOTE, text);
        emit('assistant');
      }
      return c.json({ text });
    } finally {
      busy.delete(me.id);
    }
  });
