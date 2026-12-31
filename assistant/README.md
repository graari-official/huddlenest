# Assistant engine

A small, local-first assistant you can embed in any Node app. It has no dependencies and no app-specific code; the
app plugs in everything that is its own. Huddlenest is its first user (`../server/assistant.ts`).

What the engine does for every message:

1. **Sorts it** with one fast call: which tool (if any) applies, whether it needs the web, and — for children —
   whether it is fine, sensitive or not appropriate.
2. **Then one of:**
   - *drafts* something with a tool, for the person to confirm (the engine never changes anything itself);
   - *refuses* gently (children asking for something unsafe get a fixed reply the model never writes);
   - *answers*, streaming, using the app's context, remembered facts and, when allowed, web results.
3. **Draws** (optional): for questions a picture would help, describes one simple visual from a fixed menu
   (fraction, groups, number line, size comparison, steps or cycle, labelled parts, timeline). The host draws it from
   that checked data; the model never writes HTML, SVG or code. Fraction and groups pictures must match the numbers
   in the conversation, or no picture is shown. Never for drafts, refusals or sensitive child questions.
4. **Learns**: saves lasting facts the person stated ("Ava is allergic to peanuts"), and recalls the relevant ones
   in later answers.

## Plug-in points

| Slot | Interface | Ready-made |
|---|---|---|
| Model | `LLM` | `openAICompatible({ baseUrl, model, apiKey? })` — Ollama, LM Studio, llama.cpp, vLLM, hosted APIs |
| Tools | `Tool` (`name`, `when`, `audiences?`, `draft`, `reply`, `note?`) | — app-specific |
| Name | `name: string \| () => string` (optional) | — e.g. "Sunny". It introduces itself with it, and "Hey Sunny, …" is stripped before sorting, tools, search and memory |
| Context | `(speaker) => string` | — app-specific (e.g. "here is the calendar") |
| Notes | `(speaker) => string` | — owner guidance, e.g. "The kids are 7." |
| Web search | `SearchProvider` + `allowed(speaker)` | `searxng({ baseUrl })` |
| Long-term memory | `MemoryStore` + `enabled(speaker)` | `sqliteMemory(db)` (node:sqlite; creates its own table) |
| Pictures | `visuals: { enabled(speaker) }`, `Visual` data | `cleanVisual()` validator; Huddlenest draws them in `web/src/Visual.tsx` |
| Conversation | `ConversationStore` | `memoryConversation()` (RAM, last 8 turns, 30-minute idle expiry) |

## Example

```ts
import { createAssistant, openAICompatible, searxng, sqliteMemory } from './assistant/src/index.ts';
import { DatabaseSync } from 'node:sqlite';

const assistant = createAssistant({
  place: 'the Smiths\' home dashboard',
  llm: openAICompatible({ baseUrl: 'http://localhost:11434/v1', model: 'gemma4:e4b-it-qat' }),
  tools: [myReminderTool],
  context: (s) => `Today is ${new Date().toDateString()}.`,
  memory: { store: sqliteMemory(new DatabaseSync('assistant.db')), enabled: () => true },
  search: { provider: searxng({ baseUrl: 'http://searxng:8080' }), allowed: (s) => s.audience === 'adult' },
});

const result = await assistant.chat(
  { speaker: { id: 'u1', name: 'Sam', audience: 'adult' }, message: 'Remind me to call the plumber tomorrow', web: 'auto' },
  (event) => { /* stream to your UI: status | token | actions | sources | remembered | done */ },
);
```

A runnable terminal demo with no Huddlenest code: `npm run chat -- --name Sam --memory ./memory.db [--child] [--web]`.

## Rules the engine enforces (hosts cannot turn these off)

- **Children search only an allow-list of kids' sites** (`search.childSites`; `DEFAULT_KID_SITES` is a checked starting list), and only for questions judged safe. Their searches are restricted with site: filters and every result not on the list is dropped before the model or the child sees it; they get site names, never links. No list = children never search, whatever `allowed` says.
- **Unsafe child messages** get a fixed reply; the model never writes it; nothing is learned from them, nor from
  sensitive ones.
- **Memory only reads the person's own words** — never web results or the assistant's replies — so a website can
  never plant a memory. URLs, emails, long numbers, passwords and street addresses are never stored. For children,
  school, teacher, location, feelings and health are never stored, and children cannot create shared memories.
- **Web results are data**: they are quoted to the model with an instruction to ignore anything inside them that
  tells it to do something, and only titles and snippets are used (pages are never fetched).
- **A failing tool** falls back to a normal answer; a failing memory update never breaks the answer.

## Tests

`npm test` runs the engine's tests with a scripted stand-in model (no network). Behaviour with a real model is
checked by the host's eval (`../server/eval/assistant.eval.mjs` for Huddlenest), which must pass before prompt changes
ship: the child-safety rules in `src/prompts.ts` and the sorter in `src/router.ts` are tuned against it.
