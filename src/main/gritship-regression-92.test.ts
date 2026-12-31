import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { beforeOne } from './doctor';

it('shows the Git email command when Find one bug has a name but no email', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-identity-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"node --test"}}');
    fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}');
    const git = '#!/bin/sh\n[ "$3" = user.name ] || exit 1\necho Pat\n';
    fs.writeFileSync(path.join(dir, 'git'), git, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.symlinkSync(process.execPath, path.join(dir, 'node'));
    fs.writeFileSync(path.join(dir, 'npm-cli.js'), '');
    fs.symlinkSync('npm-cli.js', path.join(dir, 'npm'));

    const detail = await beforeOne(dir, { dirs: [dir], xcode: '', free: async () => null });
    expect(detail).toContain('git config --global user.email "you@example.com"');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
