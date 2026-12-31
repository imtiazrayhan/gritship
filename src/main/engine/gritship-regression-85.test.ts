import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { plan } from './check';
import { statusOf } from './one';
import { add, resumeOne } from './start';

it('checks the updated test script when resuming Find one bug', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-resume-')));
  try {
    const root = path.join(home, 'projects');
    const folder = path.join(root, 'thing');
    const remote = path.join(home, 'remote');
    fs.mkdirSync(remote);
    const cwd = { cwd: remote };
    const commit = [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '-am',
    ];
    execFileSync('git', ['init', '--quiet'], cwd);
    const manifest = path.join(remote, 'package.json');
    fs.writeFileSync(manifest, '{"scripts":{}}');
    fs.writeFileSync(path.join(remote, 'package-lock.json'), '{}');
    execFileSync('git', ['add', '-A'], cwd);
    execFileSync('git', [...commit, 'No test script'], cwd);

    const checks: boolean[] = [];
    const io = {
      root,
      add: { remotes: () => [remote], full: async () => false },
      preflight: async (clone: string) => {
        const tests = plan(clone, ['test'], true);
        checks.push(tests.ok);
        return tests.ok ? null : tests.why;
      },
      read: { models: async () => [] },
    };
    const added = await add('github.com/owner/thing', io, undefined, {
      mode: 'once',
      goal: 'A buyer completes checkout',
    });
    if (!added.ok) throw new Error(added.why);
    await vi.waitUntil(() => statusOf(folder)?.phase === 'stopped');

    fs.writeFileSync(manifest, '{"scripts":{"test":"node --test"}}');
    execFileSync('git', [...commit, 'Add the test script'], cwd);
    resumeOne('thing', io);
    await vi.waitUntil(() => statusOf(folder)?.phase === 'stopped');

    expect(checks).toEqual([false, true]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
