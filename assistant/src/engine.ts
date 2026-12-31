// The assistant engine: sort the message, then draft with a tool, refuse (children), or answer (optionally with
// web results and remembered facts), then learn anything worth remembering. Hosts plug everything app-specific in.
import { learn, pickMemories } from './memory.ts';
import { withoutName } from './name.ts';
import { BLOCKED_REPLY, adultRules, childRules, kidWebBlock, looksDeclined, memoryBlock, webBlock } from './prompts.ts';
import { normaliseSites, restrictToKidSites, siteOf } from './kidsearch.ts';
import { type RouterHints, route, transcript } from './router.ts';
import { writeSearchQuery } from './search.ts';
import { isOffline } from './llm.ts';
import { mightWantVisual, planVisual } from './visuals.ts';
import { memoryConversation } from './stores.ts';
import type {
  AssistantEvent, Awaitable, ChatResult, ConversationStore, Flag, LLM, Memory, MemoryStore, Safety, SearchProvider, Speaker, Tool, WebMode, WebResult,
} from './types.ts';

export interface AssistantOptions {
  /** Where the assistant lives, e.g. "the Robinsons' private family planner app". A function if it can change. */
  place: string | (() => string);
  /** What the assistant is called, e.g. "Sunny". Empty or left out = no name. A function if it can change. */
  name?: string | (() => string);
  llm: LLM;
  tools?: Tool[];
  /** App facts and capabilities for this speaker (calendar, what the tools can do...). Appended to the prompt. */
  context?: (s: Speaker) => Awaitable<string>;
  /** Guidance from the owners, already worded for the prompt, e.g. "Notes from the parents: the kids are 7." */
  notes?: (s: Speaker) => Awaitable<string>;
  router?: RouterHints;
  /**
   * Web search. Children can search ONLY when `childSites` returns a non-empty allow-list: their searches are
   * restricted to those sites and anything else is dropped. No list = children never search, whatever `allowed` says.
   */
  search?: { provider: SearchProvider; allowed: (s: Speaker) => Awaitable<boolean>; childSites?: () => Awaitable<string[]> };
  /** Long-term memory. */
  memory?: { store: MemoryStore; enabled: (s: Speaker) => Awaitable<boolean>; maxPerPerson?: number; maxInPrompt?: number };
  conversation?: ConversationStore;
  /** Picture cards drawn by the host from checked data (see visuals.ts). */
  visuals?: { enabled: (s: Speaker) => Awaitable<boolean> };
}

export interface ChatRequest { speaker: Speaker; message: string; web?: WebMode; signal?: AbortSignal }

/**
 * The one rule for web search: plain questions only, either asked for or judged necessary; adults always, children
 * only for questions judged safe AND only when a kids' allow-list exists (pass `child`; without it children never search).
 */
export const mayUseWeb = (s: Pick<Speaker, 'audience'>, intent: string, routedWeb: boolean, mode: WebMode = 'auto', child?: { safety: Safety; sites: number }) =>
  intent === 'chat' && mode !== 'off' && (mode === 'on' || routedWeb)
  && (s.audience === 'adult' || (!!child && child.safety === 'ok' && child.sites > 0));

export function createAssistant(o: AssistantOptions) {
  const tools = o.tools ?? [];
  const conv = o.conversation ?? memoryConversation();
  const place = () => (typeof o.place === 'function' ? o.place() : o.place);
  const name = () => ((typeof o.name === 'function' ? o.name() : o.name) ?? '').trim();
  const toolFor = (s: Speaker, name: string) => tools.find((t) => t.name === name && (!t.audiences || t.audiences.includes(s.audience)));

  async function systemPrompt(s: Speaker, opt: { safety?: Safety; web?: { query: string; results: WebResult[] }; memories?: Memory[] } = {}) {
    const notes = ((await o.notes?.(s)) ?? '').trim();
    const ctx = ((await o.context?.(s)) ?? '').trim();
    const parts = [
      s.audience === 'child' ? childRules(s, place(), opt.safety ?? 'ok', !!opt.web, name()) : adultRules(s, place(), name()),
      notes,
      memoryBlock(opt.memories ?? [], s),
      ctx,
      opt.web ? (s.audience === 'adult' ? webBlock(opt.web) : kidWebBlock(opt.web)) : '',
    ];
    return parts.filter(Boolean).join('\n\n');
  }

  async function chat(req: ChatRequest, emit: (e: AssistantEvent) => Awaitable<void> = () => {}): Promise<ChatResult> {
    const { speaker: s, signal } = req;
    const message = withoutName(req.message, name()); // what they want, without "Hey Sunny,"
    const child = s.audience === 'child';
    await emit({ type: 'status', state: 'thinking' });
    const turns = conv.get(s.id);
    let { intent, safety, web } = await route(o.llm, s, message, turns, tools, place(), o.router);
    if (!child) safety = 'ok';
    await emit({ type: 'sorted', safety });

    let answer = '';
    let remembered = '';
    let flag: Flag = null;
    let drafts: unknown[] = [];
    let searched = false;
    let answered = false; // a real answer from the model (not a draft or a refusal)

    if (child && safety === 'unsafe') {
      flag = 'blocked';
      answer = BLOCKED_REPLY;
      await emit({ type: 'token', t: answer });
    } else {
      if (safety === 'sensitive') flag = 'sensitive';
      const tool = intent !== 'chat' ? toolFor(s, intent) : undefined;
      if (!tool) intent = 'chat';
      let toolFailed = false;
      if (tool && safety === 'ok') {
        await emit({ type: 'status', state: 'drafting' });
        try {
          drafts = await tool.draft({ message, turns, speaker: s, llm: o.llm, transcript });
        } catch (e) {
          if (isOffline(e)) throw e;
          console.error(`Tool "${tool.name}" failed, answering instead:`, String((e as any)?.message ?? e).slice(0, 200));
          drafts = []; // a broken draft never breaks the conversation: fall back to a normal answer
          toolFailed = true;
        }
      }
      if (tool && !drafts.length) intent = 'chat'; // nothing to draft: it is a normal question after all
      if (tool && drafts.length) {
        answer = tool.reply(drafts, s);
        remembered = `${answer}${tool.note ? ` ${tool.note(drafts)}` : ''}`;
        await emit({ type: 'token', t: answer });
        await emit({ type: 'actions', tool: tool.name, drafts });
      } else {
        const memOn = !!o.memory && (await o.memory.enabled(s));
        const memories = memOn ? pickMemories(await o.memory!.store.forSpeaker(s.id), message, o.memory!.maxInPrompt ?? 12) : [];
        let found: { query: string; results: WebResult[] } | undefined;
        const kidSites = child && o.search?.childSites ? normaliseSites(await o.search.childSites()) : [];
        // A message sorted as a request to add something is never a web question, even with the web switch on.
        if (!tool && o.search && mayUseWeb(s, intent, web, req.web, child ? { safety, sites: kidSites.length } : undefined) && (await o.search.allowed(s))) {
          await emit({ type: 'status', state: 'searching' });
          const query = await writeSearchQuery(o.llm, message, turns);
          if (query) { // no phrase from the model: answer without the web rather than send the message itself out
            const provider = child ? restrictToKidSites(o.search.provider, kidSites) : o.search.provider;
            found = { query, results: await provider.search(query) };
            searched = true;
            // Children see where facts came from, but get no links to click away to.
            await emit({ type: 'sources', query, results: found.results.map(({ title, url }) => (child ? { title, url: '', site: siteOf(url) } : { title, url, site: siteOf(url) })) });
          }
        }
        const system = (await systemPrompt(s, { safety, web: found, memories })) + (toolFailed
          ? '\n\nIf this message asks you to add, put or set up something: drafting it just failed and nothing was added or changed. Say so plainly and ask them to try again. Never say it was added.'
          : '');
        answer = await o.llm.stream(system, turns, req.message, (t) => void emit({ type: 'token', t }), signal);
        if (memories.length) await o.memory!.store.touch(memories.map((m) => m.id));
        if (child && !flag && looksDeclined(answer)) flag = 'sensitive';
        answered = !!answer.trim();
        if (!answer.trim()) {
          answer = 'Sorry, I lost my train of thought. Could you ask that again?';
          await emit({ type: 'token', t: answer });
        }
      }
    }
    conv.add(s.id, req.message, remembered || answer);

    const live = !signal?.aborted && !(child && flag); // nothing extra for refused or sensitive child questions

    // A picture, when one would help (never for drafts, refusals or sensitive questions).
    const visualTask = (async () => {
      if (!live || !answered || !o.visuals || !mightWantVisual(message, s) || !(await o.visuals.enabled(s))) return null;
      await emit({ type: 'status', state: 'drawing' });
      try {
        return await planVisual(o.llm, s, message, answer);
      } catch {
        return null; // a picture is a bonus: never break the answer over it
      }
    })();

    // Learn from the person's own words.
    const learnTask = (async () => {
      if (!o.memory || !live || !(await o.memory.enabled(s))) return null;
      try {
        const store = o.memory.store;
        const known = (await store.forSpeaker(s.id)).filter((m) => m.ownerId === s.id || !child);
        const l = await learn(o.llm, s, message, known);
        for (const id of l.forget) await store.remove(id);
        const saved = [];
        for (const m of l.save) {
          const row = await store.add(m.shared ? null : s.id, m.text, 'chat');
          saved.push({ id: row.id, text: row.text, shared: row.ownerId === null });
        }
        if (saved.length) await store.prune(s.id, o.memory.maxPerPerson ?? 150);
        return { saved, forgotten: l.forget };
      } catch (e) {
        console.error('Memory update failed:', String((e as any)?.message ?? e).slice(0, 200)); // never break the answer over memory
        return null;
      }
    })();

    const [visual, learned] = await Promise.all([visualTask, learnTask]);
    if (visual) await emit({ type: 'visual', visual });
    if (learned && (learned.saved.length || learned.forgotten.length)) await emit({ type: 'remembered', saved: learned.saved, forgotten: learned.forgotten });
    await emit({ type: 'done', flag });
    return { answer, flag, intent, safety, searched, drafts, visual };
  }

  return {
    chat,
    systemPrompt,
    route: (s: Speaker, message: string, turns: ReturnType<ConversationStore['get']> = []) => route(o.llm, s, withoutName(message, name()), turns, tools, place(), o.router),
    reset: (speakerId: string) => conv.clear(speakerId),
  };
}
export type Assistant = ReturnType<typeof createAssistant>;
