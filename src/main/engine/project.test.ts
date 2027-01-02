// Projects are made with the real git here. A folder on this disk stands in for GitHub.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exec, withScope } from './exec';
import { withCloneLock } from './git';
import { only } from './outer';
import {
  add,
  answers,
  gitRefusal,
  githubRemotes,
  list,
  newest,
  projectsRoot,
  refresh,
  remove,
  shown,
  target,
} from './project';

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

/** A stand-in for the repo on GitHub, with one commit by default. */
function origin(withCommit = true): string {
  const dir = temp('gritship-origin-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  // A developer's own setting must not ask for a key here.
  git('config', 'commit.gpgsign', 'false');
  // A commit would start a cleanup that goes on after it, and that writes into `.git/objects`.
  git('config', 'maintenance.auto', 'false');
  if (!withCommit) return dir;
  fs.writeFileSync(path.join(dir, 'README.md'), '# A product\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'first');
  return dir;
}

/** Puts one more commit on a stand-in for the repo on GitHub. */
function commit(dir: string, file: string, text: string): void {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  fs.writeFileSync(path.join(dir, file), text);
  git('add', '-A');
  git('commit', '--quiet', '-m', `change ${file}`);
}

/** A projects folder that does not exist yet, as on a Mac that never had a project. */
const freshRoot = () => path.join(temp('gritship-home-'), 'GritShip');

const drafts = (root: string) =>
  fs.existsSync(root) ? fs.readdirSync(root).filter((name) => name.startsWith('.')) : [];

const date = expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown as string;

describe('projectsRoot', () => {
  it('is no folder that a clone of this repo in the home folder would be', () => {
    // A Mac does not tell capital letters apart: ~/GritShip is ~/gritship, where a
    // contributor may well keep the code of the app.
    const inHome = path.relative(os.homedir(), projectsRoot);

    expect(inHome).toBe(path.join('.gritship', 'projects'));
  });
});

describe('shown', () => {
  it('writes a folder in the home folder with ~, and every other folder in full', () => {
    expect(shown('/Users/someone/.gritship/projects/thing', '/Users/someone')).toBe(
      '~/.gritship/projects/thing',
    );
    expect(shown('/Users/someone-else/thing', '/Users/someone')).toBe('/Users/someone-else/thing');
    expect(shown('/Volumes/disk/thing', '/Users/someone')).toBe('/Volumes/disk/thing');
  });
});

describe('target', () => {
  it('reads a GitHub repo in the forms that people paste', () => {
    const repo = { kind: 'repo', owner: 'Owner', repo: 'my.repo-1', ssh: false };

    for (const link of [
      'https://github.com/Owner/my.repo-1',
      'github.com/Owner/my.repo-1',
      '  https://www.github.com/Owner/my.repo-1/  ',
      'https://github.com/Owner/my.repo-1.git',
      'https://github.com/Owner/my.repo-1/tree/main/src?tab=readme#top',
    ]) {
      expect(target(link), link).toEqual(repo);
    }
    expect(target('git@github.com:Owner/my.repo-1.git')).toEqual({ ...repo, ssh: true });
    expect(target('ssh://git@github.com/Owner/my.repo-1')).toEqual({ ...repo, ssh: true });
    expect(target('ssh://git@github.com:22/Owner/my.repo-1.git')).toEqual({ ...repo, ssh: true });
  });

  it('rejects SSH URLs with an incomplete path or an unsupported port or host', () => {
    for (const link of [
      'ssh://git@github.com:22/Owner',
      'ssh://git@github.com:2222/repo',
      'ssh://git@github.com:2222/Owner/repo.git',
      'ssh://git@gitlab.com:22/Owner/repo.git',
    ]) {
      expect(target(link).kind, link).toBe('none');
    }
  });

  it('says so when a GitHub link names no repo', () => {
    expect(target('https://github.com/owner')).toEqual({ kind: 'none', why: 'account' });
    expect(target('github.com')).toEqual({ kind: 'none', why: 'account' });
  });

  it('lets no name through that could leave the projects folder or read as a command', () => {
    for (const link of [
      'https://github.com/owner/..',
      'https://github.com/owner/.',
      'https://github.com/owner/%2e%2e',
      'https://github.com/-owner/repo',
      'https://github.com/owner/repo;rm',
      'https://github.com/owner/$(id)',
      'git@github.com:owner/..',
      'git@github.com:owner/.',
      'git@github.com:owner/.git',
      'git@github.com:owner/--upload-pack=x',
      'git@github.com:../../etc/repo',
    ]) {
      expect(target(link).kind, link).toBe('none');
    }
  });

  it('says that a repo on another host does not work yet', () => {
    expect(target('https://gitlab.com/owner/repo')).toEqual({ kind: 'none', why: 'host' });
    expect(target('bitbucket.org/owner/repo')).toEqual({ kind: 'none', why: 'host' });
  });

  it('reads a website, with or without https in front', () => {
    expect(target('example.com')).toEqual({
      kind: 'site',
      url: 'https://example.com/',
      host: 'example.com',
      name: 'example.com',
    });
    expect(target('https://WWW.Example.com/shop?utm=1#top')).toEqual({
      kind: 'site',
      url: 'https://www.example.com/shop',
      host: 'example.com',
      name: 'example.com',
    });
    expect(target('http://example.com:8080')).toMatchObject({
      url: 'http://example.com:8080/',
      name: 'example.com-8080',
    });
  });

  it('refuses what is neither a repo nor a website on the internet', () => {
    for (const link of [
      '',
      '   ',
      'owner/repo',
      'my product',
      'localhost:3000',
      'http://127.0.0.1/',
      'http://0x7f.1/',
      'http://[::1]/',
      'ftp://example.com',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'mailto:someone@example.com',
      `https://example.com/${'a'.repeat(2000)}`,
      42,
      null,
      undefined,
      { link: 'example.com' },
    ]) {
      expect(target(link), String(link)).toEqual({ kind: 'none', why: 'link' });
    }
  });

  it('refuses a link with a sign-in in it', () => {
    expect(target('https://someone:secret@example.com')).toEqual({ kind: 'none', why: 'link' });
    expect(target('https://token@github.com/owner/repo')).toEqual({ kind: 'none', why: 'link' });
  });
});

describe('gitRefusal', () => {
  // The words of git 2.54 and of GitHub, copied from real runs.
  const lost =
    'fatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n';

  it('knows a repo that GitHub does not show', () => {
    const https =
      "remote: Repository not found.\nfatal: repository 'https://github.com/a/b.git/' not found\n";

    expect(gitRefusal(https)).toBe('access');
    expect(gitRefusal(`ERROR: Repository not found.\n${lost}`)).toBe('access');
    expect(gitRefusal(`git@github.com: Permission denied (publickey).\n${lost}`)).toBe('access');
    expect(
      gitRefusal(
        "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n",
      ),
    ).toBe('access');
    expect(gitRefusal(`fatal: '/no/such' does not appear to be a git repository\n${lost}`)).toBe(
      'access',
    );
  });

  it('knows a Mac that cannot reach GitHub', () => {
    const https =
      "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com\n";
    const ssh = `ssh: Could not resolve hostname github.com: nodename nor servname provided\n${lost}`;

    expect(gitRefusal(https)).toBe('offline');
    expect(gitRefusal(ssh)).toBe('offline');
    expect(gitRefusal(https + ssh)).toBe('offline');
    expect(gitRefusal('', true)).toBe('offline');
  });

  it('believes a clear no over a second way that only timed out', () => {
    const closed = 'remote: Repository not found.\n';
    const slow = `ssh: connect to host github.com port 22: Operation timed out\n${lost}`;

    expect(gitRefusal(closed + slow, true)).toBe('access');
  });

  it('gives no reason that it does not know', () => {
    expect(gitRefusal('fatal: early EOF\n')).toBe('failed');
    expect(gitRefusal('')).toBe('failed');
  });
});

describe('githubRemotes', () => {
  it('tries the way of the link first, and the other way after it', () => {
    const https = 'https://github.com/owner/repo.git';
    const ssh = 'git@github.com:owner/repo.git';

    expect(githubRemotes('owner', 'repo', false)).toEqual([https, ssh]);
    expect(githubRemotes('owner', 'repo', true)).toEqual([ssh, https]);
  });
});

describe('add', () => {
  it('clones a repo into a folder of its own and lists the project', async () => {
    const root = freshRoot();
    const from = origin();

    const added = await add('github.com/Owner/Thing', { root, remotes: () => [from] });

    const project = {
      name: 'thing',
      folder: path.join(root, 'thing'),
      repo: 'https://github.com/Owner/Thing',
      site: null,
      added: date,
    };
    expect(added).toEqual({ ok: true, project });
    expect(fs.readFileSync(path.join(root, 'thing/repo/README.md'), 'utf8')).toBe('# A product\n');
    expect(
      JSON.parse(fs.readFileSync(path.join(root, 'thing/project.json'), 'utf8')),
    ).toMatchObject({ repo: 'https://github.com/Owner/Thing', site: null });
    expect(fs.statSync(path.join(root, 'thing/project.json')).mode & 0o777).toBe(0o600);
    expect(list(root)).toEqual([project]);
    expect(drafts(root)).toEqual([]);
  });

  it('tells the remotes whether the link was an SSH link', async () => {
    const seen: unknown[] = [];
    const from = origin();
    const remotes = (...args: [string, string, boolean]) => {
      seen.push(args);
      return [from];
    };

    await add('git@github.com:owner/one.git', { root: freshRoot(), remotes });
    await add('https://github.com/owner/two', { root: freshRoot(), remotes });

    expect(seen).toEqual([
      ['owner', 'one', true],
      ['owner', 'two', false],
    ]);
  });

  it('takes the next address when the first one stays closed', async () => {
    const root = freshRoot();

    const added = await add('github.com/owner/thing', {
      root,
      remotes: () => ['/no/such/repo', origin()],
    });

    expect(added.ok).toBe(true);
    expect(fs.existsSync(path.join(root, 'thing/repo/.git'))).toBe(true);
  });

  it('does not add a repo twice, whatever the letters', async () => {
    const root = freshRoot();
    let asked = 0;
    const from = origin();
    const remotes = () => {
      asked++;
      return [from];
    };
    await add('github.com/Owner/Thing', { root, remotes });

    const again = await add('https://github.com/owner/thing.git', { root, remotes });

    expect(again).toEqual({ ok: false, why: 'exists', detail: 'thing' });
    expect(asked).toBe(1);
    expect(list(root)).toHaveLength(1);
  });

  it('puts the name of the owner in front when the short name is in use', async () => {
    const root = freshRoot();
    const remotes = () => [origin()];
    await add('github.com/first/thing', { root, remotes });

    const second = await add('github.com/Second/Thing', { root, remotes });

    expect(second).toMatchObject({ ok: true, project: { name: 'second-thing' } });
    expect(list(root).map((project) => project.name)).toEqual(['second-thing', 'thing']);
  });

  it('keeps both projects and names the one in the short folder', async () => {
    const root = freshRoot();
    const io = { root, remotes: () => [origin()], full: async () => false };
    await add('github.com/first/thing', io);
    await add('github.com/other/owner-thing', io);
    const original = list(root);

    const added = await add('github.com/owner/thing', io);

    expect(added).toEqual({ ok: false, why: 'shared-folder', detail: 'thing' });
    expect(list(root)).toEqual(original);
  });

  it('names Thing only when the disk treats thing as the same folder', async () => {
    const root = freshRoot();
    const short = path.join(root, 'thing');
    fs.mkdirSync(path.join(root, 'Thing'), { recursive: true });
    const saved = { repo: 'https://github.com/first/thing', site: null };
    fs.writeFileSync(path.join(root, 'Thing/project.json'), JSON.stringify(saved));
    fs.mkdirSync(path.join(root, 'owner-thing'));
    const sameFolder = fs.existsSync(short);
    if (!sameFolder) fs.mkdirSync(short);

    const added = await add('github.com/owner/thing', { root, remotes: () => [] });

    expect(added).toEqual(
      sameFolder
        ? { ok: false, why: 'shared-folder', detail: 'Thing' }
        : { ok: false, why: 'taken', detail: short },
    );
  });

  it('touches no folder that is there already', async () => {
    const root = freshRoot();
    fs.mkdirSync(path.join(root, 'thing'), { recursive: true });
    fs.mkdirSync(path.join(root, 'owner-thing'));
    fs.writeFileSync(path.join(root, 'thing/notes.txt'), 'mine');

    const added = await add('github.com/owner/thing', { root, remotes: () => [origin()] });

    expect(added).toEqual({ ok: false, why: 'taken', detail: path.join(root, 'thing') });
    expect(fs.readdirSync(path.join(root, 'thing'))).toEqual(['notes.txt']);
    expect(fs.readdirSync(path.join(root, 'owner-thing'))).toEqual([]);
  });

  it('gives a repo that starts with a dot a name that can be listed', async () => {
    const root = freshRoot();

    const added = await add('github.com/owner/.github', { root, remotes: () => [origin()] });

    expect(added).toMatchObject({ ok: true, project: { name: 'owner-.github' } });
    expect(list(root)).toHaveLength(1);
  });

  it('adds a previously empty repo once it has a first commit', async () => {
    const root = freshRoot();
    const from = origin(false);
    const io = { root, remotes: () => [from] };
    const link = 'github.com/owner/thing';

    expect(await add(link, io)).toEqual({ ok: false, why: 'empty', detail: null });
    expect(fs.existsSync(root)).toBe(false);

    commit(from, 'README.md', '# A product\n');

    expect(await add(link, io)).toMatchObject({ ok: true, project: { name: 'thing' } });
    expect(fs.readFileSync(path.join(root, 'thing/repo/README.md'), 'utf8')).toBe('# A product\n');
  });

  it('says that the repo is closed to this Mac, and makes no folder', async () => {
    const root = freshRoot();

    const added = await add('github.com/owner/private', {
      root,
      remotes: () => ['/no/such/repo', '/no/such/other'],
    });

    expect(added).toEqual({ ok: false, why: 'access', detail: null });
    expect(fs.existsSync(root)).toBe(false);
  });

  it('says why a clone failed, and not what git advises for a folder that is gone', async () => {
    const root = freshRoot();
    const from = origin();
    commit(from, '.gitattributes', '*.md filter=big\n');
    // As when Git LFS cannot fetch a file: git has the repo, and cannot write out its files.
    const settings = path.join(temp('gritship-git-'), 'gitconfig');
    fs.writeFileSync(settings, '[filter "big"]\n\tsmudge = false\n\trequired = true\n');
    vi.stubEnv('GIT_CONFIG_GLOBAL', settings);

    const added = await add('github.com/owner/thing', { root, remotes: () => [from] });

    expect(added).toMatchObject({ ok: false, why: 'failed' });
    expect(!added.ok && added.detail).toMatch(/^(?:fatal|error): .*filter/);
    expect(drafts(root)).toEqual([]);
  });

  it('clones nothing onto a disk that is almost full', async () => {
    const root = freshRoot();
    const io = { root, full: () => Promise.resolve(true) };

    const added = await add('github.com/owner/thing', { ...io, remotes: () => [origin()] });

    expect(added).toEqual({ ok: false, why: 'space', detail: null });
    expect(fs.existsSync(root) ? fs.readdirSync(root) : []).toEqual([]);
    // A website takes no space.
    const site = { ...io, reach: () => Promise.resolve(true) };
    expect(await add('example.com', site)).toMatchObject({ ok: true });
  });

  it('leaves nothing behind when the clone fails halfway', async () => {
    const root = freshRoot();
    const broken = origin();
    // The names of the branches are still there, so git finds the repo. Its content is not.
    fs.rmSync(path.join(broken, '.git/objects'), { recursive: true });
    fs.mkdirSync(path.join(broken, '.git/objects'));

    const added = await add('github.com/owner/thing', { root, remotes: () => [broken] });

    expect(added).toMatchObject({ ok: false, why: 'failed' });
    expect(added.ok === false && added.detail).toBeTruthy();
    expect(fs.readdirSync(root)).toEqual([]);
    expect(list(root)).toEqual([]);
  });

  // `core.hooksPath` can be the name of a folder in each repo. The hooks in it are then code of the
  // repo, and git would run them outside the sandbox as soon as the project is added.
  it('runs no hook of the repo, and none of the owner, when it clones', async () => {
    const from = origin();
    const ran = path.join(temp('gritship-ran-'), 'ran');
    fs.mkdirSync(path.join(from, '.githooks'));
    commit(from, '.githooks/post-checkout', `#!/bin/sh\necho ran > '${ran}'\nexit 1\n`);
    fs.chmodSync(path.join(from, '.githooks/post-checkout'), 0o755);
    commit(from, 'README.md', '# A product with hooks\n');
    const settings = path.join(temp('gritship-git-'), 'gitconfig');
    fs.writeFileSync(settings, '[core]\n\thooksPath = .githooks\n');
    vi.stubEnv('GIT_CONFIG_GLOBAL', settings);

    const added = await add('github.com/owner/thing', {
      root: freshRoot(),
      remotes: () => [from],
    });

    expect(fs.existsSync(ran)).toBe(false);
    expect(added.ok).toBe(true);
  });

  it('adds a website that answers', async () => {
    const root = freshRoot();
    const asked: string[] = [];
    const reach = async (url: string) => {
      asked.push(url);
      return true;
    };

    const added = await add('www.example.com/shop?x=1', { root, reach });

    const project = {
      name: 'example.com',
      folder: path.join(root, 'example.com'),
      repo: null,
      site: 'https://www.example.com/shop',
      added: date,
    };
    expect(added).toEqual({ ok: true, project });
    expect(asked).toEqual(['https://www.example.com/shop']);
    expect(list(root)).toEqual([project]);
    expect(fs.readdirSync(path.join(root, 'example.com'))).toEqual(['project.json']);
  });

  it('refuses a website whose encoded address is too long without creating a folder', async () => {
    const root = freshRoot();
    const link = `example.com/${'界'.repeat(225)}`;

    const added = await add(link, { root, reach: async () => true });

    expect(added).toEqual({ ok: false, why: 'link', detail: null });
    expect(fs.existsSync(root)).toBe(false);
  });

  it('lists a Unicode website address that encodes to exactly 2000 characters', async () => {
    const root = freshRoot();
    const link = `example.com/${'界'.repeat(220)}`;

    const added = await add(link, { root, reach: async () => true });

    if (!added.ok) throw new Error(added.why);
    expect(added.project.site).toBe(`https://example.com/${'%E7%95%8C'.repeat(220)}`);
    expect(list(root)).toEqual([added.project]);
  });

  it('does not add a website that gives no answer', async () => {
    const root = freshRoot();

    const added = await add('exmaple.com', { root, reach: async () => false });

    expect(added).toEqual({ ok: false, why: 'silent', detail: 'exmaple.com' });
    expect(fs.existsSync(root)).toBe(false);
  });

  it('adds no website with a name that no computer of the internet has, and asks for none', async () => {
    const root = freshRoot();
    const asked: string[] = [];
    const reach = async (url: string) => asked.push(url) > 0;

    for (const link of [
      'http://app.localhost:3000/',
      'https://nas.local/',
      'https://metadata.google.internal/',
      'https://router.home.arpa/',
    ]) {
      expect(await add(link, { root, reach }), link).toMatchObject({ ok: false, why: 'link' });
    }

    expect(asked).toEqual([]);
    expect(fs.existsSync(root)).toBe(false);
  });

  it('does not add a website twice, and takes no folder of another project', async () => {
    const root = freshRoot();
    const reach = async () => true;
    await add('example.com', { root, reach });
    const original = list(root);
    const folder = path.join(root, 'example.com');
    const file = path.join(folder, 'project.json');
    const saved = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'mine');

    expect(await add('https://example.com/', { root, reach })).toEqual({
      ok: false,
      why: 'exists',
      detail: 'example.com',
    });
    expect(await add('example.com/other', { root, reach })).toEqual({
      ok: false,
      why: 'shared-folder',
      detail: 'example.com',
    });
    expect(list(root)).toEqual(original);
    expect(fs.readFileSync(file, 'utf8')).toBe(saved);
    expect(fs.readFileSync(path.join(folder, 'notes.txt'), 'utf8')).toBe('mine');
  });

  it('names Example.com only when the disk treats example.com as the same folder', async () => {
    const root = freshRoot();
    const folder = path.join(root, 'example.com');
    fs.mkdirSync(path.join(root, 'Example.com'), { recursive: true });
    const file = path.join(root, 'Example.com/project.json');
    const saved = JSON.stringify({ repo: null, site: 'https://example.com/' });
    fs.writeFileSync(file, saved);
    const sameFolder = fs.existsSync(folder);
    if (!sameFolder) fs.mkdirSync(folder);
    const original = list(root);

    const added = await add('https://example.com/other', { root, reach: async () => true });

    expect(added).toEqual(
      sameFolder
        ? { ok: false, why: 'shared-folder', detail: 'Example.com' }
        : { ok: false, why: 'taken', detail: folder },
    );
    expect(list(root)).toEqual(original);
    expect(fs.readFileSync(file, 'utf8')).toBe(saved);
  });

  it('names the folder in the way of a website when it is not a project', async () => {
    const root = freshRoot();
    const folder = path.join(root, 'example.com');
    fs.mkdirSync(folder, { recursive: true });

    const added = await add('example.com/other', { root, reach: async () => true });

    expect(added).toEqual({ ok: false, why: 'taken', detail: folder });
  });

  it('refuses a bad link before it does anything', async () => {
    const root = freshRoot();
    const never = () => {
      throw new Error('must not be asked');
    };

    expect(await add(42, { root, remotes: never, reach: never })).toEqual({
      ok: false,
      why: 'link',
      detail: null,
    });
    expect(await add('gitlab.com/a/b', { root, remotes: never })).toMatchObject({ why: 'host' });
    expect(fs.existsSync(root)).toBe(false);
  });

  it('adds one project at a time', async () => {
    const root = freshRoot();
    let answer: (there: boolean) => void = () => {};
    const slow = () => new Promise<boolean>((resolve) => (answer = resolve));

    const first = add('example.com', { root, reach: slow });
    const second = await add('example.org', { root, reach: async () => true });
    answer(true);

    expect(second).toEqual({ ok: false, why: 'busy', detail: null });
    expect(await first).toMatchObject({ ok: true });
    expect(await add('example.org', { root, reach: async () => true })).toMatchObject({ ok: true });
  });

  it('says what went wrong when a step breaks, and can go on after it', async () => {
    const root = freshRoot();
    const breaks = async () => {
      throw new Error('the network card fell out');
    };

    const added = await add('example.com', { root, reach: breaks });

    expect(added).toEqual({ ok: false, why: 'failed', detail: 'the network card fell out' });
    expect(await add('example.com', { root, reach: async () => true })).toMatchObject({ ok: true });
  });
});

describe('refresh', () => {
  /** A code project as `add` makes it: the stand-in for its repo on GitHub, and the clone. */
  async function cloned() {
    const root = freshRoot();
    const from = origin();
    await add('github.com/owner/thing', { root, remotes: () => [from] });
    return { from, clone: path.join(root, 'thing/repo') };
  }
  const readme = (dir: string) => fs.readFileSync(path.join(dir, 'README.md'), 'utf8');

  // git that is ended while it sets the files leaves its lock behind: a stop, the time limit and
  // a quit of the app all end it that way. Each later refresh would fail on that file for good.
  it('takes away the lock that a git left which was ended long ago, and goes on', async () => {
    const { from, clone } = await cloned();
    commit(from, 'README.md', '# A product, changed\n');
    const lock = path.join(clone, '.git', 'index.lock');
    fs.writeFileSync(lock, '');
    // Older than any git that GritShip lets run on the files of the clone.
    const before = new Date(Date.now() - 10 * 60_000);
    fs.utimesSync(lock, before, before);

    expect(await refresh(clone)).toBeNull();

    expect(readme(clone)).toBe('# A product, changed\n');
    expect(fs.existsSync(lock)).toBe(false);
  });

  it('leaves a lock that is new: a git can be at work in the clone', async () => {
    const { from, clone } = await cloned();
    commit(from, 'README.md', '# A product, changed\n');
    const lock = path.join(clone, '.git', 'index.lock');
    fs.writeFileSync(lock, '');

    expect(await refresh(clone)).toMatch(/index\.lock/);

    expect(readme(clone)).toBe('# A product\n');
    expect(fs.existsSync(lock)).toBe(true);
  });

  it('sets a file back that was changed in the clone', async () => {
    const { clone } = await cloned();
    fs.writeFileSync(path.join(clone, 'README.md'), 'changed here\n');

    expect(await refresh(clone)).toBeNull();

    expect(readme(clone)).toBe('# A product\n');
  });

  // git that is ended while it sets the files has written some of them, and its list does not name
  // them. No later git takes such a file away when the repo does not have it any more.
  it('takes away a file that the repo does not have', async () => {
    const { from, clone } = await cloned();
    commit(from, '.gitignore', 'dist/\n');
    fs.writeFileSync(path.join(clone, 'left.md'), 'of a state that is gone\n');
    fs.mkdirSync(path.join(clone, 'dist'));
    fs.writeFileSync(path.join(clone, 'dist', 'left.js'), 'of a state that is gone\n');

    expect(await refresh(clone)).toBeNull();

    expect(fs.readdirSync(clone).sort()).toEqual(['.git', '.gitignore', 'README.md']);
  });

  it('gives a second request for the same clone the refresh that is going on', async () => {
    const { from, clone } = await cloned();
    const other = await cloned();
    commit(from, 'NEW.md', 'new\n');

    // Two agents that begin in the same moment. Each alone would set the files of the clone,
    // and git lets only one program at a time do that.
    const one = refresh(clone);
    const two = refresh(clone);
    const third = refresh(other.clone);

    expect(two).toBe(one);
    // Another clone has a refresh of its own.
    expect(third).not.toBe(one);
    expect(await Promise.all([one, two, third])).toEqual([null, null, null]);
    expect(fs.readFileSync(path.join(clone, 'NEW.md'), 'utf8')).toBe('new\n');

    // A request after it is a new refresh, which sees what the repo got since.
    commit(from, 'NEWER.md', 'newer\n');
    expect(await refresh(clone)).toBeNull();
    expect(fs.readFileSync(path.join(clone, 'NEWER.md'), 'utf8')).toBe('newer\n');
  });

  // Forge fetches into the same clone. Of two fetches at once, one empties the file that says what
  // the other one got, and that one then cannot name it.
  it('waits for the work of Forge on the same clone, and not for work on another', async () => {
    const { from, clone } = await cloned();
    const other = await cloned();
    commit(from, 'NEW.md', 'new\n');
    let end = () => {};
    const forge = withCloneLock(clone, () => new Promise<void>((done) => (end = done)));

    const waits = refresh(clone);
    // Another clone is brought up to date three times meanwhile, which takes longer than once.
    for (let times = 0; times < 3; times++) expect(await refresh(other.clone)).toBeNull();
    expect(fs.existsSync(path.join(clone, 'NEW.md'))).toBe(false);
    end();

    await forge;
    expect(await waits).toBeNull();
    expect(fs.readFileSync(path.join(clone, 'NEW.md'), 'utf8')).toBe('new\n');
  });

  it('fails neither one when an agent and Forge fetch at the same time', async () => {
    const { clone } = await cloned();
    const said: unknown[] = [];

    // The second one begins a little later each time, so that it meets each step of the first.
    for (let late = 0; late < 60; late += 4) {
      const agent = refresh(clone);
      await new Promise((done) => setTimeout(done, late));
      const forge = withCloneLock(clone, () => newest(clone));
      said.push(await agent, (await forge).ok);
    }

    expect(new Set(said)).toEqual(new Set([null, true]));
  });

  it('follows a repo whose history was written anew, or whose main branch got another name', async () => {
    const { from, clone } = await cloned();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: from, stdio: 'pipe' });

    fs.writeFileSync(path.join(from, 'README.md'), '# Another start\n');
    git('add', '-A');
    git('commit', '--quiet', '--amend', '-m', 'first, again');
    expect(await refresh(clone)).toBeNull();
    expect(readme(clone)).toBe('# Another start\n');

    git('branch', '-m', 'trunk');
    commit(from, 'README.md', '# On the trunk\n');
    expect(await refresh(clone)).toBeNull();
    expect(readme(clone)).toBe('# On the trunk\n');
  });

  it('says in the words of git why it could not, and leaves the clone as it was', async () => {
    const { from, clone } = await cloned();
    // One fetch that worked: what it left in the clone must not pass for a new one.
    expect(await refresh(clone)).toBeNull();
    fs.rmSync(from, { recursive: true, force: true });

    const said = await refresh(clone);

    // The line of git that names the fault, not the advice that git prints after it.
    expect(said).toMatch(/^fatal: .*repository/);
    expect(said?.length).toBeLessThanOrEqual(200);
    expect(readme(clone)).toBe('# A product\n');
  });

  it('touches no repo above the folder when the folder is no clone', async () => {
    // The work of a user: a clone with a change that is not committed, and a plain folder in it.
    const theirs = path.join(temp('gritship-theirs-'), 'work');
    execFileSync('git', ['clone', '--quiet', origin(), theirs], { stdio: 'pipe' });
    fs.writeFileSync(path.join(theirs, 'README.md'), 'not committed yet\n');
    const inner = path.join(theirs, 'repo');
    fs.mkdirSync(inner);

    expect(await refresh(inner)).toMatch(/not a git repository/i);

    expect(readme(theirs)).toBe('not committed yet\n');
  });

  it('names the newest commit of the repo without a change to the folder of the clone', async () => {
    const { from, clone } = await cloned();
    const head = (dir: string) =>
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
    const before = head(clone);
    commit(from, 'NEW.md', 'new\n');
    fs.writeFileSync(path.join(clone, 'README.md'), 'changed here\n');

    const got = await newest(clone);

    expect(got).toEqual({ ok: true, commit: head(from) });
    expect(head(from)).not.toBe(before);
    // The folder is as it was: the same commit, the changed file, and no new file.
    expect(head(clone)).toBe(before);
    expect(readme(clone)).toBe('changed here\n');
    expect(fs.existsSync(path.join(clone, 'NEW.md'))).toBe(false);
  });
});

describe('list', () => {
  it('leaves out folders that are no project', async () => {
    const root = freshRoot();
    await add('example.com', { root, reach: async () => true });
    fs.mkdirSync(path.join(root, 'my-own-folder'));
    fs.mkdirSync(path.join(root, '.adding-abc'));
    fs.writeFileSync(path.join(root, '.adding-abc/project.json'), '{"site":"https://b.example/"}');
    fs.mkdirSync(path.join(root, 'broken'));
    fs.writeFileSync(path.join(root, 'broken/project.json'), 'not json');
    fs.writeFileSync(path.join(root, 'a-file'), '');

    expect(list(root).map((project) => project.name)).toEqual(['example.com']);
  });

  it("keeps a project with a name of the user's own network, which an earlier version added", () => {
    const root = freshRoot();
    fs.mkdirSync(path.join(root, 'nas.local'), { recursive: true });
    const saved = { repo: null, site: 'https://nas.local/' };
    fs.writeFileSync(path.join(root, 'nas.local', 'project.json'), JSON.stringify(saved));

    expect(list(root)).toMatchObject([{ name: 'nas.local', site: 'https://nas.local/' }]);
  });

  it('trusts an address in project.json only in the form that the app writes', () => {
    const root = freshRoot();
    const write = (name: string, saved: unknown) => {
      fs.mkdirSync(path.join(root, name), { recursive: true });
      fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(saved));
    };
    write('good', { repo: 'https://github.com/owner/good', site: 'https://good.example/' });
    write('elsewhere', { repo: 'https://evil.example/owner/repo', site: null });
    write('signed', { repo: null, site: 'https://user:pass@example.com/' });
    write('script', { repo: null, site: 'javascript:alert(1)' });
    write('half', { repo: 'https://github.com/owner/half.git', site: 'https://half.example/' });
    write('list', ['https://github.com/owner/list']);

    expect(list(root)).toEqual([
      {
        name: 'good',
        folder: path.join(root, 'good'),
        repo: 'https://github.com/owner/good',
        site: 'https://good.example/',
      },
      { name: 'half', folder: path.join(root, 'half'), repo: null, site: 'https://half.example/' },
    ]);
  });
});

describe('what else a new project gets', () => {
  it('is in the folder before that has its name, so nobody sees a project without it', async () => {
    const root = freshRoot();
    const seen: string[][] = [];
    const prepare = (folder: string) => {
      seen.push(list(root).map(({ name }) => name));
      fs.writeFileSync(path.join(folder, 'more.json'), '{}');
    };

    expect(await add('example.com', { root, reach: async () => true, prepare })).toMatchObject({
      ok: true,
    });

    expect(seen).toEqual([[]]);
    expect(fs.existsSync(path.join(root, 'example.com', 'more.json'))).toBe(true);
  });

  it('keeps a link from becoming a project when it cannot be written', async () => {
    const root = freshRoot();
    const prepare = () => {
      throw new Error('The disk is full.');
    };

    expect(await add('example.com', { root, reach: async () => true, prepare })).toEqual({
      ok: false,
      why: 'failed',
      detail: 'The disk is full.',
    });

    expect(list(root)).toEqual([]);
    expect(drafts(root)).toEqual([]);
  });
});

describe('when a project was added', () => {
  it('is known from the moment when it is added, as project.json has it', async () => {
    const root = freshRoot();
    const added = await add('example.com', { root, reach: async () => true });
    if (!added.ok) throw new Error(added.why);
    const file = path.join(root, 'example.com', 'project.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(added.project.added).toBe(saved['added']);
    expect(list(root)).toEqual([added.project]);
    // Nothing else of the file reaches the page.
    fs.writeFileSync(file, JSON.stringify({ ...saved, note: 'by hand', folder: '/etc' }));
    expect(list(root)).toEqual([added.project]);
  });

  it('is left out when the folder does not say it, and the project is there all the same', () => {
    const root = freshRoot();
    const site = 'https://example.com/';
    const folder = path.join(root, 'example.com');
    fs.mkdirSync(folder, { recursive: true });
    const project = { name: 'example.com', folder, repo: null, site };
    for (const added of [undefined, null, '', 'last week', 7, { at: '2026-12-20T08:00:00.000Z' }]) {
      fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify({ site, added }));
      const [one] = list(root);
      expect(one, String(added)).toEqual(project);
      expect(one).not.toHaveProperty('added');
    }
    const added = '2026-12-20T08:00:00.000Z';
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify({ site, added }));
    expect(list(root)).toEqual([{ ...project, added }]);
  });
});

// GritShip runs the checks of a project shut in, and its own are such checks. These tests need a
// port, and one can be opened there only when the Mac says which ports are taken.
const online = await new Promise<boolean>((resolve) => {
  const probe = http.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(0, '127.0.0.1', () => probe.close(() => resolve(true)));
});

describe.skipIf(!online)('answers', () => {
  const serve = async (status: number) => {
    const server = http.createServer((_request, response) => {
      response.writeHead(status).end('x');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
  };

  it('counts every answer of a website, also a refusal', async () => {
    const fine = await serve(200);
    const refuses = await serve(403);

    expect(await answers(fine.url, 2000, only(fine.url))).toBe(true);
    expect(await answers(refuses.url, 2000, only(refuses.url))).toBe(true);

    fine.close();
    refuses.close();
  });

  it('says no when nothing answers', async () => {
    const gone = await serve(200);
    gone.close();

    expect(await answers(gone.url, 2000, only(gone.url))).toBe(false);
    expect(await answers('https://no-such-host.invalid/', 2000)).toBe(false);
  });

  it('asks no program of this Mac, also when a name leads there', async () => {
    const asked: string[] = [];
    const server = http.createServer((request, response) => {
      asked.push(request.url ?? '');
      response.end('x');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };

    expect(await answers(`http://127.0.0.1:${port}/`, 2000)).toBe(false);
    expect(await answers(`http://localhost:${port}/`, 2000)).toBe(false);
    expect(asked).toEqual([]);

    server.close();
  });
});

describe('remove', () => {
  it('deletes only the named project folder and refuses unknown or traversal paths', async () => {
    const root = freshRoot();
    await add('example.com', { root, reach: async () => true });
    await add('example.org', { root, reach: async () => true });

    expect((await remove('../other', root)).ok).toBe(false);
    expect((await remove('missing', root)).ok).toBe(false);
    expect((await remove('', root)).ok).toBe(false);

    expect(await remove('example.com', root)).toEqual({ ok: true });
    expect(list(root).map((p) => p.name)).toEqual(['example.org']);
    expect(fs.existsSync(path.join(root, 'example.com'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'example.org'))).toBe(true);
  });

  // A tool gets a moment to end when it is told to. What it writes in that moment made a part of
  // the folder anew, and then the project could not be added again.
  it('leaves nothing behind when an agent still writes into the project', async () => {
    const root = freshRoot();
    await add('example.com', { root, reach: async () => true });
    const folder = path.join(root, 'example.com');
    const running = withScope('example.com', () =>
      exec(
        '/bin/sh',
        [
          '-c',
          `trap 'end=1' TERM; echo > "$0/ready"; n=0; while [ $n -lt 8 ]; do mkdir -p "$0/clone/$n"; sleep 0.05; [ -z "$end" ] || n=$((n+1)); done`,
          folder,
        ],
        { soft: true },
      ),
    );
    while (!fs.existsSync(path.join(folder, 'ready'))) await new Promise((r) => setTimeout(r, 10));

    const removing = remove('example.com', root);
    // From the first moment on no agent finds it.
    expect(list(root)).toEqual([]);
    expect(await removing).toEqual({ ok: true });
    await running;

    expect(fs.readdirSync(root)).toEqual([]);
    expect((await add('example.com', { root, reach: async () => true })).ok).toBe(true);
  });

  it('does not touch a project that got the name again meanwhile', async () => {
    const root = freshRoot();
    await add('example.com', { root, reach: async () => true });
    const running = withScope('example.com', () =>
      exec('/bin/sh', ['-c', 'trap "" TERM; sleep 0.3'], { soft: true, grace: 400 }),
    );

    const removing = remove('example.com', root);
    expect((await add('example.com', { root, reach: async () => true })).ok).toBe(true);
    expect(await removing).toEqual({ ok: true });
    await running;

    expect(list(root).map(({ name }) => name)).toEqual(['example.com']);
  });
});
