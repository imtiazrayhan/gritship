import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { originFromFolder } from './pick';

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

it('picks origin even when Origin appears first in the Git config', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pick-'));
  try {
    fs.mkdirSync(path.join(folder, '.git'));
    fs.writeFileSync(
      path.join(folder, '.git', 'config'),
      '[remote "Origin"]\n\turl = https://github.com/acme/web.git\n' +
        '[remote "origin"]\n\turl = https://github.com/acme/rocket.git\n',
    );
    expect(originFromFolder(folder)).toBe('https://github.com/acme/rocket');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
