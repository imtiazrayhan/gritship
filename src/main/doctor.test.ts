// Stand-ins take the place of the programs: small scripts in a folder of their own.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beforeOne, look, type Mac } from './doctor';
import { oneOf, prepareOne } from './engine/one';
import { resumeOne } from './engine/start';

let home = '';
let bin = '';
let root = '';
beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-doctor-')));
  bin = path.join(home, 'bin');
  root = path.join(home, 'projects');
  fs.mkdirSync(bin);
  fs.mkdirSync(root);
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const program = (name: string, script: string) => {
  const file = path.join(bin, name);
  fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return file;
};
/** git with these settings. */
const git = (settings: Record<string, string>) =>
  program(
    'git',
    `case "$3" in\n${Object.entries(settings)
      .map(([key, value]) => `${key}) echo "${value}"; exit 0;;`)
      .join('\n')}\nesac\nexit 1`,
  );
const all = { 'user.name': 'Somebody', 'user.email': 'somebody@example.com' };
const signedIn = () => program('gh', 'exit 0');
/** node, and npm as the script that it is. */
const node = () => {
  program('node', 'exit 0');
  fs.writeFileSync(path.join(bin, 'npm-cli.js'), '');
  fs.symlinkSync(path.join(bin, 'npm-cli.js'), path.join(bin, 'npm'));
};
/** A project with a repo that holds these files. */
const project = (name: string, files: string[] = [], repo: string | null = 'r') => {
  const clone = path.join(root, name, 'repo');
  fs.mkdirSync(clone, { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(clone, file), '{}');
  const saved = {
    repo: repo && `https://github.com/somebody/${repo}`,
    site: repo ? null : 'https://example.com',
    added: '2026-01-01T00:00:00.000Z',
  };
  fs.writeFileSync(path.join(root, name, 'project.json'), JSON.stringify(saved));
};
const on = (more: Partial<Mac> = {}): Mac => ({
  dirs: [bin],
  xcode: program('xcode-select', 'exit 0'),
  free: () => Promise.resolve(50_000_000_000),
  ...more,
});
const texts = async (more?: Partial<Mac>) => (await look(root, on(more))).map(({ text }) => text);

describe('beforeOne', () => {
  beforeEach(() => {
    project('a', ['package-lock.json']);
    fs.writeFileSync(
      path.join(root, 'a', 'repo', 'package.json'),
      '{"scripts":{"test":"node --test"}}',
    );
    node();
  });

  it('keeps the goal and shows only the remaining Git commands on Resume', async () => {
    signedIn();
    git({});
    const folder = path.join(root, 'a');
    // Resume needs a real origin. Only the Git identity checks use the stand-in.
    const clone = path.join(folder, 'repo');
    const remote = path.join(home, 'remote');
    fs.renameSync(clone, remote);
    const run = (...args: string[]) => execFileSync('git', args, { cwd: remote, stdio: 'pipe' });
    run('init', '--quiet');
    run('add', '-A');
    run(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '-m',
      'Add a test command',
    );
    run('clone', '--quiet', remote, clone);

    const goal = 'Complete checkout';
    const io = {
      root,
      preflight: (clone: string) => beforeOne(clone, on()),
      read: { models: async () => null },
    };
    prepareOne(folder, goal);
    resumeOne('a', io);
    await vi.waitFor(() => expect(oneOf(folder)?.phase).toBe('stopped'));
    const email = 'git config --global user.email "you@example.com"';
    expect(oneOf(folder)?.detail.split('\n').slice(1)).toEqual([
      'git config --global user.name "Your Name"',
      email,
    ]);

    git({ 'user.name': 'Somebody' });
    resumeOne('a', io);
    await vi.waitFor(() => expect(oneOf(folder)?.phase).toBe('stopped'));
    expect(oneOf(folder)?.detail.split('\n').slice(1)).toEqual([email]);

    git(all);
    resumeOne('a', io);
    await vi.waitFor(() =>
      expect(oneOf(folder)).toMatchObject({
        goal,
        used: 0,
        detail: 'Connect an AI tool before investigating.',
      }),
    );
  });

  it('keeps the GitHub CLI access instructions when authentication fails', async () => {
    git(all);
    program('gh', 'exit 1');
    expect(await beforeOne(path.join(root, 'a', 'repo'), on())).toBe(
      'Verify GitHub CLI access on this Mac before starting.',
    );
  });
});

describe('look', () => {
  it('finds nothing when all is in place', async () => {
    git(all);
    signedIn();
    node();
    project('a', ['package.json', 'package-lock.json']);

    expect(await look(root, on())).toEqual([]);
  });

  it('asks for no git and no gh of somebody who has no repo here', async () => {
    expect(await look(root, on())).toEqual([]);
    project('example.com', [], null);
    expect(await look(root, on())).toEqual([]);
  });

  it('says that git is not there', async () => {
    signedIn();
    project('a');

    expect(await look(root, on())).toEqual([
      {
        text: expect.stringContaining('found no git on this Mac') as string,
        commands: ['xcode-select --install'],
      },
    ]);
  });

  it('does not start the git of macOS that would open a window', async () => {
    signedIn();
    project('a');
    const none = program('no-xcode', 'exit 2');

    // The git here is the real one, and it is not asked. The stand-ins come first: a Linux machine
    // can have a real gh beside that git.
    const found = await look(root, on({ dirs: [bin, '/usr/bin'], xcode: none }));
    expect(found.map(({ commands }) => commands)).toEqual([['xcode-select --install']]);
  });

  it('names what git has not to put on a commit, and nothing of what it has', async () => {
    signedIn();
    project('a');
    git({ 'user.name': 'Somebody' });
    const [one, ...rest] = await look(root, on());

    expect(rest).toEqual([]);
    expect(one?.text).toContain('git has no email to put on a commit');
    expect(one?.commands).toEqual(['git config --global user.email "you@example.com"']);
    expect(JSON.stringify(one)).not.toContain('Somebody');

    git({});
    expect((await look(root, on()))[0]?.commands).toHaveLength(2);
    // A setting that is there and empty is none.
    git({ ...all, 'user.name': '' });
    expect((await texts())[0]).toContain('git has no name to put');
  });

  it('tells a gh without a sign-in from one that cannot reach GitHub', async () => {
    git(all);
    project('a');
    expect((await texts())[0]).toContain('found no gh');

    for (const said of [
      'You are not logged into any GitHub hosts. To log in, run: gh auth login',
      'X Failed to log in to github.com account somebody (keyring)\n- The token in keyring is invalid.',
    ]) {
      program('gh', `printf '%s' '${said}' >&2; exit 1`);
      const [one, ...rest] = await look(root, on());
      expect(rest).toEqual([]);
      expect(one?.commands).toEqual(['gh auth login']);
      expect(one?.text).not.toContain('somebody');
    }
    program('gh', `echo 'X Timeout trying to log in to github.com account somebody' >&2; exit 1`);
    expect(await look(root, on())).toEqual([]);
  });

  it('names each manager that the repos ask for and this Mac has not, once', async () => {
    git(all);
    signedIn();
    project('a', ['package.json', 'pnpm-lock.yaml']);
    project('b', ['package.json', 'pnpm-lock.yaml']);
    project('c', ['package.json', 'bun.lock']);
    project('d', ['package.json', 'package-lock.json']);
    project('e', ['go.mod']);
    expect((await texts()).map((text) => /found no ([\w.]+)/.exec(text)?.[1])).toEqual(['Node.js']);

    node();
    const found = await look(root, on());
    expect(found.flatMap(({ commands }) => commands)).toEqual([
      'npm install --global pnpm',
      'npm install --global bun',
    ]);
  });

  it('says when the disk is almost full, also without a repo', async () => {
    expect(await texts({ free: () => Promise.resolve(1_900_000_000) })).toEqual([
      expect.stringContaining('Less than 2 GB is free'),
    ]);
    expect(await texts({ free: () => Promise.resolve(null) })).toEqual([]);
  });
});
