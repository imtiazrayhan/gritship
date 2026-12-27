// The real gh is never started here. A script in a folder of the test stands in for it: it
// writes down how it was called, and answers as the test says.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { BODY, find, open, refusal, TITLE } from './pull';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

interface Call {
  args: string[];
  input: string;
  cwd: string;
  env: Record<string, string>;
}

// One script for all the tests: a Mac looks at each new program before it starts it the first
// time, and that takes a moment.
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-gh-')));
const bin = path.join(dir, 'gh');
const answer = path.join(dir, 'answer.json');
const log = path.join(dir, 'calls');
fs.writeFileSync(
  bin,
  `#!${process.execPath}
const fs = require('node:fs');
const call = { args: process.argv.slice(2), input: fs.readFileSync(0, 'utf8'), cwd: process.cwd(), env: process.env };
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(call) + '\\n');
const { out, err, code } = JSON.parse(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));
process.stdout.write(out);
process.stderr.write(err);
process.exitCode = code;
`,
  { mode: 0o755 },
);

/** Has the stand-in for gh print something and end with a code. Returns what starts it. */
function gh({ out = '', err = '', code = 0 } = {}): string {
  fs.writeFileSync(answer, JSON.stringify({ out, err, code }));
  return bin;
}

/** How the stand-in was called in this test. */
const calls = () =>
  fs.existsSync(log)
    ? fs
        .readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((one) => JSON.parse(one) as Call)
    : [];

afterEach(() => {
  for (const one of made.splice(0)) fs.rmSync(one, { recursive: true, force: true });
  fs.rmSync(log, { force: true });
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST']) delete process.env[name];
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const repo = 'https://github.com/owner/thing';
const form = {
  head: 'gritship/task-3',
  base: 'main',
  title: 'Fix the link',
  body: 'A visitor gets an error page.\n\nDone when: The link opens.',
};
const date = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown as string;
const not = (why: string, detail: unknown) => ({ ok: false, at: date, why, detail });

describe('open', () => {
  it('has gh make the pull request, with the words on its standard input', async () => {
    gh({ out: `${repo}/pull/12\n` });

    expect(await open(repo, form, bin)).toEqual({ ok: true, at: date, number: 12 });

    const [call, ...rest] = calls();
    expect(rest).toEqual([]);
    expect(call?.args).toEqual([
      'pr',
      'create',
      '--repo',
      'owner/thing',
      '--head',
      'gritship/task-3',
      '--base',
      'main',
      '--title',
      'Fix the link',
      '--body-file',
      '-',
    ]);
    expect(call?.input).toBe(form.body);
    // Outside any repo, so that no settings of one change where the pull request goes.
    expect(call?.cwd).toBe(fs.realpathSync(os.tmpdir()));
  });

  it('names no main branch when GitHub did not, so that gh takes the one of the repo', async () => {
    gh({ out: `${repo}/pull/12\n` });

    await open(repo, { ...form, base: null }, bin);

    expect(calls()[0]?.args).not.toContain('--base');
  });

  it('lets gh ask nothing and report nothing, and gives it no token', async () => {
    process.env['GH_TOKEN'] = 'a token';
    process.env['GITHUB_TOKEN'] = 'a token';
    process.env['GH_HOST'] = 'github.example.com';
    gh({ out: `${repo}/pull/12\n` });

    await open(repo, form, bin);

    const env = calls()[0]?.env;
    expect(env).toMatchObject({
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      GH_TELEMETRY: 'false',
      NO_COLOR: '1',
      // The repo is on github.com, wherever else gh is signed in.
      GH_HOST: 'github.com',
      // As for a push of git.
      GIT_TERMINAL_PROMPT: '0',
      GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
    });
    expect(Object.keys(env ?? {}).filter((name) => /^(GH|GITHUB)_.*TOKEN$/.test(name))).toEqual([]);
  });

  it('gives the title no mark that GitHub reads, since a merge can make it a commit', async () => {
    gh({ out: `${repo}/pull/12\n` });

    await open(repo, { ...form, title: 'Fix #12: ask @ada' }, bin);

    const args = calls()[0]?.args ?? [];
    expect(args[args.indexOf('--title') + 1]).toBe('Fix `#`12: ask `@`ada');
  });

  it('passes the words of a task on letter for letter, and never to a shell', async () => {
    gh({ out: `${repo}/pull/12\n` });
    const title = '--web $(touch /tmp/x) `id` "quoted" \'too\'; rm -rf ~';

    await open(repo, { ...form, title, body: title }, bin);

    const [call] = calls();
    expect(call?.args[call.args.indexOf('--title') + 1]).toBe(title);
    expect(call?.input).toBe(title);
  });

  it('lets GitHub do nothing with the words: it tells no person, ties and closes no issue, and makes no link', async () => {
    gh({ out: `${repo}/pull/12\n` });
    const body =
      'Thanks @octocat. This closes #4 and GH-5, see https://github.com/o/r/issues/6 or www.example.com. Mail a@b.example.';

    await open(repo, { ...form, body }, bin);

    // Each mark that GitHub acts on stands in a code span of its own. So what follows the mark
    // is never read together with it, and every letter is still there to read.
    expect(calls()[0]?.input).toBe(
      'Thanks `@`octocat. This closes `#`4 and `GH-`5, see https`://`github.com/o/r/issues/6 or `www.`example.com. Mail a`@`b.example.',
    );
  });

  it('keeps a mark apart from what follows it, whatever stands before the mark', async () => {
    gh({ out: `${repo}/pull/12\n` });
    // A backslash or a code span of the writer could otherwise undo the code span of GritShip.
    const body = '\\@one `npm i @two/three` ` @four \\`@five ``#6`` \\#7 HTTPS://x.example gh-8';

    await open(repo, { ...form, body }, bin);

    const said = calls()[0]?.input ?? '';
    expect(said).not.toMatch(/@[\w-]|#\d|:\/\/\w|www\.\w|gh-\d/i);
    expect(said.replaceAll('`', '')).toBe(body.replaceAll('`', ''));
  });

  it('cuts long words, and no letter in two', async () => {
    gh({ out: `${repo}/pull/12\n` });

    await open(repo, { ...form, title: '𝒳'.repeat(900), body: '𝒳'.repeat(90_000) }, bin);

    const [call] = calls();
    const title = call?.args[call.args.indexOf('--title') + 1] ?? '';
    expect([...title]).toHaveLength(TITLE);
    expect([...(call?.input ?? '')]).toHaveLength(BODY);
    expect(title).toMatch(/^𝒳+…$/u);
    expect(call?.input).toMatch(/^𝒳+…$/u);
  });

  it('takes only the address of a pull request of this repo from gh', async () => {
    // GitHub does not tell capital letters apart, and prints the name as the repo has it.
    gh({ out: 'https://github.com/Owner/Thing/pull/7\n' });
    expect(await open(repo, form, bin)).toEqual({ ok: true, at: date, number: 7 });

    for (const out of [
      '',
      'done\n',
      'https://github.com/owner/other/pull/12\n',
      'https://github.com/someone/thing/pull/12\n',
      'https://github.com.evil.example/owner/thing/pull/12\n',
      'https://evil.example/https://github.com/owner/thing/pull/12\n',
      'http://github.com/owner/thing/pull/12\n',
      `${repo}/pull/12/files\n`,
      `${repo}/pull/12?x=1\n`,
      `${repo}/pull/0\n`,
      `${repo}/pull/12345678901234\n`,
      `${repo}/issues/12\n`,
      `see ${repo}/pull/12\n`,
    ]) {
      expect(await open(repo, form, gh({ out })), out).toEqual(
        not('failed', 'gh named no pull request of this repo.'),
      );
    }
  });

  it('counts a pull request that is there already as made', async () => {
    const says = (head: string, address: string) =>
      `a pull request for branch "${head}" into branch "main" already exists:\n${address}\n`;

    gh({ err: says('gritship/task-3', `${repo}/pull/7`), code: 1 });
    expect(await open(repo, form, bin)).toEqual({ ok: true, at: date, number: 7 });

    // Under the same check, and only for the branch of this task.
    for (const err of [
      says('gritship/task-3', 'https://github.com/someone/thing/pull/7'),
      says('gritship/task-31', `${repo}/pull/7`),
      says('main', `${repo}/pull/7`),
    ]) {
      expect(await open(repo, form, gh({ err, code: 1 })), err).toMatchObject({
        ok: false,
        why: 'failed',
      });
    }
  });

  it('says why there is no pull request, with the first words of gh', async () => {
    const login =
      'To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.\n';
    expect(await open(repo, form, gh({ err: login, code: 4 }))).toEqual(
      not('access', 'To get started with GitHub CLI, please run: gh auth login'),
    );

    const none =
      'pull request create failed: GraphQL: No commits between main and gritship/task-3 (createPullRequest)\n';
    expect(await open(repo, form, gh({ err: none, code: 1 }))).toEqual(not('failed', none.trim()));
    // The page has no use for the account.
    const mail = await open(repo, form, gh({ err: 'no: ada@example.com\n', code: 1 }));
    expect(mail).toEqual(not('failed', 'no: [email]'));
    expect(await open(repo, form, gh({ code: 1 }))).toEqual(not('failed', null));
  });

  it('says so when gh is not on this Mac, or cannot be started', async () => {
    expect(await open(repo, form, null)).toEqual(not('tool', null));

    const bad = path.join(temp('gritship-gh-'), 'gh');
    fs.writeFileSync(bad, '#!/no/such/program\n', { mode: 0o755 });
    expect(await open(repo, form, bad)).toMatchObject({ ok: false, why: 'failed' });
    // git and gh take no such letter in a word, and node refuses it before it starts a program.
    const odd = await open(repo, { ...form, title: 'a\0b' }, gh());
    expect(odd).toMatchObject({ ok: false, why: 'failed' });
  });
});

describe('refusal', () => {
  it('reads from how gh ended why there is no pull request', () => {
    for (const [code, said, why] of [
      [4, '', 'access'],
      [
        1,
        'HTTP 401: Bad credentials (https://api.github.com/graphql)\nTry authenticating with:  gh auth login',
        'access',
      ],
      [
        1,
        'pull request create failed: GraphQL: Resource not accessible by personal access token (createPullRequest)',
        'access',
      ],
      [
        1,
        'pull request create failed: GraphQL: must be a collaborator (createPullRequest)',
        'access',
      ],
      [
        1,
        'pull request create failed: GraphQL: someone does not have the correct permissions to execute `CreatePullRequest` (createPullRequest)',
        'access',
      ],
      [
        1,
        "GraphQL: Could not resolve to a Repository with the name 'owner/thing'. (repository)",
        'access',
      ],
      [
        1,
        'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com',
        'offline',
      ],
      [
        1,
        'Post "https://api.github.com/graphql": dial tcp 140.82.112.6:443: connect: network is unreachable',
        'offline',
      ],
      [1, 'Post "https://api.github.com/graphql": net/http: TLS handshake timeout', 'offline'],
      [124, '', 'offline'],
      [
        1,
        'HTTP 403: API rate limit exceeded for user ID 1. (https://api.github.com/graphql)',
        'failed',
      ],
      [
        1,
        'pull request create failed: GraphQL: No commits between main and gritship/task-3 (createPullRequest)',
        'failed',
      ],
      [1, 'unknown flag: --body-file', 'failed'],
      // No other sign-in helps against these, and the first one says 403 as well.
      [
        1,
        'HTTP 403: You have triggered an abuse detection mechanism. Please wait a few minutes before you try again. (https://api.github.com/graphql)',
        'failed',
      ],
      [1, 'HTTP 429: Too Many Requests (https://api.github.com/graphql)', 'failed'],
      [1, 'HTTP 403: You have exceeded a secondary rate limit.', 'failed'],
    ] as const) {
      expect(refusal(code, said), said || String(code)).toBe(why);
    }
  });

  it('reads nothing into the name of the repo, which can hold any of those words', () => {
    for (const name of ['owner/saml-toolkit', 'owner/timeout', 'rate-limit/abuse', 'O/dial.tcp']) {
      for (const said of [
        `HTTP 422: Validation Failed (https://api.github.com/repos/${name}/pulls)`,
        `pull request create failed: GraphQL: No commits between main and ${name} (createPullRequest)`,
      ]) {
        expect(refusal(1, said), said).toBe('failed');
      }
      const gone = `GraphQL: Could not resolve to a Repository with the name '${name}'. (repository)`;
      expect(refusal(1, gone), gone).toBe('access');
    }
    // What GitHub says itself still counts.
    const organization = 'Resource protected by organization SAML enforcement. (createPullRequest)';
    expect(refusal(1, organization)).toBe('access');
  });
});

describe('find', () => {
  /** A folder with a file `gh` that can be run. It never is. */
  const holder = () => {
    const folder = temp('gritship-bin-');
    fs.writeFileSync(path.join(folder, 'gh'), '', { mode: 0o755 });
    return folder;
  };

  it('finds gh in the first folder that holds the program', () => {
    const [empty, one, two] = [temp('gritship-bin-'), holder(), holder()];
    // A folder of this name, and a file that cannot be run, are not the program.
    const folder = temp('gritship-bin-');
    fs.mkdirSync(path.join(folder, 'gh'));
    const text = temp('gritship-bin-');
    fs.writeFileSync(path.join(text, 'gh'), 'text', { mode: 0o644 });

    expect(find([empty, folder, text, one, two])).toBe(path.join(one, 'gh'));
    // As installers do: a link to the program.
    fs.symlinkSync(path.join(two, 'gh'), path.join(empty, 'gh'));
    expect(find([empty, one])).toBe(path.join(empty, 'gh'));
  });

  it('finds nothing where there is no gh, and never looks in a folder that has no full path', () => {
    const folder = holder();

    expect(find([])).toBeNull();
    expect(find([temp('gritship-bin-'), path.join(folder, 'gone')])).toBeNull();
    expect(find(['', '.', path.relative(process.cwd(), folder)])).toBeNull();
    expect(find([folder])).toBe(path.join(folder, 'gh'));
  });
});
