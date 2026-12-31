<p align="center"><img src="docs/images/logo.svg" width="112" alt="Huddlenest logo: a thin-line house with a star"></p>
<h1 align="center">Huddlenest</h1>
<p align="center">by <a href="https://graari.com">Graari</a> · <a href="https://graari.com/huddlenest/">Website</a></p>
<p align="center"><b>Your family's life belongs at home.</b><br>A private family planner that runs on your own computer,<br>with an AI helper made for kids and answerable to parents.</p>

Huddlenest is a free, open-source family planner you run at home: a shared calendar, chores and stars, lists, a family
board, a kitchen display, and an AI helper for your children, with you in the loop. There is no account to create with
anyone, no ads, no tracking, and no company that holds your family's data.

![Three phones: a parent's day, the assistant explaining a fraction to a child with a picture, and a child's own page](docs/images/hero.png)

## Why families use it

| | |
|---|---|
| **Together** | Everyone sees the same plan, pitches in, and works toward shared goals, not each on their own app. |
| **Private** | Calendar, chats and children's data stay in one file on your computer. The AI runs there too. |
| **Safe AI for kids** | Children get a patient helper that explains things. Parents see what was asked and set the rules. |

[Try it with a made-up family](#try-it-with-a-made-up-family) · [Set it up for yours](#set-it-up-for-your-family) ([with your coding agent](#let-your-coding-agent-do-it)) · [How your data stays safe](#your-familys-data-stays-home) · [Guide](docs/guide.md) · [How it's built](docs/architecture.md)

## Being a family, together

<table>
  <tr>
    <td align="center"><img src="docs/images/calendar.png" width="250" alt="Shared calendar with a colour for each person"></td>
    <td align="center"><img src="docs/images/board.png" width="250" alt="Family board with messages, reactions and a pinned note"></td>
    <td align="center"><img src="docs/images/kid-stars.png" width="250" alt="A child's stars, the family quest and today's chores"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>One calendar</b><br>A colour for each person, who is driving, and a filter for &ldquo;just Ava&rdquo;.</td>
    <td align="center" valign="top"><b>A family board</b><br>Notes, jokes and reactions, without a group chat in someone else&rsquo;s app.</td>
    <td align="center" valign="top"><b>Chores and a family quest</b><br>Kids earn stars for rewards, and everyone&rsquo;s stars add up to something you do together.</td>
  </tr>
</table>

Any spare tablet becomes the **kitchen display**: today's plan, the week ahead, chores to tick, lists to add to and the family quest.
If you keep your photos in your own [Immich](https://immich.app) server, they can roll by there too.
It runs as a restricted screen that belongs to nobody, so a visitor can't open your inbox or settings from it.

<p align="center"><picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/kitchen.png">
  <img src="docs/images/kitchen-photos.webp" width="720" alt="Kitchen tablet showing family photos changing every few seconds, a science fact, today's and tomorrow's events, a pinned note, the shopping list and a child's chores">
</picture></p>

## A first AI for kids, with you there

Children will meet AI somewhere. Here it can be at home, with you in the loop.

<table>
  <tr>
    <td align="center"><img src="docs/images/ask-fraction.png" width="250" alt="The assistant explains three quarters with a pizza and draws it"></td>
    <td align="center"><img src="docs/images/ask-gentle.png" width="250" alt="A gentle answer to a question about a pet that died"></td>
    <td align="center"><img src="docs/images/ask-limits.png" width="250" alt="The assistant declines to help get around screen time limits"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Explains, not just answers</b><br>Simple words, everyday examples and pictures. For homework it teaches the steps.</td>
    <td align="center" valign="top"><b>Gentle with hard questions</b><br>Honest and kind, and it points back to a parent.</td>
    <td align="center" valign="top"><b>Firm where it should be</b><br>Unsafe requests get a fixed reply and never reach the chat AI.</td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/images/ai-parents.png" width="250" alt="The parents' page with a child's sensitive question flagged"></td>
    <td valign="top">

**Parents stay in charge**

- **You can see every question** your kids ask, kept for 90 days. The sensitive ones and the ones it refused are
  flagged for you. Kids are told that you can see them.
- **You decide:** turn the helper off for kids, add notes for it (&ldquo;Ava is 8&rdquo;), and see or delete what it remembers.
- **No open internet.** Kids' web search is off. If you turn it on, it only uses a list of children's sites that you
  control, and it shows no links to click.
- **It never acts by itself.** It drafts an event or a chore; a person confirms it. What a child asks to add goes to a
  parent first.
- **Nothing a child types goes to an AI company.** The model runs on your own computer.

**An honest limit:** a small local AI with good rules is not a perfect filter. It can be wrong, and it can miss
something. That is why the full log exists, and why it doesn't replace talking together.

</td>
  </tr>
</table>

The screenshots show real answers from the local model this project is tested with, given to a made-up family.

## Your family's data stays home

- **One file, on your computer.** Everything lives in a single database that you can copy, back up or delete.
- **No outside parts.** No analytics, ads, web fonts or tracking; the app loads everything from your own server, and
  the browser is told to refuse anything else.
- **Private network only.** Use it on your home Wi-Fi and, when you're out, over a private network such as Tailscale. It
  is not meant to be put on the open internet.
- **Each person sees what they should.** The server checks every request by role. Kids use a PIN, and only on devices a
  parent has signed in on.

The connections that can leave your house are all optional, and off until you set them up:

| If you turn on | What goes out |
|---|---|
| Email import | A read-only connection to your own mailbox, for one folder you choose. The local AI reads the emails. |
| Notifications | Encrypted messages through Apple, Google, Mozilla or Microsoft, who can't read them. |
| Web search for parents | A short search phrase, through a search container you run. Never your calendar or chat. |
| Web search for kids | The same, limited to your list of children's sites. |

Details are in [SECURITY.md](SECURITY.md), which also explains how to report a problem.

## Less typing for parents

<table>
  <tr>
    <td><img src="docs/images/parent-today.png" width="250" alt="A parent's day: events, a reward to approve and emails to check"></td>
    <td><img src="docs/images/inbox.png" width="250" alt="Events found in school emails, waiting for a parent"></td>
    <td valign="top">

**Your day at a glance.** What's on, who is driving, and what needs your OK.

**Plain words work.** Type &ldquo;Dentist Friday 3pm&rdquo; and check the draft.

**School emails become events.** The local AI finds the dates in school and club emails. Tell it each child's class and
clubs, and events for other grades are folded away. Nothing goes on the calendar until you tap Add.

**Also:** repeating events, a feed for your phone's own calendar app, lists, reminders, voice typing, light and dark
themes.

</td>
  </tr>
</table>

## Try it with a made-up family

With [Node.js](https://nodejs.org) 24 or newer:

```sh
git clone --branch v1.1.0 https://github.com/graari-official/huddlenest huddlenest
cd huddlenest
npm install && npm --prefix web install && npm run build:web
npm run demo
```

Open <http://localhost:3100> and sign in as `Mom` with the password `demo-family` (after that, the kids' PIN is
`1234`). The demo uses a throwaway database and only your own computer can open it.

To try the assistant too, set up the [local AI](docs/guide.md#local-ai) and start the demo with
`LLM_BASE_URL=http://localhost:11434/v1` and `LLM_MODEL=huddlenest` in its environment.

## Set it up for your family

### Let your coding agent do it

If you use an agent such as Claude Code, Codex or Cursor on the computer that will run Huddlenest, paste this. Read each
command before you approve it.

```text
Set up Huddlenest on this computer for my family. The code is at https://github.com/graari-official/huddlenest

Read README.md, docs/guide.md and .env.example first and follow them. Explain each step in plain words; I may not be technical.

1. Check that Git and Docker are installed and Docker is running, and that port 3001 is free. If something is missing, tell
   me what to install and wait for me.
2. Clone the latest release (its version tag, not the main branch) into a folder that is not synced by OneDrive, Dropbox or
   iCloud. If the folder already exists, stop and ask.
3. Create the data and backups folders, and copy .env.example to .env. Generate APP_SECRET and SEARXNG_SECRET without showing
   them to me. Set TZ_NAME to my time zone and LAN_URL to this computer's home network address. On Linux, set PUID and PGID.
4. Start it with "docker compose up -d --build" and check that http://localhost:3001 opens.
5. Tell me the address to open, and where to find the setup code. I will create the parent account and all passwords myself.
6. Then ask if I want the optional local AI. If yes, check this computer's graphics card, memory and free disk space, tell me
   honestly how well it will run, and follow "Local AI" in docs/guide.md. The model is a download of about 6 GB.
7. If I chose the local AI, ask if I also want web search, so it can answer questions about today's news, weather or
   prices. Tell me that a short search phrase then leaves my house. If yes, follow "Web search" in docs/guide.md and tell
   me which switch to turn on. Leave the separate kids' search off and tell me it exists.
8. Finish with a short summary: what you installed, where my data and backups are, and how to stop, start and update it.

Rules: never open or forward a port on my router or put this on the public internet. Never delete or overwrite an existing
.env, data or backups folder. Don't use a cloud AI service for it. Ask me before you install software, use administrator
rights, or change firewall or system settings.
```

### Or do it yourself

You need a computer that stays on at home (Linux, macOS or Windows) with **Docker** and about 0.5 GB of free memory, or
1 GB with web search. The planner works without any AI. The assistant, quick-add and email import also need
[Ollama](https://ollama.com), a free program that runs the AI on your own computer, ideally with a graphics card that has
5 GB of free memory. Never used it? The [guide](docs/guide.md#local-ai) goes through it step by step.

```sh
git clone --branch v1.1.0 https://github.com/graari-official/huddlenest huddlenest
cd huddlenest
mkdir -p data backups         # create these yourself, so the app is allowed to write to them on Linux
cp .env.example .env          # then edit .env: set APP_SECRET, or it will not start (the file explains each setting)
docker compose up -d --build
docker compose logs --tail 30 # the first run prints the setup code
```

This installs a [release](https://github.com/graari-official/huddlenest/releases), a version that stays put until you choose
to [update](docs/guide.md#upgrade). Git's note about a "detached HEAD" is expected.

On Linux, if the log says `unable to open database file`, the app can't write to your folders: run `id -u` and `id -g`, put
the two numbers in `.env` as `PUID` and `PGID`, and run `docker compose up -d` again.

1. Open `http://<this computer's address>:3001`, enter the **setup code** and create the first parent account.
2. Add everyone else in Settings → Family.
3. Put it on your phones and the kitchen tablet: [Reaching it from phones](docs/guide.md#reaching-it-from-phones).
4. Turn on the assistant (optional, about 6 GB to download): [Local AI, step by step](docs/guide.md#local-ai).
5. Add web search (optional, recommended with the assistant). A local model doesn't know today's news, weather or prices.
   Huddlenest includes [SearXNG](https://github.com/searxng/searxng), a free search tool that runs on your computer and
   needs no account: [Web search](docs/guide.md#web-search-optional).
6. Copy a backup somewhere else now and then: [Backups](docs/guide.md#backups-restore-and-upgrades).

**Never forward the port on your router.** Keep `data/` and `.env` out of cloud-synced folders such as OneDrive,
Dropbox or iCloud: syncing a live database can damage it.

## Add-on modules

Modules add features without forking Huddlenest: a module is a separate git repository cloned into
`modules/<name>`, and after a rebuild it appears in the app as if it were built in. It can add pages (under Plan),
items on the calendar, its own API and database tables, and facts the assistant knows about. Without modules,
Huddlenest works on its own.

```sh
git clone <module repo URL> modules/<name>
docker compose up -d --build
```

Back up `data/hub.db` before installing or updating one. How to write a module: [modules/README.md](modules/README.md).

## For developers

[How Huddlenest is built](docs/architecture.md) has a diagram of the parts, who can do what, what is stored and every
setting. In short:

| Path | What |
|---|---|
| `server/` | API (Hono on Node 24, run directly from TypeScript). SQLite through `node:sqlite`. |
| `web/` | The app (React, Vite, Tailwind), served by the API as static files. |
| `assistant/` | The assistant engine: no dependencies, reusable in other apps ([README](assistant/README.md)). |
| `modules/` | Optional modules, each cloned from its own repo ([README](modules/README.md)). |
| `docs/` | The [guide](docs/guide.md), [how it's built](docs/architecture.md), [how to release](docs/releasing.md) and the screenshots. |

```sh
npm install; npm --prefix web install
npm test                              # API + rules, in-memory database (Node 24)
npm test --prefix assistant           # assistant engine
npm run build:web; npm run smoke      # start the demo family, call the app and API
npm run dev                           # API on :3000
npm --prefix web run dev              # app on :5173, proxies /api
git config core.hooksPath .githooks   # once: the privacy check below runs before each commit
```

Prompt or routing changes to the assistant must also pass the evaluation against a real model:
`node --experimental-strip-types --no-warnings server/eval/assistant.eval.mjs`.

**Keep your family out of the code.** Use made-up names (Mom, Dad, Sam, Jen, Ava, Ben), `example.com` and
`192.168.1.20` in examples and tests. The pre-commit hook (`scripts/check-private.mjs`) blocks `.env`, database
and backup files, and, if you keep a list of your own real names, addresses and hostnames in
`../private/denylist.txt` (outside the repo, one per line) or at `$HUDDLENEST_DENYLIST`, any commit containing them.

## License

[MIT](LICENSE). Bundled emoji are Microsoft Fluent Emoji (MIT); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
