import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { known, turn } from './helm';

it('keeps the completed investigation when Helm cannot read its settings', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-maintenance-'));
  try {
    const folder = path.join(root, 'thing');
    const one = {
      goal: 'A buyer completes checkout',
      phase: 'clean',
      detail: 'No reproducible defect found.',
      used: 3,
      limit: 6,
    };
    fs.mkdirSync(folder);
    fs.writeFileSync(
      path.join(folder, 'project.json'),
      JSON.stringify({ repo: 'https://github.com/owner/thing' }),
    );
    fs.writeFileSync(path.join(folder, 'one.json'), JSON.stringify(one));
    fs.mkdirSync(path.join(folder, 'helm.json'));

    let failure: unknown;
    try {
      turn('thing', true, root);
    } catch (error) {
      failure = error;
    }
    const reopened = known('thing', root);
    expect({ failure, on: reopened.on, one: reopened.one }).toEqual({
      failure: expect.any(Error),
      on: false,
      one,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
