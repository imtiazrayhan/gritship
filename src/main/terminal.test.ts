import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stand } from '../../test/stand';
import { foldersIn, takeShell } from './terminal';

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

describe('takeShell', () => {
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

    await takeShell(bin);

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

    await takeShell(shell(`printf '<gritship-path>${link}/bin:/no/such:${plain}</gritship-path>'`));

    expect(dirs().slice(0, 4)).toEqual([real, `${link}/bin`, '/no/such', plain]);
  });

  it('starts an interactive login shell, and gives it the command as one argument', async () => {
    const seen = path.join(home, 'seen');

    await takeShell(
      shell(`for a in "$@"; do echo "$a"; done > "${seen}"\nprintf '${printed('/a')}'`),
    );

    const [flags, command, ...rest] = fs.readFileSync(seen, 'utf8').trim().split('\n');
    expect(flags).toBe('-ilc');
    expect(command).toContain('$PATH');
    expect(rest).toEqual([]);
  });

  // A startup file that begins tmux, for one: tmux ends at once where there is no Terminal.
  it('finds the folders of the login when a startup file goes on to another program', async () => {
    fs.writeFileSync(path.join(home, '.zshrc'), 'exec /usr/bin/false\n');
    fs.writeFileSync(path.join(home, '.zprofile'), 'export PATH="$HOME/tools:$PATH"\n');

    await takeShell('/bin/zsh');

    expect(dirs()[0]).toBe(path.join(home, 'tools'));
  });

  it('has Oh My Zsh look for no newer version of itself', async () => {
    const seen = path.join(home, 'seen');

    await takeShell(shell(`echo "$DISABLE_AUTO_UPDATE" > "${seen}"`));

    expect(fs.readFileSync(seen, 'utf8').trim()).toBe('true');
    expect(process.env['DISABLE_AUTO_UPDATE']).toBeUndefined();
  });

  it.each([
    ['fails', 'exit 3'],
    ['prints nothing that can be used', 'echo "/a:/b"'],
    ['names no folder with a full path', "printf '<gritship-path>.:bin</gritship-path>'"],
  ])('leaves the PATH as it is when the shell %s', async (_what, script) => {
    await takeShell(shell(script));

    expect(process.env['PATH']).toBe(finder);
  });

  it('leaves the PATH as it is when there is no shell to ask', async () => {
    await takeShell(path.join(home, 'no-such-shell'));
    await takeShell(null);

    expect(process.env['PATH']).toBe(finder);
  });

  it('waits no longer than its limit for a shell that hangs', async () => {
    const began = Date.now();

    await takeShell(shell('sleep 30'), 300);

    expect(Date.now() - began).toBeLessThan(5_000);
    expect(process.env['PATH']).toBe(finder);
  });

  it('does not wait for a program that a startup file left in the background', async () => {
    fs.writeFileSync(path.join(home, '.zshrc'), 'sleep 30 &\nexport PATH="$HOME/tools:$PATH"\n');
    const began = Date.now();

    await takeShell('/bin/zsh', 20_000);

    expect(Date.now() - began).toBeLessThan(10_000);
    expect(dirs()[0]).toBe(path.join(home, 'tools'));
  });

  it('goes on at its limit also when a program outside the group of the shell holds its output', async () => {
    const began = Date.now();

    // perl gives the program a session of its own, so stopping the shell does not stop it.
    await takeShell(
      shell(`/usr/bin/perl -MPOSIX -e 'fork and exit; POSIX::setsid(); sleep 4'; exit 0`),
      300,
    );

    expect(Date.now() - began).toBeLessThan(3_000);
    expect(process.env['PATH']).toBe(finder);
  });

  it('takes over the certificates of a company network, when they are there', async () => {
    const file = path.join(home, 'company.pem');
    fs.writeFileSync(file, '');
    vi.stubEnv('SSL_CERT_FILE', undefined);
    vi.stubEnv('SSL_CERT_DIR', undefined);
    vi.stubEnv('NODE_EXTRA_CA_CERTS', '/of/the/app.pem');
    fs.writeFileSync(
      path.join(home, '.zshrc'),
      `export SSL_CERT_FILE="${file}" SSL_CERT_DIR=certs NODE_EXTRA_CA_CERTS=/no/such.pem\n`,
    );

    await takeShell('/bin/zsh');

    expect(process.env['SSL_CERT_FILE']).toBe(file);
    // Neither a name without a full path nor a file that is not there takes the place of anything.
    expect(process.env['SSL_CERT_DIR']).toBeUndefined();
    expect(process.env['NODE_EXTRA_CA_CERTS']).toBe('/of/the/app.pem');
  });

  describe('the program that holds the SSH keys', () => {
    const servers: net.Server[] = [];
    afterEach(async () => {
      await Promise.all(
        servers.splice(0).map((server) => new Promise((done) => server.close(done))),
      );
    });
    /** Has a program listen at a place, as the one of 1Password does. The name is short: macOS allows 103 letters. */
    const holder = async (name: string) => {
      const place = path.join(home, name);
      const server = net.createServer().listen(place);
      servers.push(server);
      await new Promise((done) => server.once('listening', done));
      return place;
    };
    const says = (place: string) =>
      fs.writeFileSync(path.join(home, '.zshrc'), `export SSH_AUTH_SOCK="${place}"\n`);

    it('is the one that the Terminal has', async () => {
      const [own, theirs] = [await holder('a'), await holder('b')];
      vi.stubEnv('SSH_AUTH_SOCK', own);
      says(theirs);

      await takeShell('/bin/zsh');

      expect(process.env['SSH_AUTH_SOCK']).toBe(theirs);
    });

    it('is the one of the app when nobody listens where the Terminal says', async () => {
      const own = await holder('a');
      vi.stubEnv('SSH_AUTH_SOCK', own);
      // A file, and not a program that listens.
      fs.writeFileSync(path.join(home, 'file'), '');
      for (const place of [path.join(home, 'gone'), path.join(home, 'file'), 'a', '']) {
        says(place);
        await takeShell('/bin/zsh');
        expect(process.env['SSH_AUTH_SOCK'], place).toBe(own);
      }
    });

    it('is none when the only place is an old one', async () => {
      vi.stubEnv('SSH_AUTH_SOCK', '/private/tmp/com.apple.launchd.before/Listeners');

      await takeShell(null);

      expect(process.env).not.toHaveProperty('SSH_AUTH_SOCK');
    });
  });
});
