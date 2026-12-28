import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add } from './project';

it('names the existing project when another page would use its folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-projects-'));
  try {
    const io = { root, reach: async () => true };
    await add('example.com', io);

    const added = await add('example.com/other', io);

    expect(added).toMatchObject({ ok: false, detail: 'example.com' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
