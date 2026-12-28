import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { Task } from '../../shared/board';
import { prerequisite } from '../../shared/initiative';
import { known } from './board';
import { branchOf, follow } from './forge';

it('unblocks the next initiative step when a pull request merges after Done', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gritship-merge-'));
  try {
    const folder = path.join(root, 'thing');
    fs.mkdirSync(folder);
    fs.writeFileSync(
      path.join(folder, 'project.json'),
      JSON.stringify({ repo: 'https://github.com/owner/thing', site: null }),
    );
    const at = '2026-12-25T10:00:00.000Z';
    const commit = 'a'.repeat(40);
    const second: Task = {
      id: 2,
      key: 'link-docs',
      title: 'Link the docs',
      priority: 'p2',
      auto: true,
      why: 'Visitors need the docs.',
      evidence: 'The home page has no link.',
      todo: 'Link to /docs.',
      done: 'The link opens the docs.',
      added: at,
      by: 'claude',
    };
    const first: Task = {
      ...second,
      id: 1,
      key: 'add-docs',
      title: 'Add the docs',
      initiative: { title: 'Docs', acceptance: 'Visitors can reach the docs.', steps: [1, 2] },
      closed: { as: 'done', at: '2026-12-25T10:01:00.000Z' },
      forged: {
        ok: true,
        at,
        by: 'claude',
        branch: branchOf(1),
        folder: 'work/task-1',
        files: [{ path: 'docs/index.html', added: 1, removed: 0 }],
        more: 0,
        checks: {
          ran: true,
          at,
          steps: [{ name: 'test', ok: true, secs: 1, out: null }],
          left: [],
        },
        pushed: { ok: true, at, commit, base: 'main' },
        opened: { ok: true, at, number: 12 },
      },
    };
    fs.writeFileSync(
      path.join(folder, 'board.json'),
      JSON.stringify({ tasks: [first, second], last: null }),
    );

    const before = prerequisite(known('thing', root).tasks, 2);
    await follow('thing', root, async () => ({
      number: 12,
      head: branchOf(1),
      commit,
      base: 'main',
      end: { as: 'merged', at: '2026-12-25T10:02:00.000Z' } as const,
    }));

    expect([before, prerequisite(known('thing', root).tasks, 2)]).toEqual([1, null]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
