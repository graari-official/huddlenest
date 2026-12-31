# Security

Huddlenest holds a family's calendar, children's data, a mailbox password and push-notification keys, so
security reports are very welcome.

## Reporting a problem

Please **do not open a public issue**. Use GitHub's private vulnerability reporting instead: the repository's
**Security** tab → **Report a vulnerability**. Include what you found, how to reproduce it, and which version
(release or commit) you tested. You'll get a reply as soon as possible; this is a volunteer project.

Fixes go into a new [release](https://github.com/graari-official/huddlenest/releases). Only the latest release gets them.

## Running it safely

- **Never expose the app to the internet** (no router port-forward). Use it on your home network and, for phones
  away from home, a private network such as Tailscale. See [Reaching it from phones](docs/guide.md#reaching-it-from-phones).
- Set a long random `APP_SECRET` in `.env` and keep `.env` and `data/` out of git and out of cloud-synced folders.
- Back up `data/hub.db` *and* `.env` together: without `APP_SECRET` the saved mailbox password, Immich key and push keys
  can't be decrypted.
- Keep up with releases: [how to upgrade](docs/guide.md#upgrade), and how to be told about new ones.

## How it protects your family

- **Network:** home network over HTTP, and private HTTPS (e.g. tailnet-only via Tailscale Serve). Not meant to be
  exposed to the internet. The server only answers to home addresses (IP addresses, home-network and tailnet
  names, and the ones you set), so a website can't reach it by pointing its own domain name at your house.
- **Sign-in:** parents use a password; kids use a PIN, and only on a device a parent has signed in on
  ("paired"). Unpaired devices can't even see who is in the family. Secrets are hashed with scrypt.
  Five misses lock that person out with a growing delay, counted before each guess is checked so guesses can't be
  sent in parallel. On a device that isn't paired, the lock is on the name that was typed, real or not, so it
  shows nothing about who is in the family and can't lock a parent out of the family's own devices.
- **First account:** needs the setup code from the server; the login form can never create accounts.
- **Roles are enforced on the server:** kids can tick their own chores, ask for rewards, use lists and
  the board. Anyone can switch a device to the kitchen display, which signs them out and can tick any child's chores for
  today unless a parent turns that off. Only parents change the calendar, chores, rewards, members or settings.
- **Stars** are an append-only ledger; balances can't go negative and every change has a reason.
- **The assistant** only drafts; every change goes through the same permission checks as a tap in the app. Text from
  emails and web results is treated as data, and nothing drafted from it is added without a person.
- **Mailbox password and push keys** are encrypted with `APP_SECRET` (AES-256-GCM); IMAP uses verified TLS, read-only.
  In Docker the server refuses to start without an `APP_SECRET`.
- **Photos from Immich** (optional): the API key is encrypted the same way, needs read-only permissions and is only ever sent
  to the address a parent typed. Browsers never get the key or the address. The kitchen display can fetch only the photos
  picked for its slideshow, without places, names or file names. Kids' own sign-ins can't fetch any, but a child who switches a device to the
  kitchen display sees the slideshow there.
- **Web search** only ever sends a short phrase the local AI wrote. If the AI writes none, nothing is searched.
- **Kids and the AI:** every question a child asks, and anything the AI writes down from their voice typing, is in
  the parents' log.
- **Sessions:** HttpOnly, SameSite=Strict cookies; writes need a custom header (CSRF); strict CSP; no CDN assets.

How the parts fit together: [docs/architecture.md](docs/architecture.md).

## Known limits

- On the plain `http://` home address, traffic on your Wi-Fi is not encrypted. Use the HTTPS address on networks you
  don't fully trust.
- The whole calendar, including event notes, is visible to every signed-in family member.
- The database file itself is not encrypted (only the mailbox password, the Immich API key and push keys are). Whoever can read the
  server's disk or a backup can read it; use disk encryption if that matters to you.
- The private link of a calendar feed works for anyone who has it. Make a new one in Settings if it leaks.
- Kid-safe answers depend on a small local model and its rules. The parents' log is the backstop.
- Modules run with full access to the app and its database. Install only ones you trust.
