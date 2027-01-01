import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { originFromFolder } from './pick';

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

it('rejects a GitLab fetch URL even when origin also has a GitHub mirror', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pick-'));
  try {
    fs.mkdirSync(path.join(folder, '.git'));
    fs.writeFileSync(
      path.join(folder, '.git', 'config'),
      '[remote "origin"]\n\turl = https://gitlab.com/acme/web.git\n\turl = https://github.com/acme/mirror.git\n',
    );
    expect(originFromFolder(folder)).toBeNull();
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
