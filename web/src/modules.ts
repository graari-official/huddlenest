// Optional modules, found at build time: every modules/<name>/web/index.tsx that default-exports a WebModule.
// With none, Family Hub simply has no extra pages or calendar items.
import type { WebModule } from './sdk';

const found = import.meta.glob<WebModule>('../../modules/*/web/index.tsx', { eager: true, import: 'default' });
export const webModules: WebModule[] = Object.keys(found).sort().map((k) => found[k]);

export const planPages = webModules.flatMap((m) => m.planPages ?? []);
export const playPages = webModules.flatMap((m) => m.playPages ?? []);
export const calendarSources = webModules.flatMap((m) => (m.calendar ? [m.calendar] : []));
export const moduleTopics: Record<string, string[]> = Object.assign({}, ...webModules.map((m) => m.topics ?? {}));
