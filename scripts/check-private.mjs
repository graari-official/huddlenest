#!/usr/bin/env node
// Pre-commit guard: refuses a commit that would publish private details.
//
// 1. Always: blocks staged files that must never be committed (.env, databases, backups, data/).
// 2. Optional: blocks added lines containing words from a private denylist (your family's real names,
//    home IP addresses, server hostnames, email addresses...). The denylist lives OUTSIDE the repo so the
//    check itself publishes nothing. Location: $FAMILY_HUB_DENYLIST, else ../private/denylist.txt next to
//    the repo folder. One word or phrase per line; blank lines and lines starting with # are ignored.
//    With a denylist, the commit must also use a GitHub "noreply" address: the author's email is published too.
//    Matching is case-insensitive and whole-word ("Sam" does not match "Samantha").
//    One exception: this repo's own GitHub address (the "origin" remote), which is public once the repo is.
//
// Enable once per clone:  git config core.hooksPath .githooks
// Check everything (not just the staged change):  node scripts/check-private.mjs --all
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const root = git('rev-parse', '--show-toplevel').trim();
const all = process.argv.includes('--all');
const problems = [];

const FORBIDDEN = [/(^|\/)\.env($|\.(?!example$))/, /\.(db|db-journal|sqlite)$/, /^data\//, /^backups\//];
const files = all ? git('ls-files').split('\n') : git('diff', '--cached', '--name-only', '--diff-filter=ACMR').split('\n');
for (const f of files.filter(Boolean)) if (FORBIDDEN.some((re) => re.test(f))) problems.push(`${f}: this file must never be committed`);

const listPath = process.env.FAMILY_HUB_DENYLIST || path.resolve(root, '..', 'private', 'denylist.txt');
if (existsSync(listPath)) {
  if (!all) {
    for (const who of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
      if (!/@users\.noreply\.github\.com>/.test(git('var', who))) {
        problems.push('the commit would publish your own email address: git config user.email "<id>+<login>@users.noreply.github.com"');
      }
    }
  }
  const words = readFileSync(listPath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tests = words.map((w) => ({ w, re: new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}($|[^\\p{L}\\p{N}])`, 'iu') }));
  let origin = '';
  try { origin = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(git('remote', 'get-url', 'origin').trim())?.[1] ?? ''; } catch { /* no origin */ }
  const own = origin && new RegExp(`https://github\\.com/${esc(origin)}(?:\\.git)?(?![\\w.-]*[\\w-])`, 'gi');
  const scan = (where, line) => {
    const text = own ? line.replace(own, '') : line;
    for (const { w, re } of tests) if (re.test(text)) problems.push(`${where}: contains a denylisted word (${w.slice(0, 2)}…)`);
  };
  if (all) {
    for (const f of files.filter(Boolean)) {
      scan(f, f);
      const full = path.join(root, f);
      if (existsSync(full)) readFileSync(full, 'utf8').split('\n').forEach((l, i) => scan(`${f}:${i + 1}`, l));
    }
  } else {
    let file = '';
    for (const line of git('diff', '--cached', '-U0', '--no-color').split('\n')) {
      if (line.startsWith('+++ ')) { file = line.slice(6); scan(file, file); }
      else if (line.startsWith('+') && !line.startsWith('+++')) scan(file, line.slice(1));
    }
  }
}

if (problems.length) {
  console.error('Commit blocked: it would publish private details.\n  ' + [...new Set(problems)].join('\n  '));
  console.error('Remove them (use made-up names like Ava, Ben, Sam; example.com; 192.168.1.20) and try again.');
  process.exit(1);
}
