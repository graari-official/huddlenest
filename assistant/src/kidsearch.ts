// Web search for children: ONLY sites written for children, from a parent-controlled allow-list.
// The engine enforces it: a child's search is always run through restrictToKidSites, and anything not on the
// list is dropped before the model or the child sees it. An empty list means children cannot search at all.
import type { SearchProvider, WebResult } from './types.ts';

/** Checked 2026-11-21 against a SearXNG instance: these return kid-level pages for typical questions. */
export const DEFAULT_KID_SITES = [
  'kids.britannica.com',
  'kids.nationalgeographic.com',
  'natgeokids.com',
  'spaceplace.nasa.gov',
  'kids.kiddle.co',
  'ducksters.com',
  'wonderopolis.org',
];

const ENTRY = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(\/[a-z0-9._~\/-]*)?$/;

/** Cleans a list of sites ("https://www.Example.com/kids/" → "example.com/kids"). Throws on anything that is not a plain domain[/path]. */
export function normaliseSites(list: string[], max = 20): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const s = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
    if (!s) continue;
    if (!ENTRY.test(s) || s.includes('..')) throw new Error(`"${raw.trim()}" is not a website address like kids.britannica.com`);
    if (!out.includes(s)) out.push(s);
  }
  if (out.length > max) throw new Error(`At most ${max} sites`);
  return out;
}

/** True when the URL is on one of the sites: same host or a subdomain of it, and under its path when one is given. */
export function onAllowList(url: string, sites: string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.toLowerCase();
  return sites.some((entry) => {
    const [domain, ...rest] = entry.split('/');
    const prefix = rest.length ? `/${rest.join('/')}` : '';
    const hostOk = host === domain || host.endsWith(`.${domain}`);
    return hostOk && (!prefix || path === prefix || path.startsWith(`${prefix}/`));
  });
}

/** Asks the search engine for these sites only ("site:" filters, understood by the big engines). */
export const kidQuery = (query: string, sites: string[]) => `${query} (${sites.map((s) => `site:${s}`).join(' OR ')})`;

/** Wraps a provider so it can only ever return allow-listed results. */
export function restrictToKidSites(provider: SearchProvider, sites: string[]): SearchProvider {
  return {
    async search(query: string): Promise<WebResult[]> {
      if (!sites.length) return [];
      const kept = (await provider.search(kidQuery(query, sites))).filter((r) => onAllowList(r.url, sites));
      if (kept.length) return kept;
      // Some engines ignore "site:" or are rate-limited; one plain retry, still keeping only allow-listed results.
      return (await provider.search(`${query} for kids`)).filter((r) => onAllowList(r.url, sites));
    },
  };
}

export const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
