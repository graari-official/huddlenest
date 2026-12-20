// A terminal chat that uses the engine on its own — no Family Hub code — to show how another app would embed it.
// Run from assistant/:  npm run chat -- --name Sam [--child] [--memory ./memory.db] [--web]
// Environment: LLM_BASE_URL (default Ollama), LLM_MODEL (default "family-hub"), SEARCH_URL (a SearXNG instance, for --web).
import { DatabaseSync } from 'node:sqlite';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createAssistant, openAICompatible, searxng, sqliteMemory, type Tool } from '../src/index.ts';

const arg = (flag: string) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (flag: string) => process.argv.includes(flag);

// A tiny example tool: it only drafts reminders; this example "confirms" by printing them.
const reminderTool: Tool<{ text: string }> = {
  name: 'reminder',
  when: 'they ask to be reminded to do something at some time ("remind me to..."). Asking you to remember a fact about them ("remember that I...") is NOT this.',
  async draft({ message, llm }) {
    const r = (await llm.json('Turn the request into one short reminder sentence. Reply as JSON: {"text": "..."}.', message, {
      type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } },
    })) as { text?: string };
    return r?.text ? [{ text: r.text.slice(0, 200) }] : [];
  },
  reply: (d) => `Draft reminder: "${d[0].text}". (A real app would ask you to confirm it.)`,
};

const memoryPath = arg('--memory');
const assistant = createAssistant({
  place: 'a command-line demo',
  llm: openAICompatible({ baseUrl: process.env.LLM_BASE_URL ?? 'http://127.0.0.1:11434/v1', model: process.env.LLM_MODEL ?? 'family-hub' }),
  tools: [reminderTool],
  memory: memoryPath ? { store: sqliteMemory(new DatabaseSync(memoryPath)), enabled: () => true } : undefined,
  search: has('--web') && process.env.SEARCH_URL ? { provider: searxng({ baseUrl: process.env.SEARCH_URL }), allowed: () => true } : undefined,
});
const speaker = { id: arg('--name') ?? 'me', name: arg('--name') ?? 'Me', audience: has('--child') ? 'child' as const : 'adult' as const };

// One-shot mode for scripts/tests: --say "question"
const say = arg('--say');
const rl = say ? null : readline.createInterface({ input: stdin, output: stdout });
console.log(`Chatting as ${speaker.name} (${speaker.audience})${memoryPath ? `, memory in ${memoryPath}` : ''}${has('--web') ? ', web on' : ''}. Empty line to quit.\n`);
for (;;) {
  const message = say ?? (await rl!.question('> ')).trim();
  if (!message) break;
  await assistant.chat({ speaker, message, web: has('--web') ? 'auto' : 'off' }, (e) => {
    if (e.type === 'token') stdout.write(e.t);
    else if (e.type === 'sources') console.log(`[searched: "${e.query}" — ${e.results.length} results]`);
    else if (e.type === 'actions') console.log(`\n[${e.tool} drafts: ${JSON.stringify(e.drafts)}]`);
    else if (e.type === 'remembered') for (const m of e.saved) console.log(`\n[saved to memory: ${m.text}]`);
    else if (e.type === 'done') console.log(e.flag ? `\n[flag: ${e.flag}]\n` : '\n');
  });
  if (say) break;
}
rl?.close();
