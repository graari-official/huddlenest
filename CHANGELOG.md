# Changelog

What changed in each [release](https://github.com/graari-official/huddlenest/releases), newest first. How to update: [Upgrade](docs/guide.md#upgrade).

Every release says whether it changes the database. After such an update, the only way back to an older version is to restore a backup made before it.

## Unreleased

**Database changes:** yes, for one-time chores. It runs by itself when Huddlenest starts. To go back to 1.1.1 or older after updating, restore a backup made before the update.

- **One-time chores:** a chore can be Daily, Weekly or One time. Pick the day for a one-time chore: it shows up on that day, stays until it's done, then goes away. The assistant can set them up too: "one-time chore for Ben on Saturday: wash the car".

- **Anyone can start the kitchen display:** tap your picture and choose "Switch to kitchen display". Kids can too; before, only a parent could, from More → Set up a device.

## 1.1.1

A security fix for families who use email import, and a light or dark kitchen display.

**Database changes:** none.

- **Safer email import:** a badly built or very long email can no longer slow Huddlenest down or stop it while it reads your mail. The packages that read emails are updated too.
- **Light or dark kitchen display:** the sun-and-moon button next to Exit sets the display to Light, Dark or Auto, for that screen only.

## 1.1.0

A fuller kitchen display, a name for your assistant, and a fix for backups.

**Database changes:** none.

- **Name your assistant:** a parent can give the AI helper a name in More → AI management. It replaces "Ask" in the menu, the assistant answers to it, and "Hey Sunny, add milk to groceries" works.
- **Backups fixed:** your own copies in the backups folder, such as `hub-pre-update.db`, no longer count toward the 21 nightly backups kept. Before, they could push out all but the newest one, and the clean-up could delete them too.
- **Week and Lists on the kitchen display:** see the next seven days, and add to or tick off any list. The home page also has a box for adding groceries.
- **Kitchen display errors:** when a tap can't be saved, the display now says so.
- **Facts on the kitchen display:** the day's science fact, history fact and word now take turns on the kitchen display too.
- **Photos on the kitchen display:** connect your own [Immich](https://immich.app) server in Settings, pick an album, and its photos roll by, large, next to today's plan. See [Photos from Immich](docs/guide.md#photos-from-immich-optional).

## 1.0.0

The first release: a private family planner that runs on your own computer.

**Database changes:** none if you already run Huddlenest from `main`. Back up before you update all the same.

### What's in it

- **Plan together:** a shared calendar with a colour for each person, repeating events and a feed for your phone's calendar app; lists; reminders; and a family board.
- **Chores and stars:** kids earn stars for rewards, and everyone's stars count toward a family quest.
- **Kitchen display:** turns a spare tablet into a shared screen that can't open anyone's inbox or settings.
- **An AI helper that runs at home (optional):** it explains things to kids, drafts events, chores and list items for a person to confirm, and lets parents see every question a child asks.
- **School emails become events (optional):** the local AI finds the dates, and a parent decides what goes on the calendar.
- **Web search (optional, off by default):** only a short search phrase leaves your house. Kids' search has its own switch and a list of sites that parents control.
- **Phones and tablets:** installs from the browser, with notifications, voice typing, and light and dark themes.
- **Add-on modules:** extra pages, calendar items and games, each from its own repository. With several games installed, there is a page to choose from.

### Good to know

- You need Docker on a computer that stays on. The AI features also need Ollama and a model of about 6 GB.
- Huddlenest is made for your home network or a private network such as Tailscale. Never put it on the open internet.
- A small local AI is not a perfect filter for kids. The parents' log is there for that reason. More under [Known limits](SECURITY.md#known-limits).

### Already running Huddlenest from `main`?

Follow **Upgrade** in the [guide](docs/guide.md#upgrade). It moves you from `main` to this release, and later updates work the same way.
