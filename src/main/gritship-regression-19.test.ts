import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { originFromFolder } from './pick';

vi.mock('electron', () => ({ dialog: { showOpenDialog: vi.fn() } }));

it('reads a double-quoted GitHub origin from a picked folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-pick-'));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(
      path.join(dir, '.git', 'config'),
      '[remote "origin"]\n\turl = "https://github.com/acme/web.git"\n',
    );
    expect(originFromFolder(dir)).toBe('https://github.com/acme/web');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
