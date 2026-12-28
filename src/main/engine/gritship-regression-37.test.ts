import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { add } from './project';

it('names Example.com when both spellings reach the same website folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-projects-'));
  try {
    const folder = path.join(root, 'Example.com');
    fs.mkdirSync(folder);
    const saved = { repo: null, site: 'https://example.com/' };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(saved));
    // On a case-sensitive disk, give the same folder a second spelling.
    const lower = path.join(root, 'example.com');
    if (!fs.existsSync(lower)) fs.symlinkSync(folder, lower, 'dir');

    const added = await add('https://example.com/other', { root, reach: async () => true });

    expect(added).toEqual({ ok: false, why: 'shared-folder', detail: 'Example.com' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
