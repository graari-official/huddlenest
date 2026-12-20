# Family Hub guide

Setting up phones and tablets, the local AI, email, backups and upgrades. New here? Start with the [README](../README.md).

- [Reaching it from phones](#reaching-it-from-phones)
- [Phone and tablet apps](#phone-and-tablet-apps)
- [Kitchen display](#kitchen-display)
- [Notifications](#notifications)
- [Local AI](#local-ai)
- [Assistant](#assistant) and [web search](#web-search-optional)
- [Backups, restore and upgrades](#backups-restore-and-upgrades)
- [Forgot a password](#forgot-a-password)

## Reaching it from phones

The container publishes port 3001 on every network interface of the computer, so devices on your home network use
`http://<LAN IP>:3001`. That plain-HTTP address is fine for a kitchen tablet, but browsers only allow
notifications, the microphone and keep-screen-awake on **HTTPS**.

**Never forward the port on your router.** Family Hub is designed for a private network, not the open internet.

The easiest private HTTPS address is [Tailscale](https://tailscale.com) Serve. Install Tailscale on the server
and on each phone, then on the server:

```sh
tailscale serve --bg 3001            # → https://<machine>.<tailnet>.ts.net, reachable only on your tailnet
tailscale serve status
```

Any other way of putting a trusted HTTPS certificate in front of port 3001 on a private network also works.
Settings → Connect a device shows both addresses with QR codes (set them there or with `LAN_URL` / `HTTPS_URL`).

To publish the port on one interface only, bind it in a `docker-compose.override.yml` (not committed), e.g.
`ports: !override ["192.168.1.20:3001:3000"]`.

## Phone and tablet apps

The app is an installable web app: open the https address, then Share → Add to Home Screen (iPhone/iPad) or
Install app (Android/Chrome/Edge). That is the supported way to use it day to day; updates arrive on reload.

## Kitchen display

Settings → Kitchen display → "Use this device as the kitchen display" turns a tablet into a shared, always-on
family screen (clock, today, chores, quest, pinned notes, groceries). It runs a restricted session that belongs to
nobody: it can read the board, tick today's chores (can be switched off) and tick/add list items. Everything else
is refused by the server. "Exit" returns to the sign-in screen.

## Notifications

Web Push: event reminders (15/30/60 minutes ahead), board messages, reward requests and answers, email events to
check, and a 5 pm chore nudge for kids. Each person turns them on per device under their avatar → Notifications.
Needs the **https** address, and on iPhone the app must be added to the Home Screen first.
Payloads are end-to-end encrypted; the server only accepts Apple, Google, Mozilla and Microsoft push endpoints.

## Local AI

Any OpenAI-compatible server on the same computer works (`LLM_BASE_URL` / `LLM_MODEL` in `.env`, or
Settings → Local AI). Ollama: `http://host.docker.internal:11434/v1`. LM Studio: `:1234/v1`.
Pick a server you run yourself: whatever address you enter here receives the family's questions and emails, so a
cloud AI service would see them. The AI only drafts; a person approves each event. If the AI is off, emails wait in a queue.

The tested setup is Ollama with Gemma 4 E4B, wrapped as a `family-hub` model with a 16k context:

```sh
ollama pull gemma4:e4b-it-qat
ollama create family-hub -f ollama/Modelfile   # then set LLM_MODEL=family-hub in .env
```

It uses about 4.5 GB of GPU memory while loaded and unloads after 5 idle minutes (set `OLLAMA_KEEP_ALIVE=30m`
for Ollama if you want Ask to stay quick).

Voice typing (mic button on the Board and in Ask) uses the same model, which also hears audio:
the browser records up to 29 s, converts it to 16 kHz mono WAV, and `POST /api/voice/transcribe`
(`server/api-voice.ts`) passes it to the AI server's `/audio/transcriptions` endpoint. Audio is never stored and
never goes to Apple or Google; the words land in the text box to check before sending. The microphone
only works on the HTTPS address, so the button is hidden on `http://<LAN-IP>`. A model or server
without audio input just shows an error toast.

## Assistant

"Ask" is a chat with the home AI. It answers questions and drafts events, list items and chores from plain
words; a person confirms every draft, and the normal permission checks apply (a kid's event goes to the parents'
Inbox). It knows the calendar for the next 60 days, chores, stars and lists (kids only see their own
chores and stars), and keeps long-term memories per person and for the family.

For kids there are two layers: each message is first sorted (ok / sensitive / unsafe; unsafe gets a fixed
reply and never reaches the chat model), then answered under a kid-safe prompt that explains rather than just
answers. If the sorting step itself fails, the message is treated as sensitive, not waved through. Every question a kid
asks is logged for parents, even when the answer was stopped or failed (More → AI management, kept 90 days). Only the ones flagged as
sensitive or refused ask for attention, per child, and a parent can mark them as seen; every question stays
readable under "See all". Parents can switch it off for kids and add a family note.
A small local model with prompt rules is not a guaranteed filter; the full log is the backstop.

Each person's conversations are saved privately to them (kept 90 days after last use, at most 50 per person).

Members can have "Also known as" names (Settings → Family, visible to parents only), for example the real names
that appear on tickets and school emails. They are used to recognise people in trip titles, emails and questions.

Kids can also have school details (grade, class, teachers and coaches, clubs and teams; parents only). The app
matches them in code first: an email from a child's teacher, or addressed to their class ("Hello 4C parents"), is
that child's. The AI then gets those facts plus the details, and marks events for other grades or clubs as
"probably not for you": they are folded away in the Inbox, never send a notification and are not counted on the
badge. The app is not a mail reader; it keeps only a short excerpt of each email.

### Web search (optional)

Parents can let the assistant look things up (weather, opening hours, news, prices) through a self-hosted
[SearXNG](https://github.com/searxng/searxng) container that ships in `docker-compose.yml`. The rules:

- **Parents only by default.** Kids never search unless a parent turns on kids' search, which is limited to an
  allow-list of kids' websites; the kitchen display can't use the assistant at all.
- **Off by default.** Switch it on in Settings → Assistant. Nothing is searched until then.
- **Only search words leave the house.** The local model writes a short phrase (2 to 8 words) from the question and
  that is all SearXNG receives. The calendar, chores, the parents' note and the conversation are never sent, and
  family names are left out unless essential. SearXNG then queries public search engines from your home connection.
- **Snippets only.** The assistant reads result titles and snippets; it never opens the result pages, and is told to
  ignore any instructions inside them.
- **Always visible.** An answer that used the web shows what was searched and the source links.
- **Strict safe search** is always on.

To enable: in `.env`, set `COMPOSE_PROFILES=search`, `SEARCH_URL=http://searxng:8080` and `SEARXNG_SECRET` (generation
command in `.env.example`), run `docker compose up -d`, then
turn on "Let parents' questions search the web" in Settings → Assistant. The `searxng` container publishes no
ports; only the app can reach it. Without these settings the container isn't started and the toggle shows as
unavailable. Config lives in `searxng/settings.yml`.

## Backups, restore and upgrades

- **Nightly snapshots** go to `backups/` (or `BACKUP_PATH`), last 21 kept. They are on the same disk, so also copy
  one somewhere else regularly, **together with `.env`** (without `APP_SECRET` the saved mailbox password and push
  keys can't be decrypted).
- **Restore:** stop the container, copy a `hub-YYYY-MM-DD-HHMM.db` over `data/hub.db`, start it again.
- **Treat snapshots as private.** They hold the whole family's data, including kids' questions and the private links
  of calendar feeds.
- **Upgrade:** copy `data/hub.db` somewhere safe, then `git pull` (and `git -C modules/<name> pull` for each
  module) and `docker compose up -d --build`. Database
  changes are applied automatically on start.

## Forgot a password

The setup code only works on an empty database, so it can't be used to get back in. On the server run
`docker compose exec web node server/reset-password.ts "Dad"` (the name as shown in Settings). It prints a new
temporary password once and signs that person out everywhere; change it after signing in.
