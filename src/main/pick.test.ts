import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { originFromFolder } from './pick';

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
