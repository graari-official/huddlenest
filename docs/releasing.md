# Releasing Huddlenest

For maintainers. A release is a git tag (`v1.2.3`) with notes on GitHub. Families install and update from releases, so
`main` can move without reaching anyone's home. There are no npm packages and no ready-made Docker image: each family
builds its own, with the modules it chose.

## When, and which number

Release when there is something worth updating for, not on a schedule. Security fixes go out right away.

| Number | When | Example |
|---|---|---|
| Patch, 1.0.**1** | Fixes only | A security fix, a broken button |
| Minor, 1.**1**.0 | Something new; updating needs no extra steps | A new page, a new optional setting |
| Major, **2**.0.0 | A family or a module has to do something to update | A renamed `.env` setting, a change to an `sdk.ts` file that breaks modules |

A database change is at least a minor release, because going back then needs a backup.

Only the latest release gets fixes. To fix something urgently when `main` holds work that isn't ready, branch from the
last tag, fix it there, release that, and bring the fix to `main` too.

## While you work

Add a line under **Unreleased** in [CHANGELOG.md](../CHANGELOG.md) for anything a family would notice. Write it for a
parent, not a developer. Keep each item on one line: GitHub's release page shows every line break.

## Making a release

1. **See what changed** since the last one, database included:

   ```sh
   git fetch --tags
   git log --oneline v1.0.0..origin/main
   git diff v1.0.0..origin/main -- server/db.ts .env.example docker-compose.yml
   ```

2. **Open a pull request** that sets the new number in these places. CI (`scripts/check-release.mjs`) fails if they differ.
   - `package.json` and `package-lock.json`: `npm version 1.1.0 --no-git-tag-version`
   - `CHANGELOG.md`: rename **Unreleased** to the number and start a new, empty **Unreleased** above it. Keep the
     **Database changes** line: say "none", or what changes and that going back needs a backup.
   - `README.md`: the `git clone --branch` commands.
3. **Try the update** on a copy of a real database, and run the assistant evaluation if `assistant/` changed.
4. **Merge, then publish straight away.** Until the tag exists, the README's install command fails. On GitHub:
   Releases → Draft a new release → a new tag such as `v1.1.0` on `main` → paste that version's part of the changelog →
   Publish. Links in the notes must be full addresses, such as
   `https://github.com/graari-official/huddlenest/blob/v1.1.0/docs/guide.md`.
5. **Check it:** run the README's install command in an empty folder.

Never move or reuse a published tag. If a release is broken, publish the next patch.

For a security problem, prepare the fix in the private advisory (Security → Advisories), publish the release, then
publish the advisory.
