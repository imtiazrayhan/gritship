import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { hasTests } from './empty';

it('finds tests when checkout.e2e.ts is the only file in the repo', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-empty-'));
  try {
    fs.writeFileSync(path.join(repo, 'checkout.e2e.ts'), '');
    expect(await hasTests(repo)).toBe(true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
