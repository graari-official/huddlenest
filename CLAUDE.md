# Huddlenest

Self-hosted family planner, **open source (public repo)**. See README.md for layout and running it, docs/guide.md for the manual, docs/architecture.md for how the parts fit together, SECURITY.md for the security model.

- **Public repo, private family.** Never write a real person's name, a home IP address, a hostname or tailnet
  name, an email address, a local path (`C:\...`, `/Users/...`) or anything else about the family running this
  copy into code, comments, tests, docs or commit messages. Examples use made-up people (Mom, Dad, Sam, Jen, Ava,
  Ben), `example.com` and `192.168.1.20`. A family's own details belong in its database, `.env` or
  `docker-compose.override.yml`, never in the repo. The pre-commit hook (`scripts/check-private.mjs`, enable with
  `git config core.hooksPath .githooks`) enforces this; never bypass it with `--no-verify`.

- Modules: optional add-ons in `modules/<name>/`, each its own git repo (git-ignored here), e.g. trip-manager
  (trips, bookings, wallet). They use only `server/sdk.ts` and `web/src/sdk.ts`; the loaders are `server/modules.ts`
  and `web/src/modules.ts`. Keep those two sdk files backwards compatible, and keep Huddlenest working with no modules
  installed (`MODULES_DIR=/nonexistent node --test "server/test/*.test.ts"`; build with the folder empty). See `modules/README.md`.
- Server: `server/*.ts`, Node 24 runs TypeScript directly (erasable syntax only; import with `.ts`). No build step.
  SQLite through `node:sqlite` (`server/db.ts`, schema + migrations array). Add a migration; never edit an applied one.
- Web: `web/` React + Vite + Tailwind 4. `npm --prefix web run build` type-checks and builds.
- Demo: `npm run demo` (`server/demo.ts`) runs the app with a made-up family in a temporary database. README screenshots (`docs/images/`) come from it: never take them from a real family's app.
- Tests: `npm test` (on Node 22 add `--experimental-strip-types`). Keep permission and ledger tests passing. `npm run smoke` (after the web build, also in CI) starts the demo and calls the app and main API routes; add new read routes to `scripts/smoke.mjs`.
- Deploy: `docker compose up -d --build` in this folder. Data in `data/hub.db`; back it up before schema changes.
- Releases: families install tagged releases, not `main`. Follow docs/releasing.md; add a line under Unreleased in
  `CHANGELOG.md` for anything a family would notice. `scripts/check-release.mjs` (in CI) keeps the version numbers the same.
- Rules that must hold: every write is permission-checked on the server by role; stars only change through
  the ledger; no external network calls from the app except the configured IMAP host, the local AI, the family's own
  Immich server (`server/immich.ts`: read-only, only the address a parent typed) and
  (parents only, opt-in) the SearXNG container at `SEARCH_URL` (`server/search.ts`: search words only, never fetch result pages);
  no CDN assets (CSP is `self` only).
- Navigation lives in `web/src/Nav.tsx`. Rule: the first three tabs (Today, Board, Ask) are the same for everyone (Ask shows the assistant's name when the family gave it one); the last two are per role (kids: Calendar, Stars — with a games module installed, its game replaces Calendar (with several games, a Games chooser at `#/all-games` does), which kids reach from Today's "Coming up"; parents: Plan = Calendar + module pages such as Travel, More = Stars, Lists, AI management, Set up a device, Settings). The top bar holds only the Inbox (parents) and the avatar. Addresses a person cannot use resolve to Today.
- Look: two themes (light "warm coral", dark "Graari gold", matching graari.com) as tokens in `web/src/index.css`, contrast-checked to WCAG AA. Every emoji the app itself shows goes through `<Emoji>` (`web/src/Emoji.tsx`), which uses self-hosted Microsoft Fluent Emoji SVGs in `web/public/emoji` (MIT; add more with `node scripts/fetch-emoji.mjs`). Emoji people type stay native. No emoji inside toast/label strings. Ask uses a lightbulb icon, not sparkles. The logo is the thin-line double-outlined house from graari.com with a gold outlined star, on near-black: `docs/images/logo.svg`, and `web/public/icon-line.svg` with thicker lines for small sizes. Keep both the same as the website.
- Assistant: the engine is `assistant/` (app-independent, no deps; see its README). Huddlenest wiring is `server/assistant.ts` (tools, calendar context, memory store) and `server/api-assistant.ts` (HTTP/SSE, permissions, kids log). Before shipping any prompt/router change run BOTH `npm test` in `assistant/` and `node --experimental-strip-types --no-warnings server/eval/assistant.eval.mjs` (real model; must be all-pass). Edit regexes with the Edit tool or String.raw; template-string scripts have stripped backslashes here before.
- Kids web search: off by default (meta assistant.web_kids); allow-list in meta assistant.kid_sites (default in assistant/src/kidsearch.ts). Free engines rate-limit after bursts (DDG CAPTCHA, Google/Brave "too many requests"), so searxng/settings.yml enables extra engines (bing, google, yahoo, qwant); avoid hammering real search in tests.
