// Web search. Only a short search phrase leaves the machine; only titles and snippets come back (pages are never fetched).
import { isOffline } from './llm.ts';
import { transcript } from './router.ts';
import type { LLM, SearchProvider, Turn, WebResult } from './types.ts';

/** A SearXNG instance (self-hosted metasearch). `fetchFn` lets tests stub the network. */
export function searxng(opts: { baseUrl: string; fetchFn?: (url: string, signal: AbortSignal) => Promise<Response>; maxResults?: number; timeoutMs?: number }): SearchProvider {
  const base = opts.baseUrl.trim().replace(/\/+$/, '');
  const doFetch = opts.fetchFn ?? ((url, signal) => fetch(url, { signal, headers: { accept: 'application/json' } }));
  // eslint-disable-next-line no-control-regex
  const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  return {
    async search(query: string): Promise<WebResult[]> {
      const q = query.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!q || !base) return [];
      try {
        const res = await doFetch(`${base}/search?q=${encodeURIComponent(q)}&format=json&safesearch=2&language=en`, AbortSignal.timeout(opts.timeoutMs ?? 8000));
        if (!res.ok) throw new Error(`search server answered ${res.status}`);
        const list = ((await res.json()) as any)?.results;
        const out: WebResult[] = [];
        for (const r of Array.isArray(list) ? list : []) {
          let url = '';
          try {
            const u = new URL(typeof r?.url === 'string' ? r.url.trim() : '');
            if (/^https?:$/.test(u.protocol)) url = u.href;
          } catch { /* not a URL */ }
          const title = clean(r?.title, 150);
          if (!url || !title) continue;
          out.push({ title, url, snippet: clean(r?.content, 400) });
          if (out.length === (opts.maxResults ?? 5)) break;
        }
        return out;
      } catch (e: any) {
        console.error('Web search failed:', String(e?.message ?? e).slice(0, 200));
        return [];
      }
    },
  };
}

const QUERY_SCHEMA = { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } } };
/**
 * Turns the question into the short phrase a person would type into a search engine (the only thing that leaves).
 * Returns '' when the model gives no usable phrase: the caller then skips the search, so the person's own words
 * are never sent out in its place.
 */
export async function writeSearchQuery(llm: LLM, message: string, turns: Turn[]): Promise<string> {
  const system = `You write the web search a person would type into a search engine, based on their latest message.
Output only the search phrase as {"query": "..."}: 2 to 8 words, no punctuation, no quotes. Include the place and the date or day words from the question (for example "tomorrow" or "Sunday"). Use the earlier conversation only to fill in what a follow-up leaves out, such as the place or topic.
Leave out the names of family members and children unless the search truly needs them. Never add personal details, addresses, or anything that was not asked.`;
  const earlier = turns.length ? `Earlier in this conversation:\n${transcript(turns.slice(-2))}\n\n` : '';
  try {
    const r = (await llm.json(system, `${earlier}Latest message: ${message}`, QUERY_SCHEMA, { fast: true })) as any;
    const q = typeof r?.query === 'string' ? r.query.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    if (q) return q;
  } catch (e) {
    if (isOffline(e)) throw e;
  }
  return '';
}
