import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { known, turn } from './release';

it('does not enable auto-deploy for a replacement repo when the old page answers', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-release-')));
  try {
    const folder = path.join(root, 'thing');
    const file = path.join(folder, 'project.json');
    const original = { repo: 'https://github.com/owner/thing', added: '2026-01-01T00:00:00Z' };
    fs.mkdirSync(folder);
    fs.writeFileSync(file, JSON.stringify(original));

    let answer!: (up: boolean) => void;
    const look = () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    const pending = turn('thing', true, 'https://thing.example/', { root, look });

    fs.rmSync(folder, { recursive: true });
    fs.mkdirSync(folder);
    const replacement = { repo: 'https://github.com/other/thing', added: '2026-01-02T00:00:00Z' };
    fs.writeFileSync(file, JSON.stringify(replacement));
    answer(true);
    await pending;

    expect(known('thing', root)).toEqual({ on: false, url: null });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
