import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { preview } from './github';

it('excludes a successful Live deployment that GitHub marks as production', async () => {
  const sha = 'a'.repeat(40);
  const answers = {
    [`repos/owner/thing/deployments?sha=${sha}&per_page=10`]: [
      { id: 7, sha, environment: 'Live', production_environment: true },
    ],
    'repos/owner/thing/deployments/7/statuses?per_page=30': [
      {
        state: 'success',
        environment_url: 'https://thing.example/',
        created_at: '2026-12-24T10:00:00Z',
      },
    ],
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-gh-'));
  const bin = path.join(dir, 'gh');
  try {
    fs.writeFileSync(
      bin,
      `#!${process.execPath}
const answers = ${JSON.stringify(answers)};
process.stdout.write(JSON.stringify(answers[process.argv.at(-1)] ?? []));
`,
      { mode: 0o755 },
    );

    expect(await preview('https://github.com/owner/thing', sha, bin)).toBeNull();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
