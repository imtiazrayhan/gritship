// gh, the command-line tool of GitHub, holds the sign-in of the user, and it can do on GitHub
// whatever the user can. GritShip has it do one thing: make a pull request. These tests read the
// code of the app's main process and hold it to that. No program is started.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const main = fileURLToPath(new URL('../src/main', import.meta.url));

/** The code of the main process by file. A comment can hold the same words, so it is left out. */
const code = new Map(
  fs
    .readdirSync(main, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => [
      file,
      fs
        .readFileSync(path.join(main, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|(?<![:'"\\])\/\/.*$/gm, ''),
    ]),
);
const pull = code.get('engine/pull.ts') ?? '';
/** The files whose code holds something. */
const holding = (what: RegExp) =>
  [...code].filter(([, text]) => what.test(text)).map(([file]) => file);

describe('gh', () => {
  it('is looked for and started in one place', () => {
    expect(code.size).toBeGreaterThan(10);
    // The name of the program as a word of its own, in any kind of quotes or at the end of a path.
    expect(holding(/['"`/]gh['"`]/)).toEqual(['engine/pull.ts']);
    expect(pull.match(/['"`/]gh['"`]/g)).toHaveLength(1);
    // Programs are started through `exec` alone, and this file starts one.
    expect(holding(/node:child_process/)).toEqual(['engine/exec.ts']);
    expect(pull.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
  });

  it('is asked for one thing, a new pull request', () => {
    expect(pull).toMatch(/await exec\(\s*bin,\s*\[\s*'pr',\s*'create',\s*'--repo',/);
    // Each word that gh gets is in that one list. These are the ones with a dash.
    expect(pull.match(/'--?[\w-]*'/g)).toEqual([
      "'--repo'",
      "'--head'",
      "'--base'",
      "'--title'",
      "'--body-file'",
      "'-'",
    ]);
  });

  it('is never asked for its sign-in, and gets none', () => {
    expect(holding(/auth['"`,\s]+token/)).toEqual([]);
    // The names of the tokens stand in one place: where they are taken out of the environment.
    expect(holding(/\bG(?:H|ITHUB)_(?:ENTERPRISE_)?TOKEN\b/)).toEqual(['engine/pull.ts']);
    expect(pull).toMatch(
      /unset: \['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'\]/,
    );
    expect(pull.match(/_TOKEN\b/g)).toHaveLength(4);
  });
});
