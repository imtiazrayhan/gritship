import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stand } from '../../test/stand';
import { foldersIn, takePath } from './terminal';

/** What a shell prints when its PATH is `list`, with `before` and `after` around it. */
const printed = (list: string, before = '', after = '') =>
  `${before}<gritship-path>${list}</gritship-path>${after}`;

describe('foldersIn', () => {
  it('reads the folders between the two marks, in their order', () => {
    expect(foldersIn(printed('/Users/someone/tools:/usr/bin:/bin'))).toEqual([
      '/Users/someone/tools',
      '/usr/bin',
      '/bin',
    ]);
  });

  it('is not misled by what a startup file prints', () => {
    expect(
      foldersIn(printed('/a:/b', 'Welcome back! PATH=/wrong:/also/wrong\n', '\n/bye:/bye\n')),
    ).toEqual(['/a', '/b']);
  });

  it('reads the last marks when the shell also prints the command that it runs', () => {
    expect(foldersIn(printed('$PATH', '+ printf ', '\n') + printed('/a:/b'))).toEqual(['/a', '/b']);
  });

  it('keeps only folders with a full path', () => {
    // An empty name and a dot both mean the folder in which a program happens to run, such as
    // the clone of a repo.
    expect(foldersIn(printed(':.:bin:~/bin:$HOME/bin:./x:/a:'))).toEqual(['/a']);
    expect(foldersIn(printed('/a\n/b:/c\u0007:/d'))).toEqual(['/d']);
  });

  it('finds nothing where the marks are missing or stand the wrong way round', () => {
    for (const text of [
      '',
      '/a:/b',
      '<gritship-path>/a:/b',
      '/a:/b</gritship-path>',
      '</gritship-path>/a<gritship-path>',
      printed(''),
    ]) {
      expect(foldersIn(text), text).toEqual([]);
    }
  });
});

describe('takePath', () => {
  const finder = '/usr/bin:/bin:/usr/sbin:/sbin';
  let home: string;
  beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-terminal-')));
    vi.stubEnv('HOME', home);
    vi.stubEnv('ZDOTDIR', undefined);
    vi.stubEnv('PATH', finder);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });
  /** Writes a program that stands in for the shell of the user. */
  const shell = (script: string) => {
    const file = path.join(home, 'shell');
    stand(file, `${script}\n`);
    return file;
  };
  const dirs = () => (process.env['PATH'] ?? '').split(':');

  // The two shells that every Mac has. Each reads a startup file of its own.
  it.each([
    ['/bin/zsh', '.zshrc'],
    ['/bin/bash', '.bash_profile'],
  ])('puts what the startup file of %s adds before the folders of the app', async (bin, file) => {
    fs.writeFileSync(
      path.join(home, file),
      'echo "Welcome back!"\necho oops >&2\nexport PATH="$HOME/my tools:$PATH"\necho "PATH=/wrong"\n',
    );

    await takePath(bin);

    expect(dirs()[0]).toBe(path.join(home, 'my tools'));
    expect(dirs()).toEqual(expect.arrayContaining(finder.split(':')));
    expect(new Set(dirs()).size).toBe(dirs().length);
    expect(dirs()).not.toContain('/wrong');
  });

  it('puts the folder behind a link before the link, for a check can read only that one', async () => {
    const real = path.join(home, 'versions', 'v26', 'bin');
    const link = path.join(home, 'of-this-terminal');
    fs.mkdirSync(real, { recursive: true });
    fs.symlinkSync(path.dirname(real), link);
    // A folder that is no link. /bin is one on a Mac, and a link on Linux, where GitHub checks.
    const plain = path.join(home, 'plain');
    fs.mkdirSync(plain);

    await takePath(shell(`printf '<gritship-path>${link}/bin:/no/such:${plain}</gritship-path>'`));

    expect(dirs().slice(0, 4)).toEqual([real, `${link}/bin`, '/no/such', plain]);
  });

  it('starts an interactive login shell, and gives it the command as one argument', async () => {
    const seen = path.join(home, 'seen');

    await takePath(shell(`for a in "$@"; do echo "$a"; done > "${seen}"`));

    const [flags, command, ...rest] = fs.readFileSync(seen, 'utf8').trim().split('\n');
    expect(flags).toBe('-ilc');
    expect(command).toContain('$PATH');
    expect(rest).toEqual([]);
  });

  it.each([
    ['fails', 'exit 3'],
    ['prints nothing that can be used', 'echo "/a:/b"'],
    ['names no folder with a full path', "printf '<gritship-path>.:bin</gritship-path>'"],
  ])('leaves the PATH as it is when the shell %s', async (_what, script) => {
    await takePath(shell(script));

    expect(process.env['PATH']).toBe(finder);
  });

  it('leaves the PATH as it is when there is no shell to ask', async () => {
    await takePath(path.join(home, 'no-such-shell'));
    await takePath(null);

    expect(process.env['PATH']).toBe(finder);
  });

  it('waits no longer than its limit for a shell that hangs', async () => {
    const began = Date.now();

    await takePath(shell('sleep 30'), 300);

    expect(Date.now() - began).toBeLessThan(5_000);
    expect(process.env['PATH']).toBe(finder);
  });

  it('does not wait for a program that a startup file left in the background', async () => {
    fs.writeFileSync(path.join(home, '.zshrc'), 'sleep 30 &\nexport PATH="$HOME/tools:$PATH"\n');
    const began = Date.now();

    await takePath('/bin/zsh', 20_000);

    expect(Date.now() - began).toBeLessThan(10_000);
    expect(dirs()[0]).toBe(path.join(home, 'tools'));
  });

  it('goes on at its limit also when a program outside the group of the shell holds its output', async () => {
    const began = Date.now();

    // perl gives the program a session of its own, so stopping the shell does not stop it.
    await takePath(
      shell(`/usr/bin/perl -MPOSIX -e 'fork and exit; POSIX::setsid(); sleep 4'; exit 0`),
      300,
    );

    expect(Date.now() - began).toBeLessThan(3_000);
    expect(process.env['PATH']).toBe(finder);
  });
});
