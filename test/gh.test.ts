// gh, the command-line tool of GitHub, holds the sign-in of the user, and it can do on GitHub
// whatever the user can. GritShip can open a pull request, merge a reviewed commit, close one of its
// own pull requests with a comment and read information about a repo. These tests read the code of
// the app's main process and hold it to that. No program is started.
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
  it('is looked for in one place, and started in four', () => {
    expect(code.size).toBeGreaterThan(10);
    // The name of the program as a word of its own, in any kind of quotes or at the end of a path.
    expect(holding(/['"`/]gh['"`]/)).toEqual(['engine/pull.ts']);
    expect(pull.match(/['"`/]gh['"`]/g)).toHaveLength(1);
    // Programs are started through `exec` alone, and this file starts one.
    expect(holding(/node:child_process/)).toEqual(['engine/exec.ts']);
    expect(pull.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
    // The other three take what they need to start gh from there, and nobody else does.
    expect(holding(/\bfind\b[^;]*from '\.(?:\/engine)?\/pull'/).sort()).toEqual([
      'doctor.ts',
      'engine/github.ts',
      'engine/sentinelGit.ts',
    ]);
    expect(holding(/\bSTART\b/).sort()).toEqual([
      'doctor.ts',
      'engine/github.ts',
      'engine/pull.ts',
      'engine/sentinelGit.ts',
    ]);
    expect(github.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
  });

  it('creates only a new pull request in pull.ts', () => {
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

  it('restricts Sentinel to PR queries, immutable comparisons, the log of a failed job, a synchronous merge pinned to one SHA, and a comment on a PR that it closes', () => {
    const source = code.get('engine/sentinelGit.ts') ?? '';
    expect(source.match(/(?<!\.)\bexec\(/g)).toHaveLength(1);
    expect(source).toMatch(/exec\(bin, args, \{ \.\.\.START, last, input \}\)/);
    // Each request goes through one of these two. What is asked for JSON stands below.
    const texts = source.match(/(?<!function )\btext\([^)]*\)/g);
    expect(texts?.map((x) => x.replace(/\s+/g, ''))).toEqual([
      'text(args,LONG,input)',
      "text(['api','--method','GET',path],LOG)",
    ]);
    expect(source.match(/\bpath = [^;]*/g)?.map((x) => x.replace(/\s+/g, ''))).toEqual([
      'path=job&&logs++<2&&`repos/${owner}/${name}/actions/jobs/${job}/logs`',
    ]);
    expect(
      source
        .match(/await api\(\s*\[[^\]]+\]/g)
        ?.map((x) => x.replace(/\s+/g, '').replace(/,\]$/, ']')),
    ).toEqual([
      "awaitapi(['api','graphql','--input','-']",
      "awaitapi(['api','--method','GET',`repos/${owner}/${name}/compare/${pr.base}...${pr.head}?per_page=1`]",
      "awaitapi(['api','--method','PUT',`repos/${owner}/${name}/pulls/${pr.number}/merge`,'-f',`sha=${pr.head}`,'-f',`merge_method=${method}`]",
      // The text goes in as input, so no word of it is an argument.
      "awaitapi(['api','--method','POST',`repos/${owner}/${name}/issues/${pr.number}/comments`,'--input','-']",
      "awaitapi(['api','--method','PATCH',`repos/${owner}/${name}/pulls/${pr.number}`,'-f','state=closed']",
    ]);
    // Closing keeps the branch. Nothing here can take one away.
    expect(source).not.toMatch(/DELETE|delete-branch|git\/refs/);
    expect(source).not.toMatch(/\bmutation\b|--admin|--auto/);
    expect(source.match(/\bapi\(/g)).toHaveLength(6);
  });

  it('reads six things, by a list of fixed words', () => {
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
        "pulls: (repo: string, filter: string) => [ ...['api', '--method', 'GET', 'search/issues', '-f', `q=repo:${repo} is:pr ${filter}`],",
        "...['-f', 'per_page=100', '--jq'], '{total_count,incomplete_results,items:[.items[]|{number,repository_url,state,created_at,merged_at:.pull_request.merged_at}]}', ],",
        "pull: (repo: string, which: string) => [ ...['pr', 'view', which, '--repo', repo],",
        "...[ '--json', 'baseRefName,closedAt,headRefName,headRefOid,isCrossRepository,mergedAt,number,state', ], ],",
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
      'read(ASKS.pulls(name',
      'read(ASKS.pull(`${to.owner}/${to.repo}`',
      'read(ASKS.notes(name',
      'read(ASKS.deployments(name',
      'read(ASKS.states(name',
      'read(ASKS.runs(repo',
      'read(ASKS.alerts(repo)',
      'read(ASKS.issues(repo)',
    ]);
    expect(github.match(/\bASKS\b/g)).toHaveLength(9);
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
