# Modules

Optional add-ons that plug into Huddlenest as if they were built in: their own pages, API, database tables,
calendar items and assistant knowledge. Each module is its own git repository, cloned into a folder here.
This folder is otherwise git-ignored, so modules never end up in Huddlenest's repo.

## Install, update, remove

```sh
git clone <module repo URL> modules/<name>    # install
git -C modules/<name> pull                     # update
docker compose up -d --build                   # rebuild after either
```

To remove a module, delete its folder and rebuild. Its tables and data stay in `data/hub.db`, unused, and come back
if it is reinstalled. Back up `data/hub.db` before installing or updating a module: it may add tables.

## Writing one

```
modules/<name>/
  server/index.ts   export default defineModule({...})   (from ../../../server/sdk.ts)
  web/index.tsx     export default { ... } as WebModule  (from ../../../web/src/sdk.ts)
  test/*.test.ts    run by Huddlenest's `npm test`
```

Both parts are optional. A module imports Huddlenest **only** through the two `sdk.ts` files, plus `hono` and `zod`
on the server and `react`, `@tanstack/react-query` and `lucide-react` on the web, which resolve to Huddlenest's
own copies. It has no `package.json` dependencies of its own.

**Server** (`server/sdk.ts`, loaded by `server/modules.ts`):

| Field | What it does |
|---|---|
| `id` | Stable id. Its migrations are tracked in `meta` as `module.<id>.version`. Never change it. |
| `migrations` | SQL strings, each applied once, in order, after Huddlenest's own. Append only. |
| `routes` | A Hono app mounted under `/api`. Use `requireAuth` / `requireParent`; check every write by role. |
| `kioskMay` | Extra `METHOD /api/path` patterns the kitchen display may call (it is refused everything else). |
| `assistantSees`, `assistantFacts` | How the assistant's instructions name your data, and a block of context, limited to what the person asking may see. Kids must never get parents-only fields. |

Call `emit('<topic>')` after a write so open screens refresh.

**Web** (`web/src/sdk.ts`, found by `web/src/modules.ts` at build time):

| Field | What it does |
|---|---|
| `planPages` | Pages listed under Plan next to Calendar (`#/<id>`); `parentsOnly` hides them from kids. |
| `playPages` | Things to do rather than plan, such as games (`#/<id>`, optional `sub` line): kids' fourth tab in place of Calendar (which Today links to), and a row in parents' More. With more than one, from this module or others, both open a Games page to choose from (see below). |
| `calendar` | `useSpans()`, a hook returning multi-day items drawn on the calendar in each person's colour, and the `Detail` sheet that opens when one is tapped. |
| `topics` | Live-update topics → React Query keys to refresh. |

**Several games.** Give each game its own entry in `playPages`, in one module or across several. Huddlenest builds the
chooser and the way back to it, so a module needs no picker of its own:

```tsx
playPages: [
  { id: 'gems', label: 'Gems', sub: 'Swap gems to make rows of three', icon: Gem, component: Gems },
  { id: 'memory', label: 'Memory', sub: 'Find the matching pairs', icon: Brain, component: Memory },
],
```

`id` is the game's address and must be unique across modules (`all-games` is taken by the chooser). `parentsOnly: true`
leaves a game out of kids' Games page. Anyone with just one game goes straight to it.

The rules in Huddlenest's `CLAUDE.md` apply to modules too: permission-checked writes, no outside network calls,
no CDN assets, and no family's real details in a module that might be shared.
