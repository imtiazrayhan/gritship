// gh, the command-line tool of GitHub, holds the sign-in of the user, and it can do on GitHub
// whatever the user can. GritShip has it write one thing, a pull request, and read five things
// about a repo. These tests read the code of the app's main process and hold it to that. No
// program is started.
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
const github = code.get('engine/github.ts') ?? '';
const doctor = code.get('doctor.ts') ?? '';
/** The files whose code holds something. */
const holding = (what: RegExp) =>
  [...code].filter(([, text]) => what.test(text)).map(([file]) => file);

describe('gh', () => {
  it('is looked for in one place, and started in three', () => {
    expect(code.size).toBeGreaterThan(10);
    // The name of the program as a word of its own, in any kind of quotes or at the end of a path.
    expect(holding(/['"`/]gh['"`]/)).toEqual(['engine/pull.ts']);
    expect(pull.match(/['"`/]gh['"`]/g)).toHaveLength(1);
    // Programs are started through `exec` alone, and this file starts one.
    expect(holding(/node:child_process/)).toEqual(['engine/exec.ts']);
    expect(pull.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
    // The other two take what they need to start gh from there, and nobody else does.
    expect(holding(/\bfind\b[^;]*from '\.(?:\/engine)?\/pull'/).sort()).toEqual([
      'doctor.ts',
      'engine/github.ts',
    ]);
    expect(holding(/\bSTART\b/).sort()).toEqual([
      'doctor.ts',
      'engine/github.ts',
      'engine/pull.ts',
    ]);
    expect(github.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
  });

  it('writes one thing, a new pull request', () => {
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

  it('reads five things, by a list of fixed words', () => {
    // The whole list. The names in it are the only words that do not stand here. The preview of a
    // change takes two questions: which deployments a commit has, and how one of them stands. With
    // no deployment there is one other: what the tools noted on the commit.
    const list = /const ASKS = \{([^]*?)\n\};/.exec(github)?.[1]?.replace(/\s+/g, ' ').trim();
    expect(list).toBe(
      [
        "runs: (repo: string, branch: string) => [ ...['run', 'list', '--repo', repo, '--branch', branch, '--status', 'failure'],",
        "...['--limit', '100', '--json'], 'createdAt,databaseId,displayTitle,event,headBranch,workflowName', ],",
        "alerts: (repo: string) => [ ...['api', '--method', 'GET'],",
        '`repos/${repo}/dependabot/alerts?state=open&per_page=100`, ],',
        "issues: (repo: string) => [ ...['issue', 'list', '--repo', repo, '--state', 'open', '--limit', String(ISSUES)],",
        "...['--json', 'author,body,createdAt,labels,number,title'], ],",
        "pull: (repo: string, which: string) => [ ...['pr', 'view', which, '--repo', repo],",
        "...['--json', 'closedAt,headRefName,isCrossRepository,mergedAt,number,state'], ],",
        "deployments: (repo: string, commit: string) => [ ...['api', '--method', 'GET'],",
        '`repos/${repo}/deployments?sha=${commit}&per_page=10`, ],',
        "states: (repo: string, id: number) => [ ...['api', '--method', 'GET'],",
        '`repos/${repo}/deployments/${id}/statuses?per_page=30`, ],',
        "notes: (repo: string, commit: string) => [ ...['api', '--method', 'GET'],",
        '`repos/${repo}/commits/${commit}/statuses?per_page=30`, ],',
      ].join(' '),
    );
    // gh gets words of that list and no others, and it is started as it is for a pull request.
    expect(github).toMatch(/await exec\(bin, args, \{ \.\.\.START, last: LONG \}\)/);
    expect(github.match(/(?<!function )\bread\([^,]*/g)).toEqual([
      'read(ASKS.pull(`${to.owner}/${to.repo}`',
      'read(ASKS.notes(name',
      'read(ASKS.deployments(name',
      'read(ASKS.states(name',
      'read(ASKS.runs(repo',
      'read(ASKS.alerts(repo)',
      'read(ASKS.issues(repo)',
    ]);
    expect(github.match(/\bASKS\b/g)).toHaveLength(8);
  });

  it('is asked by the screen of the AI tools only whether it has a sign-in', () => {
    expect(doctor.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
    // That one place gives gh its limits, and each list of words that goes through it stands here.
    expect(doctor).toMatch(/exec\(bin, args, \{ \.\.\.START, timeout: QUICK \}\)/);
    expect(doctor.match(/\bask\(\w+, \[[^\]]*\]/g)).toEqual([
      "ask(xcode, ['-p']",
      "ask(bin, ['config', '--get', `user.${word}`]",
      "ask(bin, ['auth', 'status', '--hostname', 'github.com']",
    ]);
    // gh prints the token itself with this word.
    expect(doctor).not.toMatch(/show-token/);
  });

  it('never reads the alerts of secret scanning, which hold the secrets', () => {
    expect(holding(/secret.?scanning/i)).toEqual([]);
  });

  it('asks nobody a question, and has a limit of time', () => {
    expect(pull).toMatch(
      /START: ExecOptions = \{[^]*?GH_PROMPT_DISABLED: '1'[^]*?timeout: 60_000,\n\};/,
    );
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
