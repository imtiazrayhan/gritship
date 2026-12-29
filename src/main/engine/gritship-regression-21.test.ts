import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add } from './project';

it('refuses an oversized encoded website address without creating a project folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-projects-'));
  try {
    const link = `example.com/${'界'.repeat(225)}`;
    const added = await add(link, { root, reach: async () => true });

    expect({ why: added.ok ? null : added.why, folders: fs.readdirSync(root) }).toEqual({
      why: 'link',
      folders: [],
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
