// The real git is started here, on repos in temporary folders.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentScope, withScope } from './exec';
import { git, inClone, withCloneLock } from './git';

const made: string[] = [];
const temp = (name: string) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Gives git the settings of a user, with a name for commits. */
function owner(more = ''): void {
  const file = path.join(temp('gritship-git-'), 'gitconfig');
  fs.writeFileSync(file, `[user]\n\tname = Ada Owner\n\temail = ada@example.com\n${more}`);
  vi.stubEnv('GIT_CONFIG_GLOBAL', file);
}

/** A repo with one commit. */
function repo(): string {
  const dir = temp('gritship-repo-');
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  run('init', '--quiet');
  run('config', 'maintenance.auto', 'false');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  run('add', '-A');
  run('commit', '--quiet', '-m', 'first');
  return dir;
}

/** What a shell that git starts has in its environment. */
const seen = async (names: string, how?: Parameters<typeof git>[2]) =>
  (await git(['-c', `alias.seen=!echo ${names}`, 'seen'], 30_000, how)).out.trim();

describe('git', () => {
  it('is started in one place', () => {
    const main = fileURLToPath(new URL('..', import.meta.url));
    const starts = fs
      .readdirSync(main, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => /exec\(\s*'git'/.test(fs.readFileSync(path.join(main, file), 'utf8')));

    expect(starts).toEqual(['engine/git.ts']);
  });

  // What git says decides what the owner is told, and only its English words are known here.
  it('says in English what went wrong, whatever the language of the Mac', async () => {
    vi.stubEnv('LANG', 'de_DE.UTF-8');
    vi.stubEnv('LC_ALL', 'de_DE.UTF-8');
    vi.stubEnv('LANGUAGE', 'de');

    const did = await git(['ls-remote', path.join(temp('gritship-none-'), 'none')], 30_000);

    expect(did.code).not.toBe(0);
    expect(did.err).toMatch(/^fatal: /);
    // The letters that a hook of the owner can print stay the ones of their Mac.
    expect(await seen('$LC_ALL')).toBe('de_DE.UTF-8');
  });

  it('opens no window to ask for a sign-in', async () => {
    vi.stubEnv('GCM_INTERACTIVE', 'always');

    expect(await seen('$GCM_INTERACTIVE $GIT_TERMINAL_PROMPT')).toBe('never 0');
  });

  // The app can be started from a hook, or from `git rebase --exec`. git then names its own repo
  // in the environment, and that would win over what GritShip works on.
  it('works on the repo that it is told, also when another git started the app', async () => {
    owner();
    const theirs = repo();
    const ours = repo();
    const index = path.join(theirs, '.git', 'index');
    const before = fs.readFileSync(index);
    fs.writeFileSync(path.join(ours, 'b.txt'), 'two\n');
    vi.stubEnv('GIT_DIR', path.join(theirs, '.git'));
    vi.stubEnv('GIT_WORK_TREE', theirs);
    vi.stubEnv('GIT_INDEX_FILE', index);

    expect((await inClone(ours, ['add', '-A'])).code).toBe(0);

    expect(fs.readFileSync(index).equals(before)).toBe(true);
    expect((await inClone(ours, ['ls-files'])).out).toBe('a.txt\nb.txt\n');
    // An index that GritShip itself names counts.
    const own = path.join(temp('gritship-index-'), 'index');
    const listed = await inClone(ours, ['ls-files'], 30_000, { env: { GIT_INDEX_FILE: own } });
    expect(listed.out).toBe('');
  });

  it('leaves no program behind that watches the files, as the settings of the owner can ask', async () => {
    owner();
    const dir = repo();
    // Enabled after `repo()` so setup does not start a daemon that fails to stop when the
    // temporary folder path exceeds macOS's 103-byte Unix socket limit.
    owner('[core]\n\tfsmonitor = true\n');
    try {
      expect((await inClone(dir, ['config', '--get', 'core.fsmonitor'])).out.trim()).toBe('false');
      await inClone(dir, ['add', '-A']);
      await inClone(dir, ['commit', '--quiet', '--allow-empty', '-m', 'second']);

      // It ends with 0 only while such a program runs for the folder.
      expect(spawnSync('git', ['fsmonitor--daemon', 'status'], { cwd: dir }).status).not.toBe(0);
    } finally {
      spawnSync('git', ['fsmonitor--daemon', 'stop'], { cwd: dir, stdio: 'ignore' });
    }
  });

  it('runs the hooks of the owner for a commit and a push, and for nothing else', async () => {
    const hooks = temp('gritship-hooks-');
    const ran = path.join(hooks, 'ran');
    const all = ['pre-commit', 'pre-push', 'post-checkout', 'reference-transaction'];
    for (const name of all) {
      fs.writeFileSync(path.join(hooks, name), `#!/bin/sh\necho ${name} >> '${ran}'\n`);
      fs.chmodSync(path.join(hooks, name), 0o755);
    }
    owner();
    const dir = repo();
    const to = temp('gritship-bare-');
    execFileSync('git', ['init', '--quiet', '--bare', to], { stdio: 'pipe' });
    owner(`[core]\n\thooksPath = ${hooks}\n`);

    await inClone(dir, ['update-ref', 'refs/test/one', 'HEAD']);
    await inClone(dir, ['checkout', '--quiet', '-b', 'other']);
    expect(fs.existsSync(ran)).toBe(false);

    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    await inClone(dir, ['add', '-A']);
    expect((await inClone(dir, ['commit', '--quiet', '-m', 'second'])).code).toBe(0);
    expect((await inClone(dir, ['push', '--quiet', to, 'other'])).code).toBe(0);
    const names = fs.readFileSync(ran, 'utf8').split('\n');
    expect(names).toContain('pre-commit');
    expect(names).toContain('pre-push');
  });

  // git-lfs puts its hooks into the clone while git checks files out, and a push without them
  // leaves the large files of a change behind.
  it('names the hooks of the clone itself for every other command', async () => {
    owner('[core]\n\thooksPath = /somewhere/else\n');
    const dir = repo();

    const said = await inClone(dir, ['rev-parse', '--git-path', 'hooks']);

    expect(said.out.trim()).toBe(path.join(dir, '.git', 'hooks'));
  });

  it('takes no setting of the owner for a plain copy', async () => {
    owner('[test]\n\tone = theirs\n');
    const read = ['config', '--get', 'test.one'];
    expect((await git(read, 30_000)).out.trim()).toBe('theirs');
    expect((await git(read, 30_000, { plain: true })).code).toBe(1);

    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', 'test.one');
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'theirs too');
    expect((await git(read, 30_000)).out.trim()).toBe('theirs too');
    expect((await git(read, 30_000, { plain: true })).code).toBe(1);
  });
});

describe('withCloneLock', () => {
  /** Work that says when it began and ended. */
  const work =
    (order: string[], name: string, fails = false) =>
    async () => {
      order.push(`${name} begins in ${currentScope() ?? 'none'}`);
      await new Promise((done) => setTimeout(done, 5));
      order.push(`${name} ends`);
      if (fails) throw new Error(name);
      return name;
    };

  it('does one piece of work after the other on a clone, each in the scope of the one who asked', async () => {
    const order: string[] = [];
    const all = await Promise.allSettled([
      withScope('one', () => withCloneLock('/clone', work(order, 'a', true))),
      withScope('two', () => withCloneLock('/clone', work(order, 'b'))),
      withCloneLock('/clone', work(order, 'c')),
    ]);

    expect(order).toEqual([
      ...['a begins in one', 'a ends'],
      ...['b begins in two', 'b ends'],
      ...['c begins in none', 'c ends'],
    ]);
    // Only the one that failed hears of it.
    expect(all.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  });

  it('lets work on another clone go on beside it', async () => {
    const order: string[] = [];
    await Promise.all([
      withCloneLock('/clone', work(order, 'a')),
      withCloneLock('/other', work(order, 'b')),
    ]);

    expect(order.slice(0, 2)).toEqual(['a begins in none', 'b begins in none']);
  });
});
