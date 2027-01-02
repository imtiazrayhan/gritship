import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add } from './project';

it('refuses a reachable GitHub repo with no branches before cloning it', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-home-')));
  try {
    const from = path.join(home, 'origin');
    execFileSync('git', ['init', '--quiet', from], { stdio: 'pipe' });

    const added = await add('github.com/owner/thing', {
      root: path.join(home, 'projects'),
      remotes: () => [from],
      full: async () => false,
    });

    expect(added).toEqual({ ok: false, why: 'empty', detail: null });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
