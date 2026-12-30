import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { saveAutonomy } from './autonomy';
import { choose, known, turn } from './release';

it('restores auto-deploy on Standard after a workflow edit with releases disabled', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-release-')));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const url = 'https://thing.example/';
    const workflow = 'open /\nexpect #ready';
    await turn('thing', true, url, { root, look: async () => true });

    saveAutonomy(folder, { mode: 'custom', automatic: [] });
    choose('thing', '', root, workflow);
    saveAutonomy(folder, 'standard');

    expect(known('thing', root)).toEqual({ on: true, url, workflow });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
