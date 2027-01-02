import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { originFromFolder } from './pick';

// `pick.ts` imports `electron`, which throws when Electron's install script did not run.
vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

const made: string[] = [];
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pick-')));
  made.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('originFromFolder', () => {
  it('extracts HTTPS and SSH GitHub origin URLs from .git/config', () => {
    const ssh = temp();
    fs.mkdirSync(path.join(ssh, '.git'));
    fs.writeFileSync(
      path.join(ssh, '.git', 'config'),
      '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:acme/rocket.git\n',
    );
    expect(originFromFolder(ssh)).toBe('https://github.com/acme/rocket');

    const https = temp();
    fs.mkdirSync(path.join(https, '.git'));
    fs.writeFileSync(
      path.join(https, '.git', 'config'),
      '[remote "origin"]\n\turl = https://github.com/acme/web\n',
    );
    expect(originFromFolder(https)).toBe('https://github.com/acme/web');
  });

  it('matches the remote section case-insensitively and origin exactly in either order', () => {
    const at = temp();
    fs.mkdirSync(path.join(at, '.git'));
    const other = '[remote "Origin"]\n\turl = https://github.com/acme/web.git\n';
    const origin = '[Remote "origin"]\n\turl = git@github.com:acme/rocket.git\n';
    for (const config of [other + origin, origin + other]) {
      fs.writeFileSync(path.join(at, '.git', 'config'), config);
      expect(originFromFolder(at), config).toBe('https://github.com/acme/rocket');
    }
  });

  it('returns null when Origin is the only remote', () => {
    const at = temp();
    fs.mkdirSync(path.join(at, '.git'));
    fs.writeFileSync(
      path.join(at, '.git', 'config'),
      '[remote "Origin"]\n\turl = https://github.com/acme/web.git\n',
    );
    expect(originFromFolder(at)).toBeNull();
  });

  it('reads an address with a sign-in in it, and passes on nothing of that', () => {
    const at = temp();
    fs.mkdirSync(path.join(at, '.git'));
    for (const own of ['ada', 'ada:a-token', 'x-access-token:a-token']) {
      fs.writeFileSync(
        path.join(at, '.git', 'config'),
        `[remote "origin"]\n\turl = https://${own}@github.com/acme/web.git\n`,
      );
      expect(originFromFolder(at), own).toBe('https://github.com/acme/web');
    }
  });

  it('reads quoted GitHub origins and removes sign-in information', () => {
    const at = temp();
    fs.mkdirSync(path.join(at, '.git'));
    for (const url of [
      'https://github.com/acme/web.git',
      'git@github.com:acme/web.git',
      'ssh://git@github.com/acme/web.git',
      'https://ada@github.com/acme/web.git',
    ]) {
      fs.writeFileSync(path.join(at, '.git', 'config'), `[remote "origin"]\n\turl = "${url}"\n`);
      expect(originFromFolder(at), url).toBe('https://github.com/acme/web');
    }
  });

  it('rejects malformed quotes and quoted non-GitHub origins', () => {
    const at = temp();
    fs.mkdirSync(path.join(at, '.git'));
    for (const value of [
      '"https://github.com/acme/web.git',
      'https://github.com/acme/web.git/"',
      '"https://ad"a@github.com/acme/web.git"',
      '"https://gitlab.com/acme/web.git"',
    ]) {
      fs.writeFileSync(path.join(at, '.git', 'config'), `[remote "origin"]\n\turl = ${value}\n`);
      expect(originFromFolder(at), value).toBeNull();
    }
  });

  it('returns null when the folder is not a git repo or uses a non-GitHub host', () => {
    const plain = temp();
    expect(originFromFolder(plain)).toBeNull();

    fs.mkdirSync(path.join(plain, '.git'));
    fs.writeFileSync(
      path.join(plain, '.git', 'config'),
      '[remote "origin"]\n\turl = https://gitlab.com/acme/rocket.git\n',
    );
    expect(originFromFolder(plain)).toBeNull();
  });
});
