#!/usr/bin/env node
// Checks that the version number is the same everywhere a release writes it (docs/releasing.md).
// package.json is the one the others must match. Runs in CI:  node scripts/check-release.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const problems = [];

const { version } = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
if (lock.version !== version || lock.packages[''].version !== version) problems.push('package-lock.json: run npm install');

const sections = read('CHANGELOG.md').split(/^## /m).slice(1);
const latest = sections.find((s) => !s.startsWith('Unreleased')) ?? '';
if (latest.split('\n')[0].trim() !== version) problems.push(`CHANGELOG.md: the newest version should be ${version}`);
if (!latest.includes('**Database changes:**')) problems.push(`CHANGELOG.md: ${version} needs a "**Database changes:**" line`);

// Every install command must name the release; a plain clone would give people main.
const clones = read('README.md').match(/^git clone .*graari-official\/huddlenest.*$/gm) ?? [];
if (!clones.length) problems.push('README.md: no install command found');
for (const c of clones) if (!c.includes(` --branch v${version} `)) problems.push(`README.md: should clone v${version}: ${c}`);

if (problems.length) {
  console.error(`The version in package.json is ${version}, but:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Version ${version} is the same everywhere.`);
