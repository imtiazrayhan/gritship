import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { known } from './board';
import { discard } from './forge';
import { protectedTests } from './regression';

it('keeps a released regression test on the board after an attempted discard', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-discard-'));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    execFileSync('git', ['init', '--quiet', '--template=', 'repo'], { cwd: folder });
    const project = { repo: 'https://github.com/owner/thing', site: null };
    fs.writeFileSync(path.join(folder, 'project.json'), JSON.stringify(project));
    const at = '2026-12-25T10:05:00.000Z';
    const file = 'gritship-regression-1.test.ts';
    const regression = { file, blob: 'b'.repeat(40) };
    const pushed = { ok: true, at, commit: 'a'.repeat(40), base: 'main' };
    const task = {
      id: 1,
      key: 'broken-link',
      title: 'Fix the docs link',
      priority: 'p2',
      auto: true,
      defect: true,
      why: 'Visitors get an error page.',
      evidence: 'README.md links to /doc.',
      todo: 'Change the link to /docs.',
      done: 'The link opens the docs.',
      added: at,
      by: 'claude',
      closed: { as: 'done', at },
      forged: {
        ok: true,
        at,
        by: 'claude',
        branch: 'gritship/task-1',
        folder: 'work/task-1',
        files: [{ path: file, added: 1, removed: 0 }],
        more: 0,
        regression,
        pushed,
        released: { ...pushed, url: 'https://example.com/', test: 'held' },
        cleared: at,
      },
    };
    const board = { tasks: [task], last: null };
    fs.writeFileSync(path.join(folder, 'board.json'), JSON.stringify(board));

    await discard('thing', 1, root);
    expect(protectedTests(known('thing', root).tasks)).toEqual([regression]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
