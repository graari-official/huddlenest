# Huddlenest guide

Setting up phones and tablets, the local AI, email, backups and upgrades. New here? Start with the [README](../README.md).

- [Reaching it from phones](#reaching-it-from-phones)
- [Phone and tablet apps](#phone-and-tablet-apps)
- [Kitchen display](#kitchen-display)
- [Photos from Immich](#photos-from-immich-optional)
- [Notifications](#notifications)
- [Local AI](#local-ai)
- [Assistant](#assistant) and [web search](#web-search-optional)
- [Backups, restore and upgrades](#backups-restore-and-upgrades)
- [Forgot a password](#forgot-a-password)

## Reaching it from phones

The container publishes port 3001 on every network interface of the computer, so devices on your home network use
`http://<LAN IP>:3001`. That plain-HTTP address is fine for a kitchen tablet, but browsers only allow
notifications, the microphone and keep-screen-awake on **HTTPS**.

**Never forward the port on your router.** Huddlenest is designed for a private network, not the open internet.

The easiest private HTTPS address is [Tailscale](https://tailscale.com) Serve. Install Tailscale on the server
and on each phone, then on the server:

```sh
tailscale serve --bg 3001            # → https://<machine>.<tailnet>.ts.net, reachable only on your tailnet
tailscale serve status
```

Any other way of putting a trusted HTTPS certificate in front of port 3001 on a private network also works.
More → Set up a device shows both addresses with QR codes (set them there or with `LAN_URL` / `HTTPS_URL`).

Huddlenest only answers to home addresses: an IP address, a name without a dot (`http://homeserver:3001`), names ending
in `.local`, `.lan`, `.home`, `.home.arpa`, `.internal` or `.ts.net`, and the two addresses under More → Set up a device.
If you reach it by another name of your own (say `family.example.com` on a private network) and see "Huddlenest does not
know this address", add that name to `ALLOWED_HOSTS` in `.env` and run `docker compose up -d`.

To publish the port on one interface only, bind it in a `docker-compose.override.yml` (not committed), e.g.
`ports: !override ["192.168.1.20:3001:3000"]`.

## Phone and tablet apps

The app is an installable web app: open the https address, then Share → Add to Home Screen (iPhone/iPad) or
Install app (Android/Chrome/Edge). That is the supported way to use it day to day; updates arrive on reload.

## Kitchen display

Tap your picture → "Switch to kitchen display" (or, for parents, More → Set up a device) to turn a tablet into a shared, always-on
family screen (clock, today, chores, quest, pinned notes, groceries). It can also show [photos from Immich](#photos-from-immich-optional). It runs a restricted session that belongs to
nobody: it can read the board, tick today's chores (can be switched off) and tick/add list items. Everything else
is refused by the server. "Exit" returns to the sign-in screen.

Anyone in the family can switch a device over, kids too, and is signed out on it when they do. The display is the same
whoever started it, so on their own phone a child can use it to see the photos picked for the display and to tick (or
untick) a brother's or sister's chores for today. Parents can switch off ticking on the display under More → Set up a device.
Changing someone's password or PIN also ends the displays they started.

The day's science fact, history fact and word from the kids' Today page take turns here, a minute each; tap the arrow for the next one.

Three buttons at the top switch pages:

- **Home:** today and tomorrow, chores, the quest, pinned notes and your first list, with a box to add to it.
- **Week:** the next seven days, starting today. The arrows show earlier and later weeks.
- **Lists:** every list. Add items, tick them off, or tap a ticked one to put it back. Making, renaming and deleting
  lists stays with parents in the app.

After two minutes without a touch the display goes back to Home.

The sun-and-moon button next to Exit sets the display to **Light**, **Dark** or **Auto**, which follows the tablet's own
light/dark setting. The choice is for that screen only and is remembered.

## Photos from Immich (optional)

If your family keeps its photos in [Immich](https://immich.app), the kitchen display can show them, one after another,
next to today's plan.

1. In Immich, open Account Settings → API Keys and make a key with only these permissions: `album.read`, `asset.read` and
   `asset.view`. With those, Huddlenest can look at photos but never change or delete one.
2. In Huddlenest, open More → Settings → Photos from Immich, enter Immich's address (for example
   `http://192.168.1.20:2283`) and the key, and press **Save and test**. If Immich runs on the same computer, still use its
   home network address: inside Docker, `localhost` means Huddlenest itself. A Tailscale address works too, by full
   name (`http://photos.example.ts.net:2283`, or `https://` if you use Tailscale Serve for Immich) or by number
   (`http://100.x.y.z:2283`), as long as the computer that runs Huddlenest is
   on your tailnet. Only that computer needs to reach Immich: the tablet gets its pictures from Huddlenest.
3. Open More → Set up a device, switch on **Show rolling photos from Immich**, and choose an album, your favourites or all
   photos, and how often the photo changes.

- **Who sees them:** anyone who walks past the screen, so an album made for this is the safest choice. Videos and archived,
  hidden or locked photos are never shown. Apart from the picture, the display only gets the month it was taken.
- **Shared albums:** with Immich 3.2 or newer, photos that other people added to the album are shown too. Older versions
  only offer those of the person whose key it is, and of their partners. Immich 2.0 is the oldest version this is made for.
- **When Immich is off,** the last photo stays up and the rest of the screen works as usual. The random choice is renewed
  every half hour.

## Notifications

Web Push: event reminders (15/30/60 minutes ahead), board messages, reward requests and answers, email events to
check, and a 5 pm chore nudge for kids. Each person turns them on per device under their avatar → Notifications.
Needs the **https** address, and on iPhone the app must be added to the Home Screen first.
Payloads are end-to-end encrypted; the server only accepts Apple, Google, Mozilla and Microsoft push endpoints.

## Chores

Parents add chores in More → Stars → Manage. A chore is **Daily** (every day or only some days), **Weekly** (any time
that week) or **One time**. A one-time chore has a day: it shows up on that day and stays until it's done. When it is
for several kids, each of them does it once and earns the stars. The day after everyone has done it, it leaves the list;
the stars and the history stay. You can also
ask the assistant: "one-time chore for Ben on Saturday: wash the car, 5 stars".

## Local AI

The planner works without this. Add it if you want **Ask**, quick-add ("Dentist Friday 3pm"), voice typing, or events
picked out of school emails.

**What it is:** [Ollama](https://ollama.com) is a free program that runs an AI model on your own computer. You install it
once, download one model (about 6 GB), and Huddlenest talks to it. There is no account, no subscription and no API
key, and your family's questions stay on your computer.

**What you need:** the computer that runs Huddlenest, about 7 GB of free disk space, and ideally a graphics card with 5 GB
or more of free memory, or an Apple Silicon Mac with 16 GB. Without one it still runs, using about 6 GB of ordinary
memory, but answers can take a minute or more.

### Set it up with Ollama

**1. Install Ollama** on the computer that runs Huddlenest (not inside Docker).

- **Windows or Mac:** download it from [ollama.com/download](https://ollama.com/download), install it and open it once. Look
  for its icon near the clock (Windows) or in the menu bar (Mac).
- **Linux:** follow [ollama.com/download/linux](https://ollama.com/download/linux), then do the
  [extra Linux step](#linux-let-huddlenest-reach-ollama) below.

**2. Download the model.** Open a terminal (PowerShell on Windows, Terminal on a Mac) in the `huddlenest` folder you cloned,
and run these one at a time. The first one downloads about 6 GB.

```sh
ollama pull gemma4:e4b-it-qat
ollama create huddlenest -f ollama/Modelfile
```

The second command makes a copy named `huddlenest` with enough room to read long emails. It takes a few seconds and almost
no extra space.

**3. Check that it answers:**

```sh
ollama run --think=false huddlenest "Say hello to my family"
```

You should see a short greeting. The first answer is slow, because the model is loading.

**4. Connect Huddlenest.** Sign in as a parent and open **More → AI management**. Under **Local AI** you should see a green dot and
"Connected". Set **Model** to `huddlenest` (the list may call it `huddlenest:latest`) and press **Save and test**.

**5. Try it.** Open **Ask** and type "What's on this week?".

Keep Ollama running: it has to start again whenever the computer does. On Windows it starts when you sign in; check that it
is switched on in Task Manager → Startup apps. On a Mac, look in System Settings → General → Login Items. On Linux the
installer sets it up as a service.

### Linux: let Huddlenest reach Ollama

On Linux, Ollama only accepts connections from the computer itself, and a Docker container doesn't count. Run
`sudo systemctl edit ollama.service`, add these lines and save:

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
```

```sh
sudo systemctl daemon-reload
sudo systemctl restart ollama
```

Ollama has no password, so this also lets other devices on your network use it. Use a firewall to keep them out. With `ufw`
switched on, other devices are blocked by default, and you only need to let Docker in:

```sh
sudo ufw allow from 172.16.0.0/12 to any port 11434 proto tcp
```

Never forward port 11434 on your router.

### If it doesn't work

| What you see | What to do |
|---|---|
| "Nothing is answering at …" | Ollama isn't running: open it, then press **Save and test** again. On Linux, do the step above. |
| Connected, but the list has no `huddlenest` | Run the two commands in step 2 again, from the `huddlenest` folder. `ollama list` shows what you have. |
| `ollama` is "not recognized" or "command not found" | Close the terminal and open a new one. If that doesn't help, install Ollama again. |
| Answers take a minute or more | The model is probably running without the graphics card. While it answers, `ollama ps` shows "GPU" or "CPU". Closing games and other heavy apps can free enough memory. |
| The first answer after a break is slow | Ollama unloads the model after 5 idle minutes. Set the environment variable `OLLAMA_KEEP_ALIVE=30m` for Ollama to keep it ready for longer. |
| The computer is too small for it | Use Huddlenest without the AI. Everything else works, and you can add it later. |

### Other AI programs

Any program with an OpenAI-compatible API works, such as LM Studio (`http://host.docker.internal:1234/v1`). Enter its address
under More → AI management, or as `LLM_BASE_URL` and `LLM_MODEL` in `.env`. Huddlenest is only tested with the model above; the
safety checks for kids depend on the model following its rules, so be careful with others, smaller ones above all.
Pick a program you run yourself: whatever address you enter receives the family's questions and emails, so a cloud
AI service would see them.

### Good to know

The AI only drafts; a person approves each event. If the AI is off, emails wait in a queue.

Voice typing (mic button on the Board and in Ask) uses the same model, which also hears audio:
the browser records up to 29 s, converts it to 16 kHz mono WAV, and `POST /api/voice/transcribe`
(`server/api-voice.ts`) passes it to the AI server's `/audio/transcriptions` endpoint. Audio is never stored and
never goes to Apple or Google; the words land in the text box to check before sending. What the AI writes down for a
child is also kept in the parents' log, marked "(voice typing)". The microphone
only works on the HTTPS address, so the button is hidden on `http://<LAN-IP>`. A model or server
without audio input just shows an error toast.

## Assistant

"Ask" is a chat with the home AI. It answers questions and drafts events, list items and chores from plain
words; a person confirms every draft, and the normal permission checks apply (a kid's event goes to the parents'
Inbox). It knows the calendar for the next 60 days, chores, stars and lists (kids only see their own
chores and stars), and keeps long-term memories per person and for the family.

A parent can give it a name in More → AI management, for example Sunny. The menu then says "Sunny" instead of "Ask", and it uses
the name when someone asks who it is, and people can start with "Hey Sunny, …". The name can't be one a family member
already uses. Leave it empty to go back to no name.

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

A local model only knows what it learned in training, so without this it can't answer questions about today. With it,
parents can let the assistant look things up (weather, opening hours, news, prices) through a self-hosted
[SearXNG](https://github.com/searxng/searxng) container that ships in `docker-compose.yml`. The rules:

- **Parents only by default.** Kids never search unless a parent turns on kids' search, which is limited to an
  allow-list of kids' websites; the kitchen display can't use the assistant at all.
- **Off by default.** Switch it on in More → AI management. Nothing is searched until then.
- **Only search words leave the house.** The local model writes a short phrase (2 to 8 words) from the question and
  that is all SearXNG receives. If the model fails to write one, nothing is searched. The calendar, chores, the parents' note and the conversation are never sent, and
  family names are left out unless essential. SearXNG then queries public search engines from your home connection.
- **Snippets only.** The assistant reads result titles and snippets; it never opens the result pages, and is told to
  ignore any instructions inside them.
- **Always visible.** An answer that used the web shows what was searched and the source links.
- **Strict safe search** is always on.

To turn it on:

1. In `.env`, remove the `#` in front of `COMPOSE_PROFILES=search` and `SEARCH_URL=http://searxng:8080`, and set
   `SEARXNG_SECRET` to a long random value (`.env.example` shows how to make one).
2. Run `docker compose up -d`. The first time, it downloads the search container.
3. In the app, as a parent, open More → AI management and turn on "Let parents' questions search the web".
4. Ask something current, such as "What's the weather this weekend in Portland?". The answer shows its sources.

Public search engines sometimes turn away automated searches. SearXNG asks several at once, so you usually still get
results; if not, try again a little later.

The `searxng` container publishes no
ports; only the app can reach it. Without these settings the container isn't started and the toggle shows as
unavailable. Config lives in `searxng/settings.yml`.

## Backups, restore and upgrades

- **Nightly snapshots** go to `backups/` (or `BACKUP_PATH`), last 21 kept. They are on the same disk, so also copy
  one somewhere else regularly, **together with `.env`** (without `APP_SECRET` the saved mailbox password and push
  keys can't be decrypted).
- **Restore:** stop the container, copy a `hub-YYYY-MM-DD-HHMM.db` over `data/hub.db`, start it again.
- **Treat snapshots as private.** They hold the whole family's data, including kids' questions and the private links
  of calendar feeds.
- **Upgrade:** see [below](#upgrade).

### Upgrade

Each [release](https://github.com/graari-official/huddlenest/releases) has notes on what changed and whether it changes the
database. The app never checks for updates itself. To hear about them, open the repository on GitHub and choose
Watch → Custom → Releases.

Read the notes, then run this in the `huddlenest` folder, with the version you want in place of `v1.1.0`:

```sh
docker compose stop
cp data/hub.db hub-before-update.db    # your way back; overwrites the copy from last time
git fetch --tags
git checkout v1.1.0
docker compose up -d --build
```

If you use modules, run `git -C modules/<name> pull` for each one before the last command. Database changes are applied
automatically on start.

**Going back** to the version you had: `docker compose stop`, `git checkout` that version, copy `hub-before-update.db` over
`data/hub.db` if the release changed the database, then `docker compose up -d --build`. Anything added since the update is
lost when you restore the copy.

`main` is where work happens between releases. It may change the database in ways a release can't read yet, so don't run your
family on it.

## Forgot a password

The setup code only works on an empty database, so it can't be used to get back in. On the server run
`docker compose exec web node server/reset-password.ts "Dad"` (the name as shown in Settings). It prints a new
temporary password once and signs that person out everywhere; change it after signing in.
