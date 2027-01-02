// A test script can end well without a test: each one is skipped, a filter names none, or the
// tool is told that no test is fine. Such an end proves nothing. This file reads it out of what
// the tool printed. A script that prints nothing which these tools print is never called empty.
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

/**
 * What can stand before a line when a tool runs the scripts of many packages: `web:test:` of
 * Turborepo, `packages/web test:` of pnpm, and `[web]`.
 */
const FRONT = String.raw`^(?:\[[^\]]*\]|(?:\S+ )?\S+:)?\s*`;

/** The lines that say how many tests passed. Without a number in the brackets it was none. */
const COUNTS = [
  // Vitest, and Jest with a colon. The spaces and each number are read from their beginning alone.
  // Else a line of nothing but these is read again from each place in them.
  String.raw`Tests:?\s+(?=\S)(?:no tests|(?:.*?\b(\d+) passed)?.*(?:\(\d+\)|\d total))`,
  // Mocha.
  String.raw`(\d+) passing(?: \(.*\))?`,
  // The test runner of Node.js in both of its forms, and tape.
  String.raw`[ℹ#] pass\s+(\d+)`,
  // Bun.
  String.raw`(\d+) pass`,
  // uvu.
  String.raw`Passed:\s+(\d+)`,
  // Playwright. It prints no line about those that passed when there were none.
  String.raw`(\d+) (?:passed|flaky)(?: \([\d.]+(?:ms|[smh])\))?`,
  String.raw`Running \d+ tests? using \d+ workers?`,
  // AVA, which does the same.
  String.raw`(\d+) tests? passed`,
  String.raw`\d+ tests? skipped`,
  // Vitest and Jest with the option that no test is fine.
  String.raw`No tests? (?:files )?found, exiting with code 0`,
].map((line) => new RegExp(`${FRONT}${line}$`));

/**
 * True when a known tool for tests printed that no test passed, and no such tool printed that one
 * did. It is asked about a script that ended well, so a test that did not pass did not run.
 */
export function ranNone(text: string): boolean {
  let none = false;
  for (const row of stripVTControlCharacters(text).split('\n')) {
    const line = row.trimEnd();
    // No line of these tools is longer, and a repo can print one that takes long to read.
    if (line.length > 300) continue;
    const found = COUNTS.map((count) => count.exec(line)).filter((one) => one !== null);
    if (found.some(([, passed]) => Number(passed ?? 0) > 0)) return false;
    none ||= found.length > 0;
  }
  return none;
}

/** A file that holds tests, by the names that these tools look for. */
const TEST =
  /(?:^|\/)(?:tests?|__tests__)\/.*\.[cm]?[jt]sx?$|[._-](?:test|spec|cy|e2e)\.[cm]?[jt]sx?$/;

/** More folders than a repo has. A script of the repo can make as many as it likes. */
const FOLDERS = 20_000;

/** True when a repo has a file with tests. In one without them, no test is what is expected. */
export async function hasTests(repo: string): Promise<boolean> {
  const folders = [''];
  // The list grows while it is read.
  for (const folder of folders) {
    const all = await fs.promises
      .readdir(path.join(repo, folder), { withFileTypes: true })
      .catch(() => []);
    for (const one of all) {
      const name = path.join(folder, one.name);
      if (one.isFile() && TEST.test(name)) return true;
      const own = one.isDirectory() && one.name !== 'node_modules' && !one.name.startsWith('.');
      if (own && folders.length < FOLDERS) folders.push(name);
    }
  }
  return false;
}
