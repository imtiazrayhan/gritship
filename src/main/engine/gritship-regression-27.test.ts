import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { saveAutonomy } from './autonomy';
import { turnSpeed } from './services';

it('rejects page speed when automatic releases have no saved live page', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-services-')));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    saveAutonomy(folder, { mode: 'full' });

    expect(turnSpeed('thing', true, '', root)).toMatchObject({
      ok: false,
      why: 'link',
      services: { speed: false },
      release: { on: true, url: null },
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
