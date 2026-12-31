# How Huddlenest is built

A map of the parts, for people who want to read the code, review it or change it. To set Huddlenest up, start with
the [README](../README.md) and the [guide](guide.md); for the security rules, see [SECURITY.md](../SECURITY.md).

## The parts

```mermaid
flowchart LR
  subgraph devices["Phones, tablets, kitchen display"]
    web["Web app<br/>React, installed from the browser"]
  end

  subgraph home["The computer at home"]
    subgraph docker["Docker"]
      api["Huddlenest server<br/>Node 24 + Hono, port 3000 (published as 3001)"]
      searx["SearXNG<br/>optional, no published port"]
    end
    db[("data/hub.db<br/>one SQLite file")]
    backups[("backups/<br/>nightly copies")]
    ollama["Ollama<br/>optional local AI, port 11434"]
    immich["Immich<br/>optional, the family's own photo server"]
  end

  subgraph outside["Outside the house (each optional, off by default)"]
    imap["Your mailbox<br/>IMAP over TLS, read-only"]
    push["Apple / Google / Mozilla / Microsoft<br/>push services"]
    engines["Public search engines"]
  end

  web -- "HTTP on home Wi-Fi, or private HTTPS (Tailscale)" --> api
  api --> db
  api --> backups
  api -- "questions, emails, voice clips" --> ollama
  api -- "pictures for the kitchen display, read-only" --> immich
  api -- "a short search phrase" --> searx
  searx --> engines
  api -- "fetch one folder" --> imap
  api -- "encrypted notifications" --> push
```

Everything a family owns is in `data/hub.db`. The server is the only thing that reads or writes it. Without the
optional parts (local AI, search, email, notifications) nothing leaves the computer at all.

| Part | What it is | Where |
|---|---|---|
| Server | One Node 24 process. Runs TypeScript directly, with no build step. Serves the API under `/api`, the calendar feed under `/ics`, and the built web app as static files. | `server/` |
| Database | SQLite through Node's built-in `node:sqlite`. The schema is an append-only list of migrations. | `server/db.ts` |
| Web app | React 19, Vite, Tailwind 4. An installable web app; its service worker only shows notifications and caches nothing. | `web/` |
| Assistant engine | The sorting, drafting, answering and memory logic. No dependencies and nothing specific to Huddlenest. | `assistant/` |
| Local AI | Any OpenAI-compatible server on the home computer. Tested with Ollama and one Gemma model (`ollama/Modelfile`). | outside the repo |
| Search | A pinned SearXNG container that only the server can reach. Started only with `COMPOSE_PROFILES=search`. | `docker-compose.yml`, `searxng/` |
| Modules | Optional add-ons, each its own git repository cloned into `modules/<name>`, loaded at start-up. | `modules/README.md` |

## The server, file by file

| File | What it holds |
|---|---|
| `main.ts` | Start-up: time zone, the `APP_SECRET` check, the first-run setup code, background jobs, then listening. |
| `app.ts` | Security headers, the home-address check, the CSRF header check, the request size limit, mounting every API, static files. |
| `auth.ts` | Device pairing, sessions, the kitchen display's allow-list, sign-in lockouts, the setup code. |
| `secrets.ts` | scrypt hashing for passwords and PINs; AES-256-GCM for the mailbox password, the Immich key and push keys. |
| `api-core.ts` | Setup, sign-in, members, settings, devices, the live-update stream, calendar feed links. |
| `api-calendar.ts`, `recur.ts`, `ics.ts` | Events, repeats, and the read-only feed for phone calendar apps. |
| `api-stars.ts` | Chores, the stars ledger, rewards and the family quest. |
| `api-misc.ts` | Lists, the family board, the parents' Inbox, mail and AI settings, quick-add. |
| `api-assistant.ts`, `assistant.ts`, `chats.ts` | The Ask page: what the assistant may see, its three drafting tools, saved chats, the parents' log of kids' questions. |
| `llm.ts`, `school.ts`, `names.ts` | Talking to the local AI; reading events out of emails; matching people and classes. |
| `mail.ts` | Fetching one mailbox folder into a queue and handing each email to the local AI. |
| `push.ts`, `api-push.ts` | Web Push subscriptions, preferences and reminders. |
| `api-voice.ts` | Voice typing: a short clip goes to the local AI and comes back as text. |
| `immich.ts`, `api-photos.ts` | The Immich connector (albums, random photos, one preview), and the kitchen display's rolling photos built on it. |
| `search.ts` | The one place the server calls SearXNG. |
| `jobs.ts` | Nightly backup, expired-session clean-up, mail sync every 15 minutes, reminders every minute. |
| `modules.ts`, `sdk.ts` | Loading modules, and the only things a module may import. |
| `demo.ts`, `reset-password.ts` | The made-up demo family; password recovery from the server's own terminal. |

## Who can do what

There are three roles. The server checks the role on every request; the web app only hides what a person cannot use.

| Role | Signs in with | Can |
|---|---|---|
| Parent | A password (8 characters or more) | Everything: calendar, chores, rewards, members, settings, the Inbox, the kids' log. |
| Kid | A 4 to 8 digit PIN, only on a paired device | See the calendar and board, tick their own chores for today, ask for rewards, use lists, use the assistant if parents allow it. |
| Kitchen display | Started by anyone in the family on that device | A fixed list of requests: read today's plan, tick today's chores, tick and add list items, show the photos picked for it. Everything else is refused. |

How a request is checked, in order (`app.ts`, then `auth.ts`):

1. **Address.** The `Host` must be a home address: an IP address, a name without a dot, a home-network or tailnet
   name, or one set in Settings or `ALLOWED_HOSTS`.
2. **CSRF.** Anything other than a read must carry the `x-huddlenest: 1` header, which another website cannot send.
3. **Size.** 256 KB at most (voice clips have their own limit).
4. **Session.** A random token in an HttpOnly, SameSite=Strict cookie; only its hash is stored. Sessions last 30
   days from last use.
5. **Role.** `requireAuth` for every signed-in route, `requireParent` for parents' ones, plus checks inside
   handlers ("only your own chores").

**Pairing.** A browser becomes a paired device the first time a parent signs in on it. Only paired devices show the
family picker or accept a PIN, so a stranger on the Wi-Fi sees no names. Parents can remove a device in Settings.

**Lockouts.** Five wrong guesses lock that person (on paired devices) or that typed name (elsewhere) with a
growing delay, up to 15 minutes. A second, looser limit counts wrong guesses per network address. Counts are kept
in memory and forgotten after a quiet half hour.

## What is stored

All in `data/hub.db`; the tables are created in `server/db.ts`.

| Area | Tables |
|---|---|
| People and sign-in | `members`, `devices`, `sessions` |
| Calendar | `events`, `event_members`, `event_skips` |
| Chores and stars | `chores`, `chore_members`, `completions`, `ledger` (append-only), `rewards`, `redemptions`, `quests` |
| Lists and board | `lists`, `list_items`, `messages`, `reactions`, `board_seen` |
| Email import | `emails` (a short excerpt once handled), `suggestions` (drafts waiting for a parent) |
| Assistant | `assistant_chats`, `assistant_messages`, `assistant_log` (kids' questions, 90 days), the engine's memory table |
| Notifications | `push_subs`, `push_prefs`, `push_sent` |
| Settings | `meta` (key and value) |

The file itself is not encrypted. Three things inside it are, with a key derived from `APP_SECRET`: the mailbox
password, the Immich API key and the private key for notifications. Passwords and PINs are stored only as scrypt hashes; session,
device and feed tokens are random, and sessions and devices are stored only as hashes.

## How the assistant answers

```mermaid
flowchart TD
  q["A message from Ask"] --> sort["Sort it (one fast call):<br/>which tool, web or not, and for kids: ok / sensitive / unsafe"]
  sort -- "unsafe, from a kid" --> fixed["Fixed reply; the chat model never sees it"]
  sort -- "add something" --> draft["A tool drafts an event, list items or a chore"]
  draft --> confirm["A person confirms it through the normal API<br/>(a kid's event goes to the parents' Inbox)"]
  sort -- "a question" --> web{"Web allowed<br/>and needed?"}
  web -- "yes" --> phrase["The model writes a 2 to 8 word phrase;<br/>only that goes to SearXNG"]
  phrase --> answer
  web -- "no" --> answer["Answer from the calendar, chores, lists,<br/>memories and any search snippets"]
  fixed --> log
  confirm --> log
  answer --> log["Kids only: question and answer saved<br/>to the parents' log"]
```

The assistant never changes anything itself, and text from emails and web results is passed to the model as data.
Kids' search, when a parent turns it on, drops every result that is not on the parents' list of sites.

## Settings in the environment

`.env.example` explains the ones most families set. The full list:

| Variable | Default | What it does |
|---|---|---|
| `APP_SECRET` | none; required in Docker | 32 characters or more. Protects the saved mailbox password, Immich key and push keys. |
| `TZ_NAME` | `America/New_York` | The family's time zone until one is chosen in Settings. |
| `LAN_URL`, `HTTPS_URL` | empty | The addresses shown under Set up a device. Their names are also accepted by the address check. |
| `ALLOWED_HOSTS` | empty | Extra names the server answers to, comma-separated, for a private domain of your own. |
| `LLM_BASE_URL`, `LLM_MODEL` | Ollama on the host, no model | The local AI. Can also be set in the app. |
| `SEARCH_URL`, `COMPOSE_PROFILES`, `SEARXNG_SECRET` | off | The optional search container. |
| `VAPID_SUBJECT` | a placeholder | The contact that push services are shown. |
| `BACKUP_PATH`, `PUID`, `PGID` | `./backups`, `1000`, `1000` | Docker only: where snapshots go, and who owns the folders on Linux. |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | Where the server listens inside the container. |
| `DATA_DIR`, `DB_PATH`, `BACKUP_DIR`, `WEB_ROOT`, `MODULES_DIR` | folders next to the code | Where things live. Docker sets these; change them only for development and tests. |
| `DEMO_PORT` | `3100` | The port `npm run demo` uses. |

## Where to start reading

- A new API route: copy a small one in `server/api-misc.ts`, and add a test to `server/test/core.test.ts` showing a
  kid and the kitchen display are refused where they should be.
- A database change: add a migration to the list in `server/db.ts`; never edit one that has shipped.
- Anything a family would notice: add a line under Unreleased in [CHANGELOG.md](../CHANGELOG.md). [How releases
  work](releasing.md).
- A change to what the assistant says or how it sorts: `assistant/src/prompts.ts` and `assistant/src/router.ts`, then
  run both the unit tests and the evaluation against a real model (see the README).
- A new feature that not every family wants: write it as a [module](../modules/README.md).
