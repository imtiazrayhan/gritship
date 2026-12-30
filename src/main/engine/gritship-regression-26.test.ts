import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { saveAutonomy } from './autonomy';
import { choose } from './release';

it('reports releases off when a fully autonomous repo has a live script but no URL', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-release-')));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    saveAutonomy(folder, { mode: 'full' });

    expect(choose('thing', 'test:live', root)).toEqual({
      ok: true,
      release: { on: false, url: null, script: 'test:live' },
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
