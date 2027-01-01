import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { pauseAll } from './helm';

it('warns that Helm may still be on when the project settings cannot be read', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-helm-'));
  try {
    const folder = path.join(root, 'example.com');
    // A directory makes the read fail even for a user who can bypass file permissions.
    fs.mkdirSync(path.join(folder, 'helm.json'), { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'project.json'),
      JSON.stringify({ repo: null, site: 'https://www.example.com/shop' }),
    );

    expect(() => pauseAll(root)).toThrow(/^Helm may still be on for example\.com\./);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
