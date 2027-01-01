import { dialog } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { originFromFolder, pickGitFolder } from './pick';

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

  it('uses the first of two GitHub origin URLs', () => {
    const folder = temp();
    fs.mkdirSync(path.join(folder, '.git'));
    fs.writeFileSync(
      path.join(folder, '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:acme/rocket.git\n\turl = https://github.com/acme/mirror.git\n',
    );
    expect(originFromFolder(folder)).toBe('https://github.com/acme/rocket');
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

it('reports an unreadable GitHub origin when a GitLab URL comes first', async () => {
  const folder = temp();
  fs.mkdirSync(path.join(folder, '.git'));
  fs.writeFileSync(
    path.join(folder, '.git', 'config'),
    '[remote "origin"]\n\turl = https://gitlab.com/acme/rocket.git\n\turl = https://github.com/acme/mirror.git\n',
  );
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [folder] });

  expect(await pickGitFolder()).toEqual({
    ok: false,
    why: 'GritShip could not read a GitHub origin in that folder. Paste a GitHub link or website URL instead.',
  });
});
