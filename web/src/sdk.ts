// What an optional module's web part (modules/<name>/web/index.tsx) may use from Huddlenest, and the shape it
// exports. Modules import Huddlenest only from here; react, react-dom, @tanstack/react-query and lucide-react
// resolve to Huddlenest's own copies (see vite.config.ts and tsconfig.json). Never import ./modules here.
import type { ComponentType } from 'react';

export * from './lib';
export * from './ui';
export { peopleColors, stripes } from './shared';

export type Icon = ComponentType<{ size?: number; strokeWidth?: number; className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

/** A page of its own, listed under Plan next to Calendar (parents' Plan tab; the desktop side menu). */
export interface ModulePage {
  /** The address: #/<id>. Must not clash with Huddlenest's own pages (`all-games` is the game chooser). */
  id: string;
  label: string;
  /** One line under the label where a Play page is listed, e.g. "Swap gems to make rows of three". */
  sub?: string;
  icon: Icon;
  /** Parents only (kids and the kitchen display never reach it). */
  parentsOnly?: boolean;
  component: ComponentType;
}

/** Something that spans one or more days on the calendar (a trip, say), drawn as a bar in each person's colour. */
export interface CalendarSpan {
  key: string;
  /** Read out by screen readers, e.g. "Trip". */
  kind: string;
  title: string;
  /** The short text on the bar in the month grid. */
  chip: string;
  startDate: string;
  endDate: string;
  /** Who it involves; none = the whole family. */
  memberIds: number[];
  icon: Icon;
  /** The line under the title on a given day, e.g. "Day 2 of 5 · Lisbon · Mom away". */
  summary: (date: string) => string;
  /** Anything the module's Detail needs. */
  data?: unknown;
}

export interface WebModule {
  id: string;
  /** Live-update topics the server emits → React Query keys to refresh, e.g. { trips: ['trips'] }. */
  topics?: Record<string, string[]>;
  planPages?: ModulePage[];
  /**
   * Things to do rather than plan (games), one entry each. They take kids' fourth tab (in place of Calendar, which
   * Today links to) and a row in parents' More. Someone with one game goes straight to it; with several, counting
   * every module's, they choose on a Games page, listed by module folder name, then in this order.
   */
  playPages?: ModulePage[];
  calendar?: {
    /** A React hook: everything to draw (the calendar filters by date range and person). */
    useSpans: () => CalendarSpan[];
    /** Opened when someone taps one of this module's spans. */
    Detail: ComponentType<{ span: CalendarSpan; onClose: () => void }>;
  };
}
