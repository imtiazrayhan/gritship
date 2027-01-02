import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { saveAutonomy } from './autonomy';
import { choose, known, setUrl } from './release';

it('keeps automatic releases off when the first page for a live script is down', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-release-')));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    saveAutonomy(folder, { mode: 'full' });
    choose('thing', 'test:live', root);

    await setUrl('thing', 'https://down.example/', { root, look: async () => false });

    expect(known('thing', root)).toEqual({ on: false, url: null, script: 'test:live' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
