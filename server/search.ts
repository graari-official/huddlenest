// Family Hub's web search: the engine's SearXNG client pointed at the family-planner-searxng container.
// Only a short search phrase leaves the house; result pages are never fetched. Callers gate on role (parents only).
import { searxng, type SearchProvider, type WebResult } from '../assistant/src/index.ts';
import { getMeta } from './db.ts';

export type { WebResult };

/** Test hook: replace `fetch` to stub the network. */
export const transport = {
  fetch: (url: string, signal: AbortSignal): Promise<Response> => fetch(url, { signal, headers: { accept: 'application/json' } }),
};

const baseUrl = () => (process.env.SEARCH_URL ?? '').trim().replace(/\/+$/, '');
export const searchConfigured = () => baseUrl() !== '';
export const searchEnabled = (): boolean => getMeta('assistant.web') === '1' && searchConfigured();

export async function webSearch(query: string): Promise<WebResult[]> {
  if (!searchConfigured()) return [];
  return searxng({ baseUrl: baseUrl(), fetchFn: (u, s) => transport.fetch(u, s) }).search(query);
}
export const searchProvider: SearchProvider = { search: webSearch };
