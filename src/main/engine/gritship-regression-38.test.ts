import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add, shown } from './project';

it('names the occupied owner folder for a repo that starts with a dot', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-projects-'));
  try {
    const folder = path.join(root, 'owner-.github');
    fs.mkdirSync(folder);

    const added = await add('github.com/owner/.github', { root, remotes: () => [] });

    expect(added).toEqual({ ok: false, why: 'taken', detail: shown(folder) });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
