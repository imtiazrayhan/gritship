import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add } from './project';

it('names the project in the owner-prefixed folder when the short name is taken', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-projects-'));
  try {
    fs.mkdirSync(path.join(root, 'thing'));
    fs.mkdirSync(path.join(root, 'owner-thing'));
    const saved = { repo: 'https://github.com/other/owner-thing', site: null };
    fs.writeFileSync(path.join(root, 'owner-thing/project.json'), JSON.stringify(saved));

    const added = await add('github.com/owner/thing', { root, remotes: () => [] });

    expect(added).toEqual({ ok: false, why: 'shared-folder', detail: 'owner-thing' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
